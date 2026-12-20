'use strict'

const { EventEmitter } = require('events')
const Bot = require('./bot')
const { createLogger } = require('./logUtil')
const {
  normalizeBehaviorSettings,
  parseBehaviorSettings
} = require('./behaviors')

const DEFAULT_MAX_BOTS = 20
const DEFAULT_STAGGER_MS = 2000
const NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/

function entryUsername (entry) {
  return typeof entry === 'string' ? entry : (entry && entry.username)
}

/** Validate one Minecraft username (3-16 letters, digits or underscores). */
function validateBotName (name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new TypeError('Bot username must be a non-empty string')
  }
  const value = name.trim()
  if (!NAME_PATTERN.test(value)) {
    throw new TypeError(
      `Invalid bot username ${JSON.stringify(value)}; Minecraft usernames are 3 to 16 characters: letters, digits and underscores`
    )
  }
  return value
}

function readMaxBots (options, env) {
  const raw = options.maxBots ?? options.limit ?? env.BOT_LIMIT
  if (raw === undefined || raw === null || raw === '') return DEFAULT_MAX_BOTS
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError('maxBots must be a positive integer')
  }
  return value
}

/**
 * Resolve the bot list from programmatic options or the environment.
 * Programmatic `bots` wins when both are present.
 *
 * @param {object} [options]
 * @param {Array<string|object>} [options.bots]
 * @param {number} [options.maxBots]
 * @param {object} [env] - defaults to process.env
 * @returns {Array<string|object>}
 */
function resolveBotEntries (options = {}, env = process.env) {
  const maxBots = readMaxBots(options, env)

  let entries
  if (Array.isArray(options.bots)) {
    entries = options.bots
  } else if (env.BOT_NAMES) {
    entries = String(env.BOT_NAMES)
      .split(',')
      .map(value => value.trim())
      .filter(value => value !== '')
  } else if (env.BOT_COUNT) {
    const count = Number(env.BOT_COUNT)
    if (!Number.isSafeInteger(count) || count < 1) {
      throw new RangeError('BOT_COUNT must be a positive integer')
    }
    entries = Array.from({ length: count }, (_, i) => `Bot${i + 1}`)
  } else {
    entries = [options.username || 'ModBot']
  }

  if (entries.length === 0) {
    throw new TypeError('No bot names were provided')
  }
  if (entries.length > maxBots) {
    throw new RangeError(`Requested ${entries.length} bots but the limit is ${maxBots}; raise maxBots to allow more`)
  }

  const seen = new Set()
  const normalized = []
  for (const entry of entries) {
    const username = validateBotName(entryUsername(entry))
    const key = username.toLowerCase()
    if (seen.has(key)) {
      throw new TypeError(`Duplicate bot username ${JSON.stringify(username)}`)
    }
    seen.add(key)
    normalized.push(typeof entry === 'string' ? username : { ...entry, username })
  }
  return normalized
}

/** Parse the optional bots.json file without letting a bad file crash startup. */
function parseBotsFile (text) {
  if (typeof text !== 'string' || text.trim() === '') return undefined
  const parsed = JSON.parse(text)
  const bots = Array.isArray(parsed) ? parsed : (parsed && parsed.bots)
  if (bots === undefined || bots === null) return undefined
  if (!Array.isArray(bots)) {
    throw new TypeError('bots.json must be an array or an object with a "bots" array')
  }
  return bots
}

function extractPassword (options) {
  if (options.auth && typeof options.auth === 'object' && !Array.isArray(options.auth)) {
    return options.auth.password
  }
  return options.password
}

function buildAuth (options, entry, password) {
  const globalAuth = options.auth || 'offline'
  const perBotAuth = entry && typeof entry === 'object' && entry.auth

  if (!perBotAuth && (typeof globalAuth === 'string' || typeof globalAuth === 'function')) {
    return globalAuth
  }

  const base = perBotAuth && typeof perBotAuth === 'object'
    ? perBotAuth
    : (globalAuth && typeof globalAuth === 'object' ? globalAuth : { mode: 'offline' })

  const auth = { ...base }
  const pw = (perBotAuth && perBotAuth.password) || password || (base && base.password)
  if (pw) {
    auth.register = { ...(base.register || {}), password: (base.register && base.register.password) || pw }
    auth.login = { ...(base.login || {}), password: (base.login && base.login.password) || pw }
  }
  delete auth.password
  return auth
}

function buildBotOptions (options, entry, password) {
  const username = entryUsername(entry)
  const result = {
    host: options.host,
    port: options.port,
    version: options.version,
    mods: options.mods,
    registerPattern: options.registerPattern,
    loginPattern: options.loginPattern,
    hideErrors: options.hideErrors,
    behaviors: options.behaviors,
    ...(options.botOptions || {})
  }

  if (entry && typeof entry === 'object') {
    for (const [key, value] of Object.entries(entry)) {
      if (key !== 'username') result[key] = value
    }
  }

  result.username = username
  result.auth = buildAuth(options, entry, password)
  return result
}

class Fleet extends EventEmitter {
  /**
   * @param {object} options
   * @param {Array<string|object>} entries - validated bot entries
   * @param {string} [password] - shared password, never logged
   */
  constructor (options, entries, password) {
    super()
    this.options = options
    this.entries = entries
    this._password = password
    this.bots = []
    this._timers = []
    this._started = false
    this._spawned = 0
    this._resolveStarted = null
    this.started = new Promise(resolve => { this._resolveStarted = resolve })
  }

  start () {
    if (this._started) return this.started
    this._started = true

    const stagger = this.options.staggerMs ?? this.options.stagger ?? DEFAULT_STAGGER_MS
    const delay = Number(stagger)
    if (!Number.isFinite(delay) || delay < 0) {
      throw new TypeError('staggerMs must be a non-negative number')
    }

    if (this.entries.length === 0) this._resolveStarted()

    this.entries.forEach((entry, index) => {
      const timer = setTimeout(() => {
        this._spawn(entry)
      }, index * delay)
      this._timers.push(timer)
    })

    return this.started
  }

  _spawn (entry) {
    const username = entryUsername(entry)
    const log = createLogger({ secret: this._password, prefix: `[${username}]` })

    try {
      const bot = new Bot(buildBotOptions(this.options, entry, this._password))
      this.bots.push(bot)
      this._wire(bot, log)
      this.emit('botAdded', bot)
      log('starting')
    } catch (error) {
      log('error while starting:', error)
      this.emit('botError', { username, bot: null, error })
    }

    this._spawned += 1
    if (this._spawned >= this.entries.length) this._resolveStarted()
  }

  _wire (bot, log) {
    const username = bot.options.username

    bot.on('login', () => {
      log('login:', username)
      this.emit('botLogin', bot)
    })
    bot.on('chat', entry => log('chat', `[${entry.type}]`, `${entry.username}:`, entry.message))
    bot.on('authCommand', ({ prompt }) => log('auth: detected', prompt, 'prompt; sent one command (masked)'))
    bot.on('authReply', ({ prompt, message, error }) => log('auth: reply to', prompt, error ? '(error):' : ':', message))
    bot.on('error', error => {
      log('error:', error)
      this.emit('botError', { username, bot, error })
    })
    bot.on('kicked', ({ reason }) => {
      log('kicked:', reason)
      this.emit('botKicked', { username, bot, reason })
    })
    bot.on('end', reason => log('end:', reason))
  }

  /** Disconnect every bot. One failing bot does not stop the others. */
  quitAll (reason = 'Fleet shutting down') {
    for (const bot of this.bots) {
      try {
        bot.quit(reason)
      } catch (error) {
        const username = bot.options.username
        createLogger({ secret: this._password, prefix: `[${username}]` })('error while quitting:', error)
        this.emit('botError', { username, bot, error })
      }
    }
    for (const timer of this._timers) clearTimeout(timer)
    this._timers = []
  }
}

/**
 * Create and start a fleet of bots sharing host/version/mods/password.
 *
 * @param {object} options
 * @param {Array<string|object>} [options.bots]
 * @param {number} [options.maxBots=20]
 * @param {number} [options.staggerMs=2000]
 * @returns {Fleet}
 */
function createFleet (options = {}) {
  const entries = resolveBotEntries(options)
  const password = extractPassword(options)
  const fleetOptions = {
    ...options,
    behaviors: options.behaviors === undefined
      ? parseBehaviorSettings(options.env || process.env)
      : normalizeBehaviorSettings(options.behaviors)
  }
  const fleet = new Fleet(fleetOptions, entries, password)
  if (options.autoStart !== false) fleet.start()
  return fleet
}

module.exports = {
  createFleet,
  Fleet,
  parseBotsFile,
  resolveBotEntries,
  validateBotName,
  DEFAULT_MAX_BOTS,
  DEFAULT_STAGGER_MS
}
