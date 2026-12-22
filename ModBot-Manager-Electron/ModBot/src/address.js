'use strict'

const net = require('net')

const DEFAULT_PORT = 25565

function isOmitted (value) {
  return value === undefined || value === null || value === ''
}

/**
 * Validate a TCP port. Accepts integers and digit-only strings.
 *
 * @param {number|string} value
 * @param {string} label - used in error messages
 * @returns {number}
 */
function parsePort (value, label) {
  if (isOmitted(value)) return DEFAULT_PORT
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new TypeError(`${label} must be a number or numeric string, got ${typeof value}`)
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be an integer between 1 and 65535, got ${value}`)
  }

  const text = String(value).trim()
  if (!/^\d+$/.test(text)) {
    throw new TypeError(`${label} must be numeric (1-65535), got ${JSON.stringify(text)}`)
  }

  const port = Number(text)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`${label} must be between 1 and 65535, got ${text}`)
  }
  return port
}

/**
 * Resolve the public `host` / `port` options into the pair passed to
 * minecraft-protocol.
 *
 * Rules:
 *   - omitted port           -> 25565
 *   - "example.com:25570"    -> { host: 'example.com', port: 25570 }
 *   - "[::1]:25570"          -> { host: '::1', port: 25570 }
 *   - "::1"                  -> bare IPv6 literal, port must come from options
 *   - port in both places    -> allowed only when the values match
 *
 * SRV lookup is deliberately NOT done here: minecraft-protocol already does it
 * when the port is 25565 and the host is not an IP or 'localhost'
 * (src/client/tcp_dns.js:19-33).
 *
 * @param {string} [hostInput]
 * @param {number|string} [portInput]
 * @returns {{host: string, port: number}}
 */
function resolveAddress (hostInput, portInput) {
  const host = isOmitted(hostInput) ? 'localhost' : String(hostInput).trim()
  if (host === '') throw new TypeError('host must not be empty')

  let resolvedHost = host
  let embeddedPort

  if (host.startsWith('[')) {
    const match = /^\[([^\]]+)\](?::(.*))?$/.exec(host)
    if (!match) {
      throw new TypeError('Invalid host: bracketed IPv6 must look like "[::1]" or "[::1]:25565"')
    }
    const literal = match[1]
    if (net.isIP(literal) !== 6) {
      throw new TypeError(`Invalid host: ${JSON.stringify(literal)} is not an IPv6 address`)
    }
    resolvedHost = literal
    embeddedPort = match[2]
  } else if (net.isIP(host) === 6) {
    // Bare IPv6 literal. A colon here is part of the address, not a port.
    resolvedHost = host
  } else if (host.includes(':')) {
    const first = host.indexOf(':')
    const last = host.lastIndexOf(':')
    if (first !== last) {
      throw new TypeError(
        'Invalid host: ambiguous address with multiple colons; use [ipv6]:port for IPv6 literals'
      )
    }
    resolvedHost = host.slice(0, first)
    embeddedPort = host.slice(first + 1)
    if (resolvedHost === '') throw new TypeError('Invalid host: missing hostname before ":"')
  }

  if (embeddedPort !== undefined && embeddedPort.trim() === '') {
    throw new TypeError('Invalid host: port after ":" must not be empty')
  }

  const portLabel = embeddedPort !== undefined ? 'port in host' : 'port'
  const port = parsePort(embeddedPort !== undefined ? embeddedPort : portInput, portLabel)

  if (embeddedPort !== undefined && !isOmitted(portInput)) {
    const explicitPort = parsePort(portInput, 'port')
    if (explicitPort !== port) {
      throw new TypeError(
        `Port specified both in host (${port}) and options.port (${explicitPort}) with different values`
      )
    }
  }

  return { host: resolvedHost, port }
}

module.exports = { resolveAddress, parsePort, DEFAULT_PORT }
