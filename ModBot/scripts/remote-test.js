'use strict'

// Opt-in smoke test against a real server. Never run by `npm test`.
// Requires TEST_HOST and BOT_PASSWORD in the environment.
// Set BOT_NAMES (or BOT_COUNT) to start a fleet; otherwise one bot is used.
// The implementation lives in src/remoteTest.js so the interactive menu can
// reuse it without changing this script's behavior or exit codes.

const { loadEnv } = require('./env')
loadEnv()

const { authEnabledFromEnv } = require('../src/auth')
const { runRemoteTest } = require('../src/remoteTest')

function safe (value) {
  const text = typeof value === 'string' ? value : String(value)
  const secret = authEnabledFromEnv() ? (process.env.BOT_PASSWORD || '') : ''
  return secret ? text.split(secret).join('***') : text
}

async function main () {
  const result = runRemoteTest()
  if (result.exitCode) process.exitCode = result.exitCode
  await result.finished
}

main().catch(error => {
  console.log('[remote] ERROR:', safe(error && error.message ? error.message : error))
  process.exitCode = 1
})
