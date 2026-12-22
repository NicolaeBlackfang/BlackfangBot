'use strict'

const assert = require('assert')
const { PassThrough } = require('stream')
const mc = require('minecraft-protocol')
const { createBot } = require('../')
const {
  handleChatCommand,
  startControl,
  validateChatMessage,
  MAX_MESSAGE_LENGTH
} = require('../src/control')

const FAKE_PASSWORD = 'localfakepw' // local tests only, never a real password

function fakeOutput () {
  const lines = []
  return {
    lines,
    write (line) {
      lines.push(line)
      return true
    },
    results () {
      return lines.map(line => JSON.parse(line))
    }
  }
}

function unitTests () {
  assert.strictEqual(validateChatMessage(''), 'Chat message must not be empty.')
  assert.strictEqual(validateChatMessage(null), 'Chat message must be a string.')
  assert.strictEqual(
    validateChatMessage('x'.repeat(MAX_MESSAGE_LENGTH + 1)),
    `Chat message must be at most ${MAX_MESSAGE_LENGTH} characters.`
  )
  assert.strictEqual(validateChatMessage('hello'), null)

  const sent = []
  const played = {
    options: { username: 'Playing' },
    isInPlay: () => true,
    chat: (message) => sent.push(['Playing', message])
  }
  const waiting = {
    options: { username: 'Waiting' },
    isInPlay: () => false,
    chat: (message) => sent.push(['Waiting', message])
  }
  const output = fakeOutput()
  const results = handleChatCommand(
    { getBots: () => [played, waiting], output },
    { type: 'chat', message: 'exact text' }
  )

  assert.deepStrictEqual(sent, [['Playing', 'exact text']])
  assert.deepStrictEqual(results, [
    { bot: 'Playing', status: 'sent' },
    { bot: 'Waiting', status: 'not_in_play' }
  ])
  assert.deepStrictEqual(output.results(), [
    { type: 'chatResult', bot: 'Playing', status: 'sent' },
    { type: 'chatResult', bot: 'Waiting', status: 'not_in_play' }
  ])

  const rejected = handleChatCommand(
    { getBots: () => [played], output: fakeOutput() },
    { type: 'chat', message: '' }
  )
  assert.strictEqual(rejected[0].status, 'error')
  assert.strictEqual(sent.length, 1, 'empty messages must not be sent')
  console.log('control unit tests passed')
}

function waitFor (promiseFactory, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs)
    promiseFactory().then(value => {
      clearTimeout(timer)
      resolve(value)
    }, err => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

async function integrationTest () {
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
  const received = []
  server.on('connection', client => {
    // Protocol 775 uses `chat_message` for ordinary chat.
    client.on('chat_message', packet => received.push(packet.message))
    client.on('chat', packet => received.push(packet.message))
  })

  const bot = createBot({
    host: '127.0.0.1',
    port,
    username: 'ControlBot',
    version: '26.1.2',
    auth: { mode: 'offline', password: FAKE_PASSWORD }
  })
  bot.on('error', err => { throw err })

  await waitFor(() => new Promise(resolve => bot.once('login', resolve)), 8000, 'control login')
  assert.strictEqual(bot.isInPlay(), true)

  const input = new PassThrough()
  const output = new PassThrough()
  const outputLines = []
  output.setEncoding('utf8')
  output.on('data', chunk => outputLines.push(chunk))
  const stop = startControl({ getBots: () => [bot], names: ['ControlBot'], input, output })

  const command = JSON.stringify({ type: 'chat', message: 'exact live text' })
  input.write(`${command}\n`)
  await waitFor(() => new Promise(resolve => {
    const check = () => {
      if (outputLines.join('').includes('"status":"sent"')) resolve()
      else setTimeout(check, 10)
    }
    check()
  }), 4000, 'control result')

  await waitFor(() => new Promise(resolve => {
    const check = () => {
      if (received.some(value => String(value) === 'exact live text')) resolve()
      else setTimeout(check, 10)
    }
    check()
  }), 4000, 'server chat packet')
  assert.ok(received.some(value => String(value) === 'exact live text'),
    `control message was not exact: ${JSON.stringify(received)}`)

  input.write(`${JSON.stringify({ type: 'chat', message: '' })}\n`)
  await waitFor(() => new Promise(resolve => {
    const check = () => {
      const text = outputLines.join('')
      if (text.includes('"status":"error"')) resolve()
      else setTimeout(check, 10)
    }
    check()
  }), 4000, 'reject empty')

  assert.strictEqual(received.filter(value => String(value) === 'exact live text').length, 1,
    'each command must send the message exactly once')
  assert.strictEqual(received.filter(value => String(value) === '').length, 0,
    'empty messages must never be sent')

  stop()
  bot.quit('control test complete')
  await new Promise(resolve => bot.once('end', resolve))
  server.close()
  console.log('control integration passed', { exactMessage: 'exact live text' })
}

async function runControlTests () {
  unitTests()
  await integrationTest()
}

module.exports = { runControlTests }
