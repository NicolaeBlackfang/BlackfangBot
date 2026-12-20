'use strict'

const assert = require('assert')
const mc = require('minecraft-protocol')
const nbt = require('prismarine-nbt')

const { createFleet, resolveBotEntries } = require('../')
const { resolveBotList } = require('../src/fleetSources')

const FAKE_PASSWORD = 'localfakepw' // never the real server password

function runEnvTests () {
  assert.deepStrictEqual(
    resolveBotEntries({}, { BOT_NAMES: 'Bot1,Bot2,Bot3' }),
    ['Bot1', 'Bot2', 'Bot3']
  )
  assert.deepStrictEqual(
    resolveBotEntries({}, { BOT_COUNT: '3' }),
    ['Bot1', 'Bot2', 'Bot3']
  )
  assert.deepStrictEqual(
    resolveBotEntries({ bots: ['Alpha1'], username: 'Ignored' }, { BOT_NAMES: 'Bot1,Bot2' }),
    ['Alpha1']
  )

  const withOverrides = resolveBotEntries({
    bots: [{ username: 'Bot1', version: '1.21.1' }]
  }, {})
  assert.strictEqual(withOverrides.length, 1)
  assert.strictEqual(withOverrides[0].username, 'Bot1')
  assert.strictEqual(withOverrides[0].version, '1.21.1')

  assert.throws(() => resolveBotEntries({}, { BOT_NAMES: 'Bot1,BOT1' }), /duplicate/i)
  assert.throws(() => resolveBotEntries({ bots: ['ab'] }, {}), /3 to 16/i)
  assert.throws(() => resolveBotEntries({ bots: ['bad-name'] }, {}), /3 to 16/i)
  assert.throws(() => resolveBotEntries({ bots: [''] }, {}), /non-empty/i)
  assert.throws(() => resolveBotEntries({}, { BOT_COUNT: '25' }), /limit/i)
  assert.throws(() => resolveBotEntries({ maxBots: 2 }, { BOT_NAMES: 'Bot1,Bot2,Bot3' }), /limit/i)
  assert.throws(() => resolveBotEntries({}, { BOT_COUNT: 'abc' }), /positive integer/i)

  const raised = resolveBotEntries({ maxBots: 30 }, { BOT_COUNT: '25' })
  assert.strictEqual(raised.length, 25)

  const stale = [{ username: 'OldStaleName' }]
  assert.deepStrictEqual(
    resolveBotList({ BOT_NAMES: 'Fresh1,Fresh2' }, stale),
    { source: 'env', bots: undefined },
    'BOT_NAMES must beat a stale bots.json'
  )
  assert.deepStrictEqual(resolveBotList({}, stale), { source: 'bots.json', bots: stale })
  assert.deepStrictEqual(resolveBotList({}, undefined), { source: 'env', bots: undefined })

  console.log('fleet env parsing tests passed')
}

async function runFleetIntegrationTest () {
  const server = mc.createServer({
    'online-mode': false,
    host: '127.0.0.1',
    port: 0,
    version: '26.1',
    hideErrors: true
  })
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })

  const commands = []
  server.on('connection', client => {
    client.on('chat_command', packet => {
      commands.push({ username: client.username, command: packet.command })
    })
  })
  server.on('playerJoin', client => {
    client.write('system_chat', {
      content: nbt.comp({
        text: nbt.string('You need to register. Please use /register <password> <password>.')
      }),
      isActionBar: false
    })
  })

  const fleet = createFleet({
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    bots: ['FleetBot1', 'FleetBot2', 'FleetBot3'],
    staggerMs: 0,
    auth: { mode: 'offline', password: FAKE_PASSWORD }
  })

  await fleet.started
  assert.strictEqual(fleet.bots.length, 3, 'three bots created')

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`fleet timed out; commands=${JSON.stringify(commands)}`)), 8000)
    const poll = setInterval(() => {
      if (commands.length >= 3) {
        clearInterval(poll)
        clearTimeout(timer)
        setTimeout(resolve, 150)
      }
    }, 50)
  })

  fleet.quitAll('fleet test complete')
  server.close()

  const usernames = fleet.bots.map(bot => bot.options.username)
  assert.strictEqual(new Set(usernames).size, 3, 'usernames are distinct')
  assert.deepStrictEqual(usernames, ['FleetBot1', 'FleetBot2', 'FleetBot3'])

  const expected = `register ${FAKE_PASSWORD} ${FAKE_PASSWORD}`
  assert.strictEqual(commands.length, 3, `expected 3 commands, got ${JSON.stringify(commands)}`)
  for (const username of usernames) {
    const matching = commands.filter(entry => entry.username === username)
    assert.deepStrictEqual(matching, [{ username, command: expected }], `one register command for ${username}`)
  }
  for (const bot of fleet.bots) {
    assert.strictEqual(bot.auth.state.prompt, 'register')
    assert.strictEqual(bot.auth.state.commandSent, `/${expected}`)
  }

  console.log('fleet local integration test passed')
}

async function runFleetTests () {
  runEnvTests()
  await runFleetIntegrationTest()
}

module.exports = { runFleetTests }
