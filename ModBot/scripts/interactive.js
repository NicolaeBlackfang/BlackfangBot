'use strict'

// Opt-in guided CLI. Existing `npm run bot` / `npm run fleet` scripts and the
// Manager's JSON-lines control protocol are untouched. Every choice made here
// stays in memory: no .env, bots.json, or mods-info/* file is written.

const { loadEnv } = require('./env')
loadEnv()

const { createBot, createFleet } = require('../')
const { createLogger } = require('../src/logUtil')
const { createPrompter, Cancelled } = require('../src/interactive/prompt')
const {
  collectConfig,
  buildBotOptions,
  formatSummary
} = require('../src/interactive/config')
const { createRuntimeMenu, masker } = require('../src/interactive/runtime')
const { runRemoteTest } = require('../src/remoteTest')

async function main () {
  const prompter = createPrompter(process.stdin, process.stdout)
  let secret = ''

  try {
    const config = await collectConfig(prompter, process.env)
    secret = typeof config.auth.password === 'string' ? config.auth.password : ''

    console.log('\n--- Configuration (in memory only) ---')
    console.log(formatSummary(config))

    const start = await prompter.askYesNo('\nStart with these settings?', true)
    if (!start) {
      console.log('Cancelled; no settings were saved.')
      return
    }

    const base = buildBotOptions(config)
    let bots = []
    let names = []
    let controller
    let menu = null

    if (config.mode === 'remote') {
      const result = runRemoteTest({
        ...base,
        env: process.env,
        host: config.connection.host,
        port: config.connection.port,
        username: config.username,
        fleet: config.fleet,
        durationMs: config.durationMs
      })
      if (result.skipped) {
        if (result.exitCode) process.exitCode = result.exitCode
        return
      }
      controller = result.controller
      names = config.fleet ? config.fleet.names : [config.username]
      result.finished.then(() => {
        if (menu) menu.stop()
      })
    } else if (config.mode === 'fleet') {
      const fleet = createFleet({
        ...base,
        bots: config.fleet.names,
        maxBots: config.fleet.maxBots,
        staggerMs: config.fleet.staggerMs,
        autoStart: true
      })
      bots = fleet.bots
      names = config.fleet.names
      controller = fleet
    } else {
      const bot = createBot({ ...base, username: config.username })
      const log = createLogger({ secret, prefix: `[${config.username}]` })
      bot.on('error', error => log('error:', error))
      bots = [bot]
      names = [config.username]
      controller = { quitAll: reason => bot.quit(reason) }
    }

    menu = createRuntimeMenu({
      prompter,
      bots,
      names,
      controller,
      secret
    })
    await menu.run()
  } catch (error) {
    if (error instanceof Cancelled) {
      console.log('\nCancelled; no settings were saved.')
      return
    }
    const safe = masker(secret)
    console.error(`[menu] ERROR: ${safe(error && error.message ? error.message : error)}`)
    process.exitCode = 1
  } finally {
    prompter.close()
  }
}

main()
