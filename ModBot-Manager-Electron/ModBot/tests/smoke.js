'use strict'

const assert = require('assert')
const mc = require('minecraft-protocol')
const nbt = require('prismarine-nbt')
const { createBot } = require('../')
const { resolveVersion } = require('../src/version')
const { authEnabledFromEnv } = require('../src/auth')
const { componentToText } = require('../src/chatUtil')
const { runAddressTests } = require('./address')
const { runFleetTests } = require('./fleet')
const { runRecoveryTests } = require('./recovery')
const { runModsTests } = require('./mods')
const { runHandshakeConfigTests } = require('./handshakeConfig')
const { runBehaviorTests } = require('./behaviors')
const { runControlTests } = require('./control')
const { runInteractiveTests } = require('./interactive')

const FAKE_PASSWORD = 'localfakepw' // used only by local tests, never the real password

async function coreUnitTests () {
  const resolved = resolveVersion('26.1.2')
  assert.strictEqual(resolved.requested, '26.1.2')
  assert.strictEqual(resolved.protocolVersion, 775)
  assert.strictEqual(resolved.clientVersion, '26.1')
  assert.strictEqual(resolved.normalized, true)
  assert.strictEqual(authEnabledFromEnv({}), true)
  assert.strictEqual(authEnabledFromEnv({ BOT_AUTH_ENABLED: '0' }), false)
  assert.strictEqual(authEnabledFromEnv({ BOT_AUTH_ENABLED: 'false' }), false)
  assert.strictEqual(authEnabledFromEnv({ BOT_AUTH_ENABLED: '1' }), true)
  assert.strictEqual(
    componentToText({
      type: 'compound',
      value: {
        translate: { type: 'string', value: 'multiplayer.player.joined' },
        with: { type: 'list', value: { type: 'compound', value: [{ text: { type: 'string', value: 'ChatPair2' } }] } }
      }
    }),
    'multiplayer.player.joined'
  )

  const bot = createBot({ username: 'UnitBot', host: '127.0.0.1', port: 1 })
  bot.on('error', () => {})
  assert.deepStrictEqual(bot.position, { x: 0, y: 0, z: 0 })
  bot.position.x = 123
  assert.deepStrictEqual(bot.position, { x: 0, y: 0, z: 0 })
  assert.strictEqual(bot.versionNormalizedTo, '26.1')
  assert.throws(() => bot.chat('too early'), /login/)
  bot.quit('unit test done')
  await new Promise(resolve => bot.once('end', resolve))
}

function writeTestWorld (client) {
  client.write('spawn_position', {
    globalPos: {
      dimensionName: 'minecraft:overworld',
      location: { x: 0, y: 64, z: 0 }
    },
    yaw: 0,
    pitch: 0
  })
  client.write('position', {
    teleportId: 1,
    x: 10,
    y: 65,
    z: -20,
    dx: 0,
    dy: 0,
    dz: 0,
    yaw: 0,
    pitch: 0,
    flags: {}
  })
  client.write('spawn_entity', {
    entityId: 42,
    objectUUID: '00000000-0000-0000-0000-0000000000ff',
    type: 67,
    x: 1,
    y: 2,
    z: 3,
    velocity: { x: 0, y: 0, z: 0 },
    pitch: 0,
    yaw: 0,
    headPitch: 0,
    objectData: 0
  })
  client.write('system_chat', {
    content: nbt.comp({ text: nbt.string('hello from smoke server') }),
    isActionBar: false
  })
}

async function runAuthTest ({ promptText, auth, label, expectedCommand, expectedPrompt }) {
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
    client.on('chat_command', packet => commands.push(packet.command))
  })
  server.on('playerJoin', (client) => {
    // A plain announcement that merely mentions the command must be ignored.
    client.write('system_chat', {
      content: nbt.comp({ text: nbt.string(`Announcement: everyone talks about ${expectedPrompt}.`) }),
      isActionBar: false
    })
    // Two prompts: the command must still be sent only once.
    for (let i = 0; i < 2; i++) {
      client.write('system_chat', {
        content: nbt.comp({ text: nbt.string(promptText) }),
        isActionBar: false
      })
    }
  })

  const bot = createBot({
    username: 'AuthBot',
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    auth
  })
  bot.on('error', err => { throw err })

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      bot.quit(`${label} timeout`)
      reject(new Error(`${label} timed out; commands=${JSON.stringify(commands)}`))
    }, 6000)
    server.on('connection', client => {
      client.on('chat_command', () => {
        if (commands.length >= 1) {
          clearTimeout(timer)
          setTimeout(() => bot.quit(`${label} complete`), 150)
        }
      })
    })
    bot.once('end', resolve)
  })

  server.close()

  assert.deepStrictEqual(commands, [expectedCommand], `${label}: command sent exactly once and correctly`)
  assert.strictEqual(bot.auth.state.prompt, expectedPrompt, `${label}: prompt`)
  assert.strictEqual(bot.auth.state.registerSent, expectedPrompt === 'register', `${label}: registerSent`)
  assert.strictEqual(bot.auth.state.loginSent, expectedPrompt === 'login', `${label}: loginSent`)
  assert.ok(bot.auth.state.commandSent.includes(FAKE_PASSWORD), `${label}: command recorded`)
  console.log(`${label} passed`)

  return commands
}

async function runIntegrationTest ({ listenPort, botOptions, label, expectHandshakePort }) {
  const server = mc.createServer({
    'online-mode': false,
    host: '127.0.0.1',
    port: listenPort,
    version: '26.1',
    hideErrors: true
  })
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })

  const actualPort = server.socketServer.address().port
  const resolvedBotOptions = listenPort === 0
    ? { ...botOptions, port: actualPort }
    : botOptions

  let observedHandshakePort
  if (expectHandshakePort !== undefined) {
    server.on('connection', client => {
      client.on('set_protocol', packet => { observedHandshakePort = packet.serverPort })
    })
  }

  const received = { login: false, spawn: false, move: false, chat: [], entitySpawn: false }
  server.on('playerJoin', writeTestWorld)

  const bot = createBot({
    username: 'IntegrationBot',
    version: '26.1.2',
    auth: 'offline',
    ...resolvedBotOptions
  })

  bot.on('error', err => { throw err })
  bot.on('login', () => { received.login = true })
  bot.on('spawn', () => { received.spawn = true })
  bot.on('move', () => { received.move = true })
  bot.on('chat', entry => { received.chat.push(entry.message) })
  bot.on('entitySpawn', () => { received.entitySpawn = true })

  bot.on('login', () => {
    setTimeout(() => bot.chat('hello from bot'), 50)
    setTimeout(() => bot.quit(`${label} complete`), 400)
  })

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      bot.quit(`${label} timeout`)
      reject(new Error(`${label} timed out: ${JSON.stringify(received)}`))
    }, 8000)
    bot.once('end', () => {
      clearTimeout(timer)
      resolve()
    })
  })

  server.close()

  assert.ok(received.login, `${label}: login event`)
  assert.ok(received.spawn, `${label}: spawn event`)
  assert.ok(received.move, `${label}: move event`)
  assert.ok(received.entitySpawn, `${label}: entitySpawn event`)
  assert.ok(
    received.chat.some(m => String(m).includes('hello from smoke server')),
    `${label}: chat event: ${JSON.stringify(received.chat)}`
  )
  assert.deepStrictEqual(bot.position, { x: 10, y: 65, z: -20 }, `${label}: position`)

  if (expectHandshakePort !== undefined) {
    assert.strictEqual(bot.port, expectHandshakePort, `${label}: bot.port`)
    assert.strictEqual(bot.options.port, expectHandshakePort, `${label}: bot.options.port`)
    assert.strictEqual(observedHandshakePort, expectHandshakePort, `${label}: handshake serverPort`)
  }

  console.log(`${label} passed`, received)
}

// Polymer-style configuration handshake: the server sends `ping` and waits for
// `pong` before continuing. The bot must answer or it never reaches play.
async function runPingPongTest () {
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

  const pongs = []
  server.on('playerJoin', (client) => {
    client.on('pong', packet => pongs.push(packet.id))
    client.write('ping', { id: 595830 })
    client.write('ping', { id: 595830 })
  })

  const bot = createBot({
    username: 'PingBot',
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    auth: 'offline'
  })
  bot.on('error', err => { throw err })

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      bot.quit('ping/pong timeout')
      reject(new Error(`ping/pong timed out; pongs=${JSON.stringify(pongs)}`))
    }, 6000)
    server.on('playerJoin', client => {
      client.on('pong', () => {
        if (pongs.length >= 2) {
          clearTimeout(timer)
          setTimeout(() => bot.quit('ping/pong complete'), 100)
        }
      })
    })
    bot.once('end', resolve)
  })

  server.close()
  assert.deepStrictEqual(pongs, [595830, 595830], 'both ping packets were answered with pong')
  console.log('ping/pong (configuration handshake) passed')
}

async function runAuthDisabledTest () {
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
  server.on('connection', client => client.on('chat_command', packet => commands.push(packet.command)))
  server.on('playerJoin', client => {
    client.write('system_chat', {
      content: nbt.comp({ text: nbt.string('You need to register. Please use /register <password> <password>.') }),
      isActionBar: false
    })
  })

  const bot = createBot({
    username: 'NoAuthBot',
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    auth: { mode: 'offline', enabled: false, register: { password: FAKE_PASSWORD } }
  })
  bot.on('error', err => { throw err })

  await new Promise((resolve) => {
    setTimeout(() => bot.quit('auth disabled test complete'), 400)
    bot.once('end', resolve)
  })
  server.close()

  assert.strictEqual(bot.auth.enabled, false, 'auth controller reports disabled')
  assert.deepStrictEqual(commands, [], 'no /register or /login was sent when auth is disabled')
  console.log('auth (disabled) passed')
}

;(async () => {
  await coreUnitTests()
  runAddressTests()
  runHandshakeConfigTests()
  await runBehaviorTests()
  await runModsTests()
  await runFleetTests()
  await runRecoveryTests()
  await runControlTests()
  await runInteractiveTests()
  await runPingPongTest()
  await runAuthDisabledTest()

  await runAuthTest({
    label: 'auth (register prompt, sent once)',
    promptText: 'You need to register. Please use /register <password> <password>.',
    auth: { mode: 'offline', register: { password: FAKE_PASSWORD } },
    expectedCommand: `register ${FAKE_PASSWORD} ${FAKE_PASSWORD}`,
    expectedPrompt: 'register'
  })

  await runAuthTest({
    label: 'auth (login prompt, sent once)',
    promptText: 'You are not logged in. Please use /login <password>.',
    auth: { mode: 'offline', login: { password: FAKE_PASSWORD } },
    expectedCommand: `login ${FAKE_PASSWORD}`,
    expectedPrompt: 'login'
  })

  await runAuthTest({
    label: 'auth (colour-coded prompt, sent once)',
    promptText: '§6Use /register <password> <password> to claim this account.',
    auth: { mode: 'offline', register: { password: FAKE_PASSWORD } },
    expectedCommand: `register ${FAKE_PASSWORD} ${FAKE_PASSWORD}`,
    expectedPrompt: 'register'
  })

  await runIntegrationTest({
    label: 'integration (explicit ephemeral port)',
    listenPort: 0,
    botOptions: { host: '127.0.0.1' } // port filled in from the bound server
  })

  await runIntegrationTest({
    label: 'integration (no port given, default 25565)',
    listenPort: 25565,
    botOptions: { host: '127.0.0.1' }, // no port option at all
    expectHandshakePort: 25565
  })
})().catch(err => {
  const secret = process.env.BOT_PASSWORD
  let text = err && err.stack ? err.stack : String(err)
  if (secret) text = text.split(secret).join('***')
  console.error(text)
  process.exitCode = 1
})
