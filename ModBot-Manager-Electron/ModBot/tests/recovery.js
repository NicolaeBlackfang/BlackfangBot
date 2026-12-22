'use strict'

const assert = require('assert')
const { PassThrough } = require('node:stream')
const mc = require('minecraft-protocol')
const nbt = require('prismarine-nbt')

const { createFleet } = require('../')
const { handleBotActionCommand, startControl } = require('../src/control')

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor (predicate, label, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await wait(40)
  }
  throw new Error(`timed out waiting for ${label}`)
}

async function runRecoveryTests () {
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

  const kickBot = 'KickBot1'
  server.on('playerJoin', client => {
    if (client.username === kickBot) {
      client.write('kick_disconnect', {
        reason: nbt.comp({ text: nbt.string('You are banned from this server') })
      })
      setTimeout(() => client.socket && client.socket.destroy(), 150)
    }
  })

  const fleet = createFleet({
    host: '127.0.0.1',
    port: server.socketServer.address().port,
    version: '26.1.2',
    bots: ['RecBot1', 'RecBot2', kickBot],
    staggerMs: 0,
    auth: { mode: 'offline' },
    autoReconnect: true,
    maxReconnectAttempts: 2,
    reconnectDelayMs: 250
  })

  try {
    await fleet.started
    await waitFor(() => fleet.bots.some(b => b.options.username === 'RecBot1') &&
      fleet.bots.some(b => b.options.username === 'RecBot2') &&
      fleet.quarantinedNames().includes(kickBot), 'bots online and fatal kick quarantined')

    // Pause must disconnect without automatic reconnect.
    assert.strictEqual(fleet.pauseBot('RecBot1'), true)
    assert.strictEqual(fleet.bots.some(b => b.options.username === 'RecBot1'), false)
    await wait(450)
    assert.strictEqual(fleet.bots.some(b => b.options.username === 'RecBot1'), false, 'paused bot stays disconnected')

    // Resume brings the bot back.
    assert.strictEqual(fleet.resumeBot('RecBot1'), true)
    await waitFor(() => fleet.bots.some(b => b.options.username === 'RecBot1'), 'resumed bot')

    // Reconnect replaces an active bot cleanly.
    assert.strictEqual(fleet.reconnectBot('RecBot2'), true)
    await waitFor(() => fleet.bots.some(b => b.options.username === 'RecBot2'), 'reconnected bot')

    const handler = (name, action) => {
      if (action === 'pause') return fleet.pauseBot(name) ? 'paused' : 'not_found'
      if (action === 'disconnect') return fleet.disconnectBot(name) ? 'disconnected' : 'not_found'
      if (action === 'resume') return fleet.resumeBot(name) ? 'resuming' : 'unavailable'
      if (action === 'reconnect') return fleet.reconnectBot(name) ? 'reconnecting' : 'not_found'
      return 'unsupported'
    }
    const controlInput = new PassThrough()
    const controlOutput = new PassThrough()
    const results = []
    controlOutput.on('data', chunk => {
      for (const line of chunk.toString().split(/\r?\n/).filter(Boolean)) {
        results.push(JSON.parse(line))
      }
    })
    const stopControl = startControl({
      handleBotAction: handler,
      input: controlInput,
      output: controlOutput
    })
    controlInput.write(`${JSON.stringify({ type: 'botAction', name: 'RecBot1', action: 'pause' })}\n`)
    await waitFor(() => results.length >= 1, 'botActionResult for pause')
    assert.strictEqual(results[0].type, 'botActionResult')
    assert.strictEqual(results[0].status, 'paused')
    assert.strictEqual(results[0].name, 'RecBot1')

    controlInput.write(`${JSON.stringify({ type: 'botAction', name: 'RecBot1', action: 'resume' })}\n`)
    await waitFor(() => results.length >= 2, 'botActionResult for resume')
    assert.strictEqual(results[1].status, 'resuming')
    await waitFor(() => fleet.bots.some(b => b.options.username === 'RecBot1'), 'bot resumed via control command')

    const invalid = handleBotActionCommand({ handleBotAction: handler }, { type: 'botAction', name: '', action: 'pause' })
    assert.strictEqual(invalid.status, 'invalid_name')
    stopControl()
    controlInput.destroy()
    controlOutput.destroy()
  } finally {
    fleet.quitAll('recovery tests complete')
    await wait(100)
    server.close()
  }

  console.log('fleet recovery tests passed')
}

module.exports = { runRecoveryTests }
