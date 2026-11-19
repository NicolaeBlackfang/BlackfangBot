'use strict'

// One bot. Run with `npm run bot`.
// Copy .env.example to .env and set BOT_PASSWORD there (or in your shell).

const { loadEnv } = require('./env')
loadEnv()

const { createBot, modsConfig } = require('../')
const { createLogger } = require('../src/logUtil')

const log = createLogger({ secret: process.env.BOT_PASSWORD, prefix: `[${process.env.BOT_USERNAME || 'MyBot'}]` })
const info = modsConfig.optionalModsInfo()
const bot = createBot({
  host: process.env.TEST_HOST || process.env.HOST || 'localhost',
  username: process.env.BOT_USERNAME || 'MyBot',
  version: '26.1.2',
  auth: {
    mode: process.env.BOT_AUTH_MODE || 'offline',
    password: process.env.BOT_PASSWORD
  },
  mods: modsConfig.buildModOptions(info) || undefined
})

if (!process.env.BOT_PASSWORD) {
  console.log('[run-bot] BOT_PASSWORD is not set; chat auth handlers are disabled.')
}

bot.on('login', ({ username }) => log('login:', username))
bot.on('chat', entry => log('chat', `[${entry.type}]`, `${entry.username}:`, entry.message))
bot.on('kicked', ({ reason }) => log('kicked:', reason))
bot.on('error', error => log('error:', error.message))
bot.on('end', reason => log('end:', reason))

process.on('SIGINT', () => bot.quit('bye'))
