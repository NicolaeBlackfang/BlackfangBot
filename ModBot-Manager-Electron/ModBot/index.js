'use strict'

const Bot = require('./src/bot')
const fleet = require('./src/fleet')

/**
 * Create a mineflayer-style bot connected to a Minecraft server.
 * Options are documented by `BotOptions` in `src/bot.js` (host, port,
 * username, version, auth, registerPattern, loginPattern, mods, behaviors,
 * env, hideErrors).
 *
 * @param {import('./src/bot').BotOptions} [options]
 * @returns {Bot}
 */
function createBot (options) {
  return new Bot(options)
}

/**
 * Create and start several bots that share host, version, mods and password.
 * Names come from `options.bots`, or from BOT_NAMES / BOT_COUNT.
 *
 * @param {import('./src/fleet').FleetOptions} [options]
 * @returns {import('./src/fleet').Fleet}
 */
function createFleet (options) {
  return fleet.createFleet(options)
}

module.exports = {
  createBot,
  Bot,
  createFleet,
  Fleet: fleet.Fleet,
  resolveBotEntries: fleet.resolveBotEntries,
  validateBotName: fleet.validateBotName,
  parseBotsFile: fleet.parseBotsFile,
  modsConfig: require('./src/modsConfig')
}
