'use strict'

// Several bots from bots.json (if present) or BOT_NAMES / BOT_COUNT.
// Run with `npm run fleet`.

const fs = require('fs')
const path = require('path')
const { loadEnv } = require('./env')
loadEnv()

const { createFleet, modsConfig } = require('../')
const { createLogger } = require('../src/logUtil')

const listPath = path.join(__dirname, '..', 'bots.json')
let bots
if (fs.existsSync(listPath)) {
  const parsed = JSON.parse(fs.readFileSync(listPath, 'utf8'))
  bots = Array.isArray(parsed) ? parsed : parsed.bots
  console.log('[fleet] using bots.json')
}

const info = modsConfig.optionalModsInfo()
const fleet = createFleet({
  host: process.env.TEST_HOST || process.env.HOST || 'localhost',
  username: process.env.BOT_USERNAME || 'MyBot',
  version: '26.1.2',
  bots,
  staggerMs: process.env.BOT_STAGGER_MS || 2000,
  auth: {
    mode: process.env.BOT_AUTH_MODE || 'offline',
    password: process.env.BOT_PASSWORD
  },
  mods: modsConfig.buildModOptions(info) || undefined
})

if (!process.env.BOT_PASSWORD) {
  console.log('[fleet] BOT_PASSWORD is not set; chat auth handlers are disabled.')
}

const log = createLogger({ secret: process.env.BOT_PASSWORD, prefix: '[fleet]' })

fleet.on('botLogin', bot => log('bot joined:', bot.options.username))
fleet.on('botError', ({ username, error }) => {
  log(`[${username}] error:`, error && error.message)
})
fleet.on('botKicked', ({ username, reason }) => log(`[${username}] kicked:`, reason))

process.on('SIGINT', () => fleet.quitAll('bye'))
