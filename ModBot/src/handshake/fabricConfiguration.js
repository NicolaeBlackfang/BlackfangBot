'use strict'

// Configuration-phase replies that let a Fabric client finish the handshake.
//
// These formats were read from the actual Fabric API jars in the local mods
// folder (fabric-networking-api-v1, fabric-data-attachment-api-v1,
// fabric-recipe-api-v1 and fabric-registry-sync-v0). Nothing here invents a
// channel name or a payload format for gameplay channels.

const SUPPORTED_COMMON_VERSION = 1

function varInt (value) {
  const bytes = []
  let remaining = value >>> 0
  do {
    let byte = remaining & 0x7f
    remaining >>>= 7
    if (remaining) byte |= 0x80
    bytes.push(byte)
  } while (remaining)
  return Buffer.from(bytes)
}

function readVarInt (buffer, offset = 0) {
  let value = 0
  let shift = 0
  let byte
  do {
    if (offset >= buffer.length) throw new Error('truncated varint')
    byte = buffer[offset++]
    value += (byte & 0x7f) * Math.pow(2, shift)
    shift += 7
    if (shift > 28) throw new Error('varint too long')
  } while (byte & 0x80)
  return { value, offset }
}

function utf (text) {
  const data = Buffer.from(text, 'utf8')
  return Buffer.concat([varInt(data.length), data])
}

function readUtf (buffer, offset = 0) {
  const length = readVarInt(buffer, offset)
  const start = length.offset
  const end = start + length.value
  if (end > buffer.length) throw new Error('truncated utf string')
  return { value: buffer.toString('utf8', start, end), offset: end }
}

function identifierSet (ids) {
  return Buffer.concat([varInt(ids.length), ...ids.map(utf)])
}

function readVarIntArray (buffer, offset) {
  const count = readVarInt(buffer, offset)
  const values = []
  let cursor = count.offset
  for (let i = 0; i < count.value; i++) {
    const item = readVarInt(buffer, cursor)
    values.push(item.value)
    cursor = item.offset
  }
  return { values, offset: cursor }
}

function safe (fn) {
  try {
    return fn()
  } catch (error) {
    return null
  }
}

/**
 * Build the configuration-payload handlers for the channels we discovered.
 *
 * @param {{ channels: string[] }} options - channel names from the report
 * @returns {Record<string, function>} channel -> reply builder
 */
function createHandlers ({ channels }) {
  const announcedChannels = Array.isArray(channels) ? [...channels] : []

  return {
    'fabric:registry/sync': () => ({
      channel: 'fabric:registry/sync/complete',
      data: Buffer.alloc(0)
    }),

    'fabric:accepted_attachments_v1': () => ({
      channel: 'fabric:accepted_attachments_v1',
      data: varInt(0) // empty set of accepted attachment identifiers
    }),

    'c:version': (packet) => safe(() => {
      const incoming = readVarIntArray(packet.data || Buffer.alloc(0)).values
      if (!incoming.includes(SUPPORTED_COMMON_VERSION)) return null
      return {
        channel: 'c:version',
        data: Buffer.concat([varInt(1), varInt(SUPPORTED_COMMON_VERSION)])
      }
    }),

    'c:register': (packet) => safe(() => {
      const buf = packet.data || Buffer.alloc(0)
      const version = readVarInt(buf, 0)
      const protocol = readUtf(buf, version.offset)
      // The server sends the channels it will use in the requested protocol.
      // Reply with the same protocol and the channels we can receive.
      return {
        channel: 'c:register',
        data: Buffer.concat([
          varInt(SUPPORTED_COMMON_VERSION),
          utf(protocol.value),
          identifierSet(announcedChannels)
        ])
      }
    }),

    'fabric:custom_ingredient_sync': (packet) => safe(() => {
      const incoming = readVarInt(packet.data || Buffer.alloc(0)).value
      if (incoming < 1) return null
      return {
        channel: 'fabric:custom_ingredient_sync',
        data: Buffer.concat([varInt(1), varInt(0)]) // version 1, no serializers
      }
    })
  }
}

module.exports = {
  createHandlers,
  SUPPORTED_COMMON_VERSION,
  varInt,
  readVarInt,
  utf,
  readUtf,
  identifierSet,
  readVarIntArray
}
