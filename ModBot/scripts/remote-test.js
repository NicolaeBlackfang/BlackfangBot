'use strict'

// Opt-in smoke test against a real server. Never run by `npm test`.
// Requires TEST_HOST and BOT_PASSWORD in the environment.
// Set BOT_NAMES (or BOT_COUNT) to start a fleet; otherwise one bot is used.

const { loadEnv } = require('./env')
loadEnv()

const { createBot, createFleet, modsConfig } = require('../')
const { resolveAddress } = require('../src/address')

const modsFromReport = modsConfig.buildModOptions(modsConfig.optionalModsInfo()) || undefined

const parsedDuration = Number.parseInt(process.env.REMOTE_DURATION_MS, 10)
const RUN_MS = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 10000
const host = process.env.TEST_HOST
const password = process.env.BOT_PASSWORD
const useFleet = Boolean(process.env.BOT_NAMES || process.env.BOT_COUNT)

const MASK = '***'

/** Mask the secret in anything that reaches the console. */
function safe (value) {
  let text = typeof value === 'string' ? value : String(value)
  if (password) text = text.split(password).join(MASK)
  return text
}

function log (...parts) {
  console.log('[remote]', ...parts.map(safe))
}

function botLog (name, ...parts) {
  console.log(`[${name}]`, ...parts.map(safe))
}

function errorMessage (error) {
  if (!error) return 'none'
  return safe(error && error.message ? error.message : String(error))
}

async function main () {
  if (!host) {
    log('SKIP: TEST_HOST is not set. Example:')
    log('  TEST_HOST=your-server.example BOT_PASSWORD=*** npm run test:remote')
    return
  }

  if (!password) {
    log('ERROR: BOT_PASSWORD is not set. Set it before running this opt-in test.')
    process.exitCode = 1
    return
  }

  const address = resolveAddress(host)
  log('connecting to', `${address.host}:${address.port}`,
    address.port === 25565
      ? '(default port 25565; SRV lookup handled by minecraft-protocol for hostnames)'
      : '(port taken from TEST_HOST)')
  log('mode:', useFleet ? 'fleet' : 'single bot')
  log('run length:', `${RUN_MS}ms`)
  if (useFleet) {
    log('bot list:', process.env.BOT_NAMES
      ? `BOT_NAMES=${process.env.BOT_NAMES}`
      : `BOT_COUNT=${process.env.BOT_COUNT}`)
  }

  const tracked = []
  let timer = null
  let safetyTimer = null
  let firstConnectSeen = false
  let finished = false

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
    timer = setTimeout(finish, RUN_MS)
  }

  function onFirstConnect () {
    if (firstConnectSeen || finished) return
    firstConnectSeen = true
    // Fallback: if no login ever happens, measure the run from connect.
    timer = setTimeout(finish, RUN_MS)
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
    if (finished) return
    finished = true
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

    controller.quitAll('remote smoke test complete')
  }

  let controller
  if (useFleet) {
    // The fleet handles its own per-bot logging, with `[BotName]` prefixes and
    // password masking. We only count chats and build the summary here.
    const fleet = createFleet({
      host,
      version: '26.1.2',
      mods: modsFromReport,
      staggerMs: process.env.BOT_STAGGER_MS || 2000,
      auth: { mode: 'offline', password },
      autoStart: false
    })

    controller = { quitAll: reason => fleet.quitAll(reason) }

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
      host,
      username: process.env.TEST_USERNAME || 'RemoteSmokeBot',
      version: '26.1.2',
      mods: modsFromReport,
      auth: {
        mode: 'offline',
        register: { password },
        login: { password }
      }
    })

    controller = { quitAll: reason => bot.quit(reason) }
    wire(bot, bot.options.username, true)
  }

  // Safety net: if no TCP connection is ever observed, do not hang forever.
  safetyTimer = setTimeout(() => {
    if (!firstConnectSeen) {
      log('no TCP connection observed within the run window')
      finish()
    }
  }, RUN_MS + 5000)
}

main().catch(error => {
  log('ERROR:', errorMessage(error))
  process.exitCode = 1
})
