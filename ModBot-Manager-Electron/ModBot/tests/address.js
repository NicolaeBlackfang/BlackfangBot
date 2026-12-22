'use strict'

const assert = require('assert')
const { resolveAddress, parsePort } = require('../src/address')

function expectThrow (fn, matcher, label) {
  assert.throws(fn, matcher, label)
}

function runAddressTests () {
  // --- port omitted -> 25565 -------------------------------------------------
  assert.deepStrictEqual(resolveAddress('example.com'), { host: 'example.com', port: 25565 })
  assert.deepStrictEqual(resolveAddress('test-server.example'), {
    host: 'test-server.example', port: 25565
  })
  assert.deepStrictEqual(resolveAddress(undefined, undefined), { host: 'localhost', port: 25565 })
  assert.deepStrictEqual(resolveAddress(null, null), { host: 'localhost', port: 25565 })
  assert.deepStrictEqual(resolveAddress('example.com', ''), { host: 'example.com', port: 25565 })

  // --- explicit port --------------------------------------------------------
  assert.deepStrictEqual(resolveAddress('example.com', 25570), { host: 'example.com', port: 25570 })
  assert.deepStrictEqual(resolveAddress('example.com', '25570'), { host: 'example.com', port: 25570 })

  // --- host:port ------------------------------------------------------------
  assert.deepStrictEqual(resolveAddress('example.com:25570'), { host: 'example.com', port: 25570 })
  assert.deepStrictEqual(resolveAddress('localhost:25565'), { host: 'localhost', port: 25565 })
  assert.deepStrictEqual(resolveAddress('example.com:25570', 25570), {
    host: 'example.com', port: 25570
  })

  // --- IPv6 -----------------------------------------------------------------
  assert.deepStrictEqual(resolveAddress('::1'), { host: '::1', port: 25565 })
  assert.deepStrictEqual(resolveAddress('[::1]'), { host: '::1', port: 25565 })
  assert.deepStrictEqual(resolveAddress('[::1]:25570'), { host: '::1', port: 25570 })
  assert.deepStrictEqual(resolveAddress('2001:db8::1', 25570), { host: '2001:db8::1', port: 25570 })

  // --- invalid ports --------------------------------------------------------
  const invalidPorts = [0, -1, 65536, 25.5, 'abc', '25abc', ' 12 3 ', {}, true, Infinity]
  for (const value of invalidPorts) {
    expectThrow(() => resolveAddress('example.com', value), /port/i, `explicit port ${JSON.stringify(value)}`)
  }
  expectThrow(() => resolveAddress('example.com:abc'), /port in host/i, 'embedded non-numeric port')
  expectThrow(() => resolveAddress('example.com:0'), /port in host/i, 'embedded port 0')
  expectThrow(() => resolveAddress('example.com:65536'), /port in host/i, 'embedded port 65536')
  expectThrow(() => resolveAddress('example.com:'), /must not be empty/i, 'empty embedded port')

  // --- invalid / ambiguous hosts --------------------------------------------
  assert.deepStrictEqual(resolveAddress(''), { host: 'localhost', port: 25565 })
  expectThrow(() => resolveAddress('   '), /host must not be empty/i, 'whitespace-only host')
  expectThrow(() => resolveAddress(':25570'), /missing hostname/i, 'missing hostname')
  expectThrow(() => resolveAddress('2001:db8::1:25570'), /ambiguous/i, 'ambiguous multi-colon host')
  expectThrow(() => resolveAddress('[not-ipv6]'), /not an IPv6/i, 'bad bracketed IPv6')
  expectThrow(() => resolveAddress('[::1'), /bracketed IPv6/i, 'unclosed bracket')
  expectThrow(() => resolveAddress('[::1]:25570', 25571), /different values/i, 'port conflict')

  // --- parsePort directly ---------------------------------------------------
  assert.strictEqual(parsePort('25565', 'port'), 25565)
  assert.strictEqual(parsePort(1, 'port'), 1)
  assert.strictEqual(parsePort(65535, 'port'), 65535)

  console.log('address unit tests passed')
}

module.exports = { runAddressTests }
