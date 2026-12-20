'use strict'

/**
 * Decide where run-fleet gets its bot list.
 *
 * The Manager always sends BOT_NAMES/BOT_COUNT and also rewrites bots.json for
 * each run. When those variables are present they win, so a stale bots.json
 * can never override the names the user just configured.
 */
function resolveBotList (env = process.env, botsFile) {
  if (env.BOT_NAMES || env.BOT_COUNT) {
    return { source: 'env', bots: undefined }
  }
  if (botsFile) {
    return { source: 'bots.json', bots: botsFile }
  }
  return { source: 'env', bots: undefined }
}

module.exports = { resolveBotList }
