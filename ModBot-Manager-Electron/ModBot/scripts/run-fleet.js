'use strict'

// Several bots from bots.json (if present) or BOT_NAMES / BOT_COUNT.
// Run with `npm run fleet`.

const fs = require('fs')
const path = require('path')
const { loadEnv } = require('./env')
loadEnv()

const { createFleet, modsConfig, parseBotsFile } = require('../')
const { createLogger } = require('../src/logUtil')
const { parseBehaviorSettings } = require('../src/behaviors')
const { authEnabledFromEnv } = require('../src/auth')
const { startControl } = require('../src/control')
const { resolveBotList } = require('../src/fleetSources')

const authEnabled = authEnabledFromEnv()
const listPath = path.join(__dirname, '..', 'bots.json')
let botsFile
if (fs.existsSync(listPath)) {
  try {
    botsFile = parseBotsFile(fs.readFileSync(listPath, 'utf8'))
  } catch (error) {
    console.error(`[fleet] ignoring invalid bots.json: ${error.message}`)
  }
}
// Explicit Manager env wins. A stale bots.json must never override the names
// the user just configured in the UI.
const botList = resolveBotList(process.env, botsFile)
const bots = botList.bots
console.log(`[fleet] using ${botList.source}`)

const info = modsConfig.optionalModsInfo()
const fleet = createFleet({
  host: process.env.TEST_HOST || process.env.HOST || 'localhost',
  port: process.env.PORT || undefined,
  username: process.env.BOT_USERNAME || 'MyBot',
  version: process.env.BOT_VERSION || '26.1.2',
  bots,
  staggerMs: process.env.BOT_STAGGER_MS || 2000,
  auth: {
    mode: process.env.BOT_AUTH_MODE || 'offline',
    enabled: authEnabled,
    password: authEnabled ? process.env.BOT_PASSWORD : undefined
  },
  mods: modsConfig.buildModOptions(info) || undefined,
  behaviors: parseBehaviorSettings(process.env)
})

if (!authEnabled) {
  console.log('[fleet] Server authentication is disabled; no /register or /login will be sent.')
} else if (!process.env.BOT_PASSWORD) {
  console.log('[fleet] BOT_PASSWORD is not set; chat auth handlers are disabled.')
}

const log = createLogger({ secret: process.env.BOT_PASSWORD, prefix: '[fleet]' })

fleet.on('botLogin', bot => log('bot joined:', bot.options.username))
fleet.on('botError', ({ username, error }) => {
  log(`[${username}] error:`, error && error.message)
})
fleet.on('botKicked', ({ username, reason }) => log(`[${username}] kicked:`, reason))

const stopControl = startControl({
  getBots: () => fleet.bots,
  names: fleet.entries.map((entry) => (typeof entry === 'string' ? entry : entry.username)),
  handleBotAction: (name, action) => {
    if (action === 'pause') return fleet.pauseBot(name) ? 'paused' : 'not_found'
    if (action === 'disconnect') return fleet.disconnectBot(name) ? 'disconnected' : 'not_found'
    if (action === 'resume') return fleet.resumeBot(name) ? 'resuming' : 'unavailable'
    if (action === 'reconnect') return fleet.reconnectBot(name) ? 'reconnecting' : 'not_found'
    return 'unsupported'
  },
  input: process.stdin,
  output: process.stdout
})

function shutdown () {
  fleet.quitAll('bye')
  // The JSON-lines control listener on stdin keeps Node's event loop alive
  // even after every bot quits. Detach it so SIGINT exits cleanly without a
  // SIGKILL from the manager.
  stopControl()
  process.stdin.destroy()
  // Node keeps the piped stdout/stderr handles referenced while the manager
  // holds the pipes open. Exit shortly after the bot disconnect lines flush so
  // the manager never has to fall back to SIGKILL.
  setTimeout(() => process.exit(0), 400).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
