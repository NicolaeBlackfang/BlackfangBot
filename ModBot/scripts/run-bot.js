'use strict'

// One bot. Run with `npm run bot`.
// Copy .env.example to .env and set BOT_PASSWORD there (or in your shell).

const { loadEnv } = require('./env')
loadEnv()

const { createBot, modsConfig } = require('../')
const { createLogger } = require('../src/logUtil')
const { parseBehaviorSettings } = require('../src/behaviors')
const { authEnabledFromEnv } = require('../src/auth')
const { startControl } = require('../src/control')

const authEnabled = authEnabledFromEnv()
const log = createLogger({ secret: process.env.BOT_PASSWORD, prefix: `[${process.env.BOT_USERNAME || 'MyBot'}]` })
const info = modsConfig.optionalModsInfo()
const bot = createBot({
  host: process.env.TEST_HOST || process.env.HOST || 'localhost',
  port: process.env.PORT || undefined,
  username: process.env.BOT_USERNAME || 'MyBot',
  version: process.env.BOT_VERSION || '26.1.2',
  auth: {
    mode: process.env.BOT_AUTH_MODE || 'offline',
    enabled: authEnabled,
    password: authEnabled ? process.env.BOT_PASSWORD : undefined
  },
  mods: modsConfig.buildModOptions(info) || undefined,
  behaviors: parseBehaviorSettings(process.env)
})

if (!authEnabled) {
  console.log('[run-bot] Server authentication is disabled; no /register or /login will be sent.')
} else if (!process.env.BOT_PASSWORD) {
  console.log('[run-bot] BOT_PASSWORD is not set; chat auth handlers are disabled.')
}

bot.on('login', ({ username }) => log('login:', username))
bot.on('chat', entry => log('chat', `[${entry.type}]`, `${entry.username}:`, entry.message))
bot.on('kicked', ({ reason }) => log('kicked:', reason))
bot.on('error', error => log('error:', error.message))
bot.on('end', reason => log('end:', reason))

const stopControl = startControl({
  getBots: () => [bot],
  names: [bot.options.username],
  input: process.stdin,
  output: process.stdout
})

function shutdown () {
  bot.quit('bye')
  // Release the stdin control listener so SIGINT exits cleanly.
  stopControl()
  process.stdin.destroy()
  setTimeout(() => process.exit(0), 400).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
