'use strict'

const Bot = require('./src/bot')
const fleet = require('./src/fleet')

/**
 * Create a mineflayer-style bot connected to a Minecraft server.
 *
 * @param {object} [options]
 * @param {string} [options.host='localhost'] - Hostname, optionally containing
 *   a port (`"example.com:25570"`) or a bracketed IPv6 literal
 *   (`"[::1]:25570"`).
 * @param {number|string} [options.port=25565] - Optional TCP port. When
 *   omitted (or 25565), minecraft-protocol performs the `_minecraft._tcp.<host>`
 *   SRV lookup itself.
 * @param {string} [options.username='ModBot']
 * @param {string} [options.version='26.1.2']
 * @param {string|object|function} [options.auth='offline'] - Auth mode, or
 *   `{ mode, register: { password }, login: { password } }` for chat-account
 *   servers. Commands are sent once when a matching prompt appears.
 * @param {RegExp|string} [options.registerPattern] - Register prompt matcher.
 * @param {RegExp|string} [options.loginPattern] - Login prompt matcher.
 * @param {object} [options.mods] - Loader and required mod list.
 * @returns {Bot}
 */
function createBot (options) {
  return new Bot(options)
}

/**
 * Create and start several bots that share host, version, mods and password.
 * Names come from `options.bots`, or from BOT_NAMES / BOT_COUNT.
 *
 * @param {object} [options]
 * @param {Array<string|object>} [options.bots]
 * @param {number} [options.maxBots=20]
 * @param {number} [options.staggerMs=2000]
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
