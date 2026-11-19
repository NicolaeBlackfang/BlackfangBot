'use strict'

const assert = require('assert')
const {
  createHandlers,
  varInt,
  readVarInt,
  utf,
  readUtf,
  readVarIntArray,
  identifierSet
} = require('../src/handshake/fabricConfiguration')

function readRegister (buffer) {
  const version = readVarInt(buffer, 0)
  const protocol = readUtf(buffer, version.offset)
  let offset = protocol.offset
  const count = readVarInt(buffer, offset)
  offset = count.offset
  const channels = []
  for (let i = 0; i < count.value; i++) {
    const channel = readUtf(buffer, offset)
    channels.push(channel.value)
    offset = channel.offset
  }
  return { version: version.value, protocol: protocol.value, channels, offset, length: buffer.length }
}

function runHandshakeConfigTests () {
  assert.deepStrictEqual(readVarInt(varInt(300)).value, 300)
  assert.strictEqual(readUtf(utf('fabric:test'), 0).value, 'fabric:test')
  assert.deepStrictEqual(readVarIntArray(Buffer.from([2, 1, 3])).values, [1, 3])
  assert.strictEqual(identifierSet(['a', 'b'])[0], 2)

  const channels = ['fabric:registry/sync', 'c:version', 'pointblank:hitscanfirerequestpacket']
  const handlers = createHandlers({ channels })

  const sync = handlers['fabric:registry/sync']({ data: Buffer.alloc(0) })
  assert.strictEqual(sync.channel, 'fabric:registry/sync/complete')
  assert.strictEqual(sync.data.length, 0)

  const attachments = handlers['fabric:accepted_attachments_v1']({ data: Buffer.alloc(0) })
  assert.strictEqual(attachments.channel, 'fabric:accepted_attachments_v1')
  assert.deepStrictEqual([...attachments.data], [0])

  const version = handlers['c:version']({ data: Buffer.from([1, 1]) })
  assert.strictEqual(version.channel, 'c:version')
  assert.deepStrictEqual([...version.data], [1, 1])
  assert.strictEqual(handlers['c:version']({ data: Buffer.from([1, 2]) }), null)

  const registerPayload = Buffer.concat([varInt(1), utf('play'), identifierSet(['server:channel'])])
  const register = handlers['c:register']({ data: registerPayload })
  assert.strictEqual(register.channel, 'c:register')
  const parsed = readRegister(register.data)
  assert.strictEqual(parsed.version, 1)
  assert.strictEqual(parsed.protocol, 'play')
  assert.deepStrictEqual(parsed.channels, channels)
  assert.strictEqual(parsed.offset, parsed.length)

  const ingredient = handlers['fabric:custom_ingredient_sync']({ data: Buffer.from([1]) })
  assert.strictEqual(ingredient.channel, 'fabric:custom_ingredient_sync')
  assert.deepStrictEqual([...ingredient.data], [1, 0])
  assert.strictEqual(handlers['fabric:custom_ingredient_sync']({ data: Buffer.from([0]) }), null)

  console.log('handshake configuration replies passed')
}

module.exports = { runHandshakeConfigTests }

if (require.main === module) runHandshakeConfigTests()
