'use strict'

// Opt-in smoke test against a real server. Never run by `npm test`.
// The CLI wrapper lives in scripts/remote-test.js; the interactive menu calls
// this module directly with in-memory settings.

const { createBot, createFleet, modsConfig } = require('../')
const { resolveAddress } = require('./address')
const { authEnabledFromEnv } = require('./auth')

const DEFAULT_VERSION = '26.1.2'
const DEFAULT_DURATION_MS = 10000
const MASK = '***'
const SKIP_HOST = 'perahinzone.playwithbao.com'

function parseDuration (value) {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_DURATION_MS
}

function runRemoteTest (options = {}) {
  const env = options.env || process.env
  const log = options.log || ((...parts) => console.log(...parts))

  const host = options.host !== undefined ? options.host : env.TEST_HOST
  const port = options.port
  const version = options.version || DEFAULT_VERSION
  const username = options.username || env.TEST_USERNAME || 'RemoteSmokeBot'
  const durationMs = options.durationMs !== undefined
    ? options.durationMs
    : parseDuration(env.REMOTE_DURATION_MS)
  const auth = options.auth && typeof options.auth === 'object' ? options.auth : null
  const authEnabled = auth ? auth.enabled !== false : authEnabledFromEnv(env)
  const password = auth
    ? (auth.password || (auth.register && auth.register.password) || '')
    : (authEnabled ? (env.BOT_PASSWORD || '') : '')
  const useFleet = Boolean(options.fleet || env.BOT_NAMES || env.BOT_COUNT)
  const mods = options.mods !== undefined
    ? options.mods
    : (modsConfig.buildModOptions(modsConfig.optionalModsInfo()) || undefined)

  /** @type {(value?: any) => void} */
  let resolveFinished
  const finished = new Promise(resolve => { resolveFinished = resolve })
  const result = {
    controller: null,
    tracked: [],
    finished,
    durationMs,
    skipped: false,
    exitCode: 0
  }

  function safe (value) {
    let text = typeof value === 'string' ? value : String(value)
    if (password) text = text.split(password).join(MASK)
    return text
  }

  function botLog (name, ...parts) {
    log(`[${name}]`, ...parts.map(safe))
  }

  function errorMessage (error) {
    if (!error) return 'none'
    return safe(error && error.message ? error.message : String(error))
  }

  function earlyFinish (exitCode = 0) {
    result.skipped = true
    result.exitCode = exitCode
    resolveFinished(result)
    return result
  }

  if (!host) {
    log('SKIP: TEST_HOST is not set. Example:')
    log(`  TEST_HOST=${SKIP_HOST} BOT_PASSWORD=*** npm run test:remote`)
    return earlyFinish()
  }

  if (authEnabled && !password) {
    log('ERROR: BOT_PASSWORD is not set. Set it before running this opt-in test, or set BOT_AUTH_ENABLED=0 to disable chat authentication.')
    return earlyFinish(1)
  }

  const address = resolveAddress(host, port)
  log('connecting to', `${address.host}:${address.port}`,
    address.port === 25565
      ? '(default port 25565; SRV lookup handled by minecraft-protocol for hostnames)'
      : '(port taken from TEST_HOST or the interactive prompt)')
  log('mode:', useFleet ? 'fleet' : 'single bot')
  log('authentication:', authEnabled ? 'enabled (/register + /login)' : 'disabled')
  log('run length:', `${durationMs}ms`)
  if (useFleet) {
    const names = options.fleet && options.fleet.names
    log('bot list:', names
      ? names.join(', ')
      : (env.BOT_NAMES ? `BOT_NAMES=${env.BOT_NAMES}` : `BOT_COUNT=${env.BOT_COUNT}`))
  }

  const tracked = []
  result.tracked = tracked
  let timer = null
  let safetyTimer = null
  let firstConnectSeen = false
  let done = false
  /** @type {(reason?: string) => void} */
  let rawQuitAll = () => {}

  function record (name) {
    let rec = tracked.find(entry => entry.name === name)
    if (!rec) {
      rec = { name, bot: null, loggedIn: false, chatLines: 0, error: null, kicked: null }
      tracked.push(rec)
    }
    return rec
  }

  function resetTimer () {
    clearTimeout(timer)
    timer = setTimeout(finish, durationMs)
  }

  function onFirstConnect () {
    if (firstConnectSeen || done) return
    firstConnectSeen = true
    // Fallback: if no login ever happens, measure the run from connect.
    timer = setTimeout(finish, durationMs)
  }

  function wire (bot, name, logEvents) {
    const rec = record(name)
    rec.bot = bot

    bot._client.on('connect', onFirstConnect)

    bot.on('login', ({ username, uuid }) => {
      rec.loggedIn = true
      // The requested run window starts at login whenever login happens.
      resetTimer()
      if (logEvents) {
        botLog(name, 'login:', username, uuid)
        botLog(name, 'versionNormalizedTo:', bot.versionNormalizedTo)
      }
    })

    bot.on('chat', entry => {
      rec.chatLines += 1
      if (logEvents) botLog(name, 'chat', `[${entry.type}]`, `${entry.username}:`, entry.message)
    })

    bot.on('authCommand', ({ prompt }) => {
      if (logEvents) botLog(name, 'auth: detected', prompt, 'prompt; sent one command (masked)')
    })

    bot.on('authReply', ({ prompt, message, error }) => {
      if (logEvents) botLog(name, 'auth: server reply to', prompt, error ? '(error):' : ':', message)
    })

    bot.on('error', error => {
      rec.error = errorMessage(error)
      botLog(name, 'error:', rec.error)
    })

    bot.on('kicked', ({ reason }) => {
      rec.kicked = safe(reason)
      botLog(name, 'kicked:', rec.kicked)
    })
  }

  function finish () {
    if (done) return
    done = true
    clearTimeout(timer)
    clearTimeout(safetyTimer)

    for (const rec of tracked) {
      const state = rec.bot && rec.bot.auth && rec.bot.auth.state
      const clientState = rec.bot && rec.bot._client && rec.bot._client.state

      botLog(rec.name, 'summary:')
      botLog(rec.name, '  loginSucceeded:', rec.loggedIn)
      botLog(rec.name, '  prompt:', (state && state.prompt) || 'none')
      botLog(rec.name, '  commandSent:', (state && state.commandSent) || 'none')
      botLog(rec.name, '  serverReply:', (state && state.serverReply) || 'none')
      if (state && state.errorReply) botLog(rec.name, '  serverError:', state.errorReply)
      botLog(rec.name, '  chatLines:', rec.chatLines)
      botLog(rec.name, '  protocolState:', clientState || 'not started')
      if (rec.error && rec.error !== 'none') botLog(rec.name, '  error:', rec.error)
      if (rec.kicked) botLog(rec.name, '  kicked:', rec.kicked)

      if (!rec.loggedIn) {
        botLog(rec.name, 'NOTE: no login event was observed within the run window.')
      }
      if (clientState && clientState !== 'play') {
        botLog(rec.name, 'NOTE: bot never reached play state; chat auth could not be exercised.')
      }
    }

    rawQuitAll('remote smoke test complete')
    resolveFinished(result)
  }

  function quitAll (reason) {
    if (done) return
    done = true
    clearTimeout(timer)
    clearTimeout(safetyTimer)
    rawQuitAll(reason)
    resolveFinished(result)
  }

  if (useFleet) {
    // The fleet handles its own per-bot logging, with `[BotName]` prefixes and
    // password masking. We only count chats and build the summary here.
    const fleet = createFleet({
      host: address.host,
      port: address.port,
      version,
      mods,
      behaviors: options.behaviors,
      hideErrors: options.hideErrors,
      registerPattern: options.registerPattern,
      loginPattern: options.loginPattern,
      bots: options.fleet && options.fleet.names,
      maxBots: options.fleet && options.fleet.maxBots,
      staggerMs: options.fleet && options.fleet.staggerMs !== undefined
        ? options.fleet.staggerMs
        : (env.BOT_STAGGER_MS || 2000),
      auth: { mode: (auth && auth.mode) || 'offline', enabled: authEnabled, password },
      autoStart: false
    })

    rawQuitAll = reason => fleet.quitAll(reason)
    result.controller = { quitAll }

    for (const entry of fleet.entries) {
      record(typeof entry === 'string' ? entry : entry.username)
    }

    fleet.on('botAdded', bot => wire(bot, bot.options.username, false))
    fleet.on('botError', ({ username, error }) => {
      record(username).error = errorMessage(error)
    })

    fleet.start()
  } else {
    const bot = createBot({
      host: address.host,
      port: address.port,
      username,
      version,
      mods,
      behaviors: options.behaviors,
      hideErrors: options.hideErrors,
      registerPattern: options.registerPattern,
      loginPattern: options.loginPattern,
      auth: {
        mode: (auth && auth.mode) || 'offline',
        enabled: authEnabled,
        register: password ? { password } : undefined,
        login: password ? { password } : undefined
      }
    })

    rawQuitAll = reason => bot.quit(reason)
    result.controller = { quitAll }
    wire(bot, bot.options.username, true)
  }

  // Safety net: if no TCP connection is ever observed, do not hang forever.
  safetyTimer = setTimeout(() => {
    if (!firstConnectSeen && !done) {
      log('no TCP connection observed within the run window')
      finish()
    }
  }, durationMs + 5000)

  return result
}

module.exports = { runRemoteTest, DEFAULT_DURATION_MS, SKIP_HOST }
