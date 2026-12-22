'use strict'

const assert = require('assert')
const mc = require('minecraft-protocol')
const { createBot, parseBotsFile } = require('../')
const {
  clampToRadius,
  createSeededRandom,
  normalizeBehaviorSettings,
  parseBehaviorSettings,
  randomRoamTarget
} = require('../src/behaviors')

const TEST_GREETING = 'hello from behavior test'
const SPAWN = { x: 10, y: 65, z: -20 }

function runBehaviorUnitTests () {
  const enabled = parseBehaviorSettings({
    BOT_BEHAVIORS: ' jump , ROAM,greet ',
    BOT_JUMP_INTERVAL_S: '3.5',
    BOT_ROAM_RADIUS: '7.25',
    BOT_GREETING: '  hello there  '
  })
  assert.deepStrictEqual(enabled.enabled, ['jump', 'roam', 'greet'])
  assert.strictEqual(enabled.jump, true)
  assert.strictEqual(enabled.jumpIntervalMs, 3500)
  assert.strictEqual(enabled.roam, true)
  assert.strictEqual(enabled.roamRadius, 7.25)
  assert.strictEqual(enabled.greet, true)
  assert.strictEqual(enabled.greeting, 'hello there')

  const disabled = parseBehaviorSettings({
    BOT_BEHAVIORS: '',
    BOT_JUMP_INTERVAL_S: 'not a number',
    BOT_ROAM_RADIUS: '-1',
    BOT_GREETING: 'ignored'
  })
  assert.deepStrictEqual(disabled.enabled, [])
  assert.strictEqual(disabled.jump, false)
  assert.strictEqual(disabled.roam, false)
  assert.strictEqual(disabled.greet, false)
  assert.strictEqual(disabled.greeting, null)

  assert.throws(
    () => parseBehaviorSettings({ BOT_BEHAVIORS: 'jump,attack' }),
    /Unknown BOT_BEHAVIORS/
  )
  assert.throws(
    () => parseBehaviorSettings({ BOT_BEHAVIORS: 'jump', BOT_JUMP_INTERVAL_S: '0' }),
    /BOT_JUMP_INTERVAL_S/
  )
  assert.throws(
    () => parseBehaviorSettings({ BOT_BEHAVIORS: 'roam', BOT_ROAM_RADIUS: '-2' }),
    /BOT_ROAM_RADIUS/
  )
  assert.throws(
    () => parseBehaviorSettings({ BOT_BEHAVIORS: 'greet' }),
    /BOT_GREETING/
  )
  assert.throws(
    () => parseBehaviorSettings({ BOT_BEHAVIORS: 'greet', BOT_GREETING: '/not-a-greeting' }),
    /must not start/
  )

  const structured = normalizeBehaviorSettings({
    jump: true,
    jumpIntervalMs: 250,
    roam: true,
    roamRadius: 4,
    greet: true,
    greeting: TEST_GREETING
  })
  assert.deepStrictEqual(structured.enabled, ['jump', 'roam', 'greet'])
  assert.strictEqual(structured.jumpIntervalMs, 250)

  // Seeded roam bounds: every target must stay inside the closed disk.
  const random = createSeededRandom(123456)
  const radius = 7
  let moved = false
  for (let i = 0; i < 500; i += 1) {
    const target = randomRoamTarget(SPAWN, radius, random)
    const distance = Math.hypot(target.x - SPAWN.x, target.z - SPAWN.z)
    assert.ok(distance <= radius + 1e-9, `target outside radius: ${distance}`)
    assert.strictEqual(target.y, SPAWN.y)
    if (distance > 0.01) moved = true
  }
  assert.ok(moved, 'seeded RNG produced at least one movement')

  const far = clampToRadius({ x: SPAWN.x + 100, y: 999, z: SPAWN.z }, SPAWN, 3)
  assert.ok(Math.abs(Math.hypot(far.x - SPAWN.x, far.z - SPAWN.z) - 3) <= 1e-9)
  assert.strictEqual(far.y, SPAWN.y)

  assert.deepStrictEqual(parseBotsFile('["Bot1","Bot2"]'), ['Bot1', 'Bot2'])
  assert.deepStrictEqual(parseBotsFile('{"bots":["Bot1"]}'), ['Bot1'])
  assert.strictEqual(parseBotsFile(''), undefined)
  assert.throws(() => parseBotsFile('{oops'), /JSON|Unexpected/i)
  assert.throws(() => parseBotsFile('{"bots":"Bot1"}'), /"bots" array/i)

  console.log('behavior env and roam-bound unit tests passed')
}

async function runBehaviorIntegrationTest () {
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

  const received = { playerInput: [], positionLook: [], chatMessages: [], commands: [] }
  server.on('connection', client => {
    client.on('player_input', packet => received.playerInput.push(packet))
    client.on('position_look', packet => received.positionLook.push(packet))
    client.on('chat_message', packet => received.chatMessages.push(packet.message))
    client.on('chat_command', packet => received.commands.push(packet.command))
  })
  server.on('playerJoin', client => {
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
      x: SPAWN.x,
      y: SPAWN.y,
      z: SPAWN.z,
      dx: 0,
      dy: 0,
      dz: 0,
      yaw: 0,
      pitch: 0,
      flags: {}
    })
  })

  const bot = createBot({
    username: 'BehaviorBot',
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    auth: 'offline',
    behaviors: normalizeBehaviorSettings({
      jump: true,
      jumpIntervalS: 0.15,
      roam: true,
      roamRadius: 4,
      greet: true,
      greeting: TEST_GREETING
    })
  })
  bot.on('error', error => { throw error })

  await new Promise((resolve, reject) => {
    const guard = setTimeout(() => {
      bot.quit('behavior test timeout')
      reject(new Error(`behavior test timed out: ${JSON.stringify(received)}`))
    }, 8000)
    const finish = setTimeout(() => bot.quit('behavior test complete'), 1400)
    bot.once('end', () => {
      clearTimeout(guard)
      clearTimeout(finish)
      resolve()
    })
  })
  server.close()

  assert.ok(
    received.playerInput.some(packet => packet.inputs && packet.inputs.jump === true),
    `jump input packet missing: ${JSON.stringify(received.playerInput)}`
  )
  assert.ok(
    received.playerInput.some(packet => packet.inputs && packet.inputs.jump === false),
    `jump release packet missing: ${JSON.stringify(received.playerInput)}`
  )
  const roamMoves = received.positionLook.filter(packet => {
    const distance = Math.hypot(packet.x - SPAWN.x, packet.z - SPAWN.z)
    return distance > 0.01 && distance <= 4.001
  })
  assert.ok(
    roamMoves.length >= 1,
    `at least one in-radius roam move expected: ${JSON.stringify(received.positionLook)}`
  )
  assert.deepStrictEqual(
    received.chatMessages.filter(message => message === TEST_GREETING),
    [TEST_GREETING],
    `exactly one greeting chat message expected: ${JSON.stringify(received.chatMessages)}`
  )
  assert.deepStrictEqual(received.commands, [], 'greeting must not be sent as a command')

  console.log('behavior local integration test passed', {
    jumpPackets: received.playerInput.length,
    positionPackets: received.positionLook.length,
    roamMoves: roamMoves.length,
    greetings: received.chatMessages.filter(message => message === TEST_GREETING).length
  })
}

async function runBehaviorTests () {
  runBehaviorUnitTests()
  await runBehaviorIntegrationTest()
}

module.exports = { runBehaviorTests }
