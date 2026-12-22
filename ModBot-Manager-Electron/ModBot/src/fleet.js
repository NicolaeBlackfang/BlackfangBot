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
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 3
const DEFAULT_RECONNECT_DELAY_MS = 2000
const NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/

const MANAGER_END_REASON = /manager|paused|disconnected|reconnecting|shutdown|quitall/i
const FATAL_KICK_REASON = /invalid|password|auth|banned|\bban\b|whitelist|not authorized|premium|account|session/i

function boolFromEnv (value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'boolean') return value
  return /^1|true|yes|on$/i.test(String(value).trim())
}

function intFromEnv (value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function recoveryOptions (options = {}, env = process.env) {
  return {
    autoReconnect: boolFromEnv(options.autoReconnect ?? env.BOT_AUTO_RECONNECT, true),
    maxAttempts: intFromEnv(options.maxReconnectAttempts ?? env.BOT_RECONNECT_MAX, DEFAULT_MAX_RECONNECT_ATTEMPTS, 0, 10),
    delayMs: intFromEnv(options.reconnectDelayMs ?? env.BOT_RECONNECT_DELAY_MS, DEFAULT_RECONNECT_DELAY_MS, 200, 30000)
  }
}

/**
 * @param {string|{username?: string}} entry
 * @returns {string|undefined}
 */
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
 * @typedef {import('./bot').BotOptions & {
 *   bots?: Array<string|{username?: string}>,
 *   maxBots?: number|string,
 *   limit?: number|string,
 *   staggerMs?: number|string,
 *   recovery?: object,
 *   autoStart?: boolean,
 *   autoReconnect?: boolean|string,
 *   maxReconnectAttempts?: number|string,
 *   reconnectDelayMs?: number|string
 * }} FleetOptions
 */

/**
 * Resolve the bot list from programmatic options or the environment.
 * Programmatic `bots` wins when both are present.
 *
 * @param {FleetOptions} [options]
 * @param {Record<string, any>} [env] - defaults to process.env
 * @returns {Array<string|{username?: string}>}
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
    this._stopping = false
    this._paused = new Set()
    this._quarantined = new Set()
    this._attempts = new Map()
    this._active = new Map()
    this.recovery = options.recovery || recoveryOptions(options)
    this._resolveStarted = null
    this.started = new Promise(resolve => { this._resolveStarted = resolve })
  }

  _key (name) {
    return String(name || '').toLowerCase()
  }

  _entryFor (name) {
    const key = this._key(name)
    return this.entries.find(entry => this._key(entryUsername(entry)) === key)
  }

  _activeBot (name) {
    return this._active.get(this._key(name)) || null
  }

  _forget (bot) {
    const key = this._key(bot.options.username)
    if (this._active.get(key) === bot) this._active.delete(key)
    this.bots = this.bots.filter(candidate => candidate !== bot)
  }

  /** Pause one bot: disconnect it without automatic reconnect until resumed. */
  pauseBot (name) {
    const bot = this._activeBot(name)
    if (!bot) return false
    const key = this._key(name)
    this._paused.add(key)
    this._forget(bot)
    bot.quit('paused by manager')
    return true
  }

  /** Disconnect one bot and leave it paused. */
  disconnectBot (name) {
    return this.pauseBot(name)
  }

  /** Resume a paused or quarantined bot from its configured entry. */
  resumeBot (name) {
    const key = this._key(name)
    const entry = this._entryFor(name)
    if (!entry || this._activeBot(name)) return false
    this._paused.delete(key)
    this._quarantined.delete(key)
    this._attempts.set(key, 0)
    this._spawn(entry)
    return true
  }

  /** Immediately reconnect one bot, bypassing the backoff timer. */
  reconnectBot (name) {
    const key = this._key(name)
    const entry = this._entryFor(name)
    if (!entry) return false
    const bot = this._activeBot(name)
    this._paused.delete(key)
    this._quarantined.delete(key)
    this._attempts.set(key, 0)
    if (bot) {
      this._forget(bot)
      bot.quit('reconnecting by manager')
    }
    this._spawn(entry)
    return true
  }

  quarantinedNames () {
    return this.entries
      .map(entryUsername)
      .filter(name => this._quarantined.has(this._key(name)))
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
    const key = this._key(username)
    const log = createLogger({ secret: this._password, prefix: `[${username}]` })

    try {
      const existing = this._activeBot(username)
      if (existing) this._forget(existing)
      const bot = new Bot(buildBotOptions(this.options, entry, this._password))
      this.bots.push(bot)
      this._active.set(key, bot)
      this._wire(bot, log)
      this.emit('botAdded', bot)
      log('starting')
    } catch (error) {
      log('error while starting:', error)
      this.emit('botError', { username, bot: null, error })
      this._scheduleReconnect(username, error && error.message ? error.message : String(error))
    }

    this._spawned += 1
    if (this._spawned >= this.entries.length) this._resolveStarted()
  }

  _scheduleReconnect (username, reason) {
    const key = this._key(username)
    const { autoReconnect, maxAttempts, delayMs } = this.recovery
    if (!autoReconnect || maxAttempts <= 0 || this._stopping ||
        this._paused.has(key) || this._quarantined.has(key)) return

    const attempt = (this._attempts.get(key) || 0) + 1
    this._attempts.set(key, attempt)
    const wait = Math.min(30000, delayMs * attempt)
    const log = createLogger({ secret: this._password, prefix: '[fleet]' })

    if (attempt > maxAttempts) {
      this._quarantined.add(key)
      log('quarantined', `[${username}] after ${maxAttempts} attempt(s):`, reason)
      this.emit('botQuarantined', { username, reason, attempts: maxAttempts })
      return
    }

    log('reconnecting', `[${username}] attempt ${attempt}/${maxAttempts} in ${wait}ms:`, reason)
    this.emit('botReconnecting', { username, attempt, maxAttempts, delayMs: wait, reason })
    const timer = setTimeout(() => {
      this._timers = this._timers.filter(t => t !== timer)
      if (this._stopping || this._paused.has(key) || this._quarantined.has(key) || this._activeBot(username)) return
      this._spawn(this._entryFor(username))
    }, wait)
    this._timers.push(timer)
  }

  _wire (bot, log) {
    const username = bot.options.username
    const key = this._key(username)

    bot.on('login', () => {
      const attempts = this._attempts.get(key) || 0
      this._attempts.set(key, 0)
      if (attempts > 0) log('reconnected', `[${username}] after ${attempts} attempt(s)`)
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
      if (FATAL_KICK_REASON.test(String(reason || ''))) {
        this._quarantined.add(key)
        log('quarantined', `[${username}] fatal kick:`, reason)
        this.emit('botQuarantined', { username, reason, attempts: this._attempts.get(key) || 0 })
      }
      this.emit('botKicked', { username, bot, reason })
    })
    bot.on('end', reason => {
      log('end:', reason)
      this._forget(bot)
      if (this._stopping || this._paused.has(key) || this._quarantined.has(key) ||
          MANAGER_END_REASON.test(String(reason || ''))) return
      this._scheduleReconnect(username, String(reason || 'disconnected'))
    })
  }

  /** Disconnect every bot. One failing bot does not stop the others. */
  quitAll (reason = 'Fleet shutting down') {
    this._stopping = true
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
 * @param {FleetOptions} [options]
 * @returns {Fleet}
 */
function createFleet (options = {}) {
  const entries = resolveBotEntries(options)
  const password = extractPassword(options)
  const fleetOptions = {
    ...options,
    recovery: options.recovery || recoveryOptions(options, options.env || process.env),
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
