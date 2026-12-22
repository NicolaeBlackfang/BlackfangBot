'use strict'

// Local loopback self-test used by ModBot Manager. It never contacts a remote
// server or reads the user's password. Prints one MODSELFTEST JSON summary line.

const { PassThrough } = require('node:stream')
const mc = require('minecraft-protocol')
const nbt = require('prismarine-nbt')
const { createBot } = require('../')
const { normalizeBehaviorSettings } = require('../src/behaviors')
const { startControl } = require('../src/control')

const TEST_GREETING = 'hello from selftest'
const TEST_MESSAGE = 'selftest chat command'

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
  client.write('system_chat', {
    content: nbt.comp({ text: nbt.string('hello from smoke server') }),
    isActionBar: false
  })
}

async function run () {
  const started = Date.now()
  const steps = []
  const step = (name, ok, detail) => steps.push({ name, ok, detail })

  // Raw packet harness: minecraft-protocol's server typings only expose the
  // high-level events, so the loopback test server is intentionally untyped.
  /** @type {any} */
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
  const port = server.socketServer.address().port
  step('Loopback server', true, `127.0.0.1:${port}`)

  const received = { playerInput: [], positionLook: [], chatMessages: [], commands: [], serverChat: [] }
  server.on('playerJoin', writeTestWorld)
  server.on('connection', client => {
    client.on('player_input', packet => received.playerInput.push(packet))
    client.on('position_look', packet => received.positionLook.push(packet))
    client.on('chat_message', packet => received.chatMessages.push(packet.message))
    client.on('chat_command', packet => received.commands.push(packet.command))
  })

  const bot = createBot({
    username: 'SelfTestBot',
    host: '127.0.0.1',
    port,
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

  const errors = []
  let loggedIn = false
  let spawned = false
  bot.on('error', error => errors.push(error && error.message ? error.message : String(error)))
  bot.on('chat', entry => received.serverChat.push(entry.message))
  bot.on('login', () => { loggedIn = true })
  bot.on('spawn', () => { spawned = true })

  const controlInput = new PassThrough()
  const controlOutput = new PassThrough()
  const controlResults = []
  controlOutput.on('data', chunk => {
    for (const line of chunk.toString().split(/\r?\n/).filter(Boolean)) {
      try {
        const obj = JSON.parse(line)
        if (obj.type === 'chatResult') controlResults.push(obj)
      } catch { /* ignore */ }
    }
  })
  const stopControl = startControl({
    getBots: () => [bot],
    names: [bot.options.username],
    input: controlInput,
    output: controlOutput
  })

  // Give login, spawn, behaviors, and the control channel time to run.
  await new Promise(resolve => setTimeout(resolve, 800))
  controlInput.write(`${JSON.stringify({ type: 'chat', message: TEST_MESSAGE })}\n`)
  await new Promise(resolve => setTimeout(resolve, 700))

  step('Login and spawn', loggedIn && spawned, loggedIn && spawned ? 'joined local server' : 'did not reach play state')
  const jumpOk = received.playerInput.some(p => p.inputs && p.inputs.jump === true)
  const roamOk = received.positionLook.some(p => Math.hypot(p.x - 10, p.z + 20) > 0.01 && Math.hypot(p.x - 10, p.z + 20) <= 4.001)
  const greetOk = received.chatMessages.filter(m => m === TEST_GREETING).length === 1 && received.commands.length === 0
  step('Behaviors (jump/roam/greet)', jumpOk && roamOk && greetOk, `jump=${jumpOk} roam=${roamOk} greet=${greetOk}`)
  const chatOk = controlResults.some(r => r.status === 'sent') && received.chatMessages.includes(TEST_MESSAGE)
  step('Chat control', chatOk, chatOk ? 'JSON control command delivered' : 'no chatResult with sent status')
  step('Chat receive', received.serverChat.some(m => String(m).includes('hello from smoke server')), `${received.serverChat.length} server message(s)`)
  step('No bot errors', errors.length === 0, errors.length ? errors.join('; ') : 'clean run')

  bot.quit('self test complete')
  await new Promise(resolve => {
    const guard = setTimeout(resolve, 2000)
    bot.once('end', () => { clearTimeout(guard); resolve() })
  })
  stopControl()
  controlInput.destroy()
  controlOutput.destroy()
  server.close()

  const duration = Date.now() - started
  const ok = steps.every(s => s.ok)
  const summary = {
    type: 'selfTestResult',
    ok,
    duration_ms: duration,
    steps,
    summary: ok ? `All ${steps.length} local checks passed in ${duration}ms.` : `${steps.filter(s => !s.ok).length} check(s) failed.`
  }
  console.log(`MODSELFTEST ${JSON.stringify(summary)}`)
  process.exit(ok ? 0 : 1)
}

run().catch(error => {
  const summary = {
    type: 'selfTestResult',
    ok: false,
    steps: [{ name: 'Self-test', ok: false, detail: error && error.message ? error.message : String(error) }],
    summary: 'Local self-test could not run.'
  }
  console.log(`MODSELFTEST ${JSON.stringify(summary)}`)
  process.exit(1)
})
