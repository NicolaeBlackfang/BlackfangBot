'use strict'

/**
 * Shared plumbing for loader-specific handshake modules.
 *
 * Loader files in this directory only describe *what* channels and handlers
 * exist. All of the packet wiring lives here, so adding a loader does not
 * require touching the bot core.
 */

const REGISTER_CHANNEL = 'minecraft:register'

function isPlaceholder (value) {
  return value === undefined || value === null || value === '' ||
    (typeof value === 'string' && /^TODO/i.test(value.trim()))
}

function toBuffer (result) {
  if (result === null || result === undefined) return undefined
  if (Buffer.isBuffer(result)) return result
  if (result && Buffer.isBuffer(result.data)) return result.data
  return undefined
}

/**
 * @param {object} cfg
 * @param {object} cfg.client - minecraft-protocol client
 * @param {string} cfg.loader - loader name
 * @param {object} [cfg.mods] - the `mods` option passed to createBot
 * @param {string[]} [cfg.loaderChannels] - channels owned by the loader itself
 * @param {Record<string, function>} [cfg.loginPluginHandlers]
 * @param {Record<string, function>} [cfg.customPayloadHandlers]
 * @param {Record<string, function>|function} [cfg.configurationHandlers] - configuration-phase reply builders; may be a function of the discovered channel list
 * @param {string[]} [cfg.todos] - human-readable TODOs for this loader
 */
function createLoaderHandshake (cfg) {
  const client = cfg.client
  const mods = cfg.mods || {}
  const loader = cfg.loader
  const todos = cfg.todos || []

  const declaredMods = Array.isArray(mods.mods) ? mods.mods : []
  const unresolved = []
  const channels = []

  for (const mod of declaredMods) {
    const label = mod && (mod.name || mod.id) ? (mod.name || mod.id) : 'unnamed mod'
    if (!mod || isPlaceholder(mod.id)) unresolved.push(`${label}: mod id`)
    if (!mod || isPlaceholder(mod.version)) unresolved.push(`${label}: version`)
    if (mod && Array.isArray(mod.channels)) {
      for (const channel of mod.channels) {
        if (isPlaceholder(channel)) {
          unresolved.push(`${label}: network channel`)
        } else if (!channels.includes(channel)) {
          channels.push(channel)
        }
      }
    } else {
      unresolved.push(`${label}: network channels`)
    }
  }

  for (const channel of cfg.loaderChannels || []) {
    if (isPlaceholder(channel)) unresolved.push(`${loader}: loader channel`)
    else if (!channels.includes(channel)) channels.push(channel)
  }

  const loginPluginHandlers = cfg.loginPluginHandlers || {}
  const customPayloadHandlers = cfg.customPayloadHandlers || {}
  const configurationHandlers = typeof cfg.configurationHandlers === 'function'
    ? cfg.configurationHandlers(channels)
    : (cfg.configurationHandlers || {})

  // minecraft-protocol installs a catch-all login_plugin_request listener that
  // replies "not understood". Take it over so we can answer loader-specific
  // channels, and delegate everything else back to the original listeners.
  const originalLoginPluginListeners = client.listeners('login_plugin_request')
  client.removeAllListeners('login_plugin_request')

  let registerSent = false
  let started = false
  let disposed = false

  function writeRegister () {
    if (registerSent || channels.length === 0) return
    registerSent = true
    const data = Buffer.from(channels.map(c => `${c}\0`).join(''), 'utf8')
    client.write('custom_payload', { channel: REGISTER_CHANNEL, data })
  }

  function onState (state) {
    if (state === 'configuration' || state === 'play') writeRegister()
  }

  function onLoginPluginRequest (packet) {
    const handler = loginPluginHandlers[packet.channel]
    if (!handler || typeof handler !== 'function') {
      for (const listener of originalLoginPluginListeners) listener.call(client, packet)
      return
    }
    const data = toBuffer(handler(packet, mods))
    client.write('login_plugin_response', { messageId: packet.messageId, data })
  }

  function onCustomPayload (packet) {
    // An explicit caller handler always wins, so users can override defaults.
    const handler = customPayloadHandlers[packet.channel]
    if (handler && typeof handler === 'function') {
      const data = toBuffer(handler(packet, mods))
      if (data) client.write('custom_payload', { channel: packet.channel, data })
      return
    }

    const configHandler = configurationHandlers[packet.channel]
    if (!configHandler || typeof configHandler !== 'function') return
    const result = configHandler(packet, { channels, mods })
    if (!result) return
    const replies = Array.isArray(result) ? result : [result]
    for (const reply of replies) {
      const channel = reply && reply.channel
      const data = toBuffer(reply && reply.data !== undefined ? reply.data : reply)
      if (channel && data) client.write('custom_payload', { channel, data })
    }
  }

  client.on('login_plugin_request', onLoginPluginRequest)
  client.on('custom_payload', onCustomPayload)
  client.on('state', onState)

  return {
    loader,
    // `status` only reflects the data the caller supplied. Channel names and
    // payload formats are NOT independently verified by this library.
    verified: false,
    status: unresolved.length > 0 ? 'incomplete' : 'ready',
    unresolved,
    todos,
    channels,
    announced: () => registerSent,

    start () {
      if (started || disposed) return
      started = true
      if (unresolved.length > 0) {
        console.warn(
          `[modbot:handshake:${loader}] handshake is incomplete; missing: ${unresolved.join(', ')}. ` +
          'See src/handshake/' + loader + '.js and README.md.'
        )
      }
      if (client.state === 'configuration' || client.state === 'play') writeRegister()
    },

    dispose () {
      if (disposed) return
      disposed = true
      client.removeListener('login_plugin_request', onLoginPluginRequest)
      client.removeListener('custom_payload', onCustomPayload)
      client.removeListener('state', onState)
      for (const listener of originalLoginPluginListeners) {
        client.on('login_plugin_request', listener)
      }
    }
  }
}

module.exports = { createLoaderHandshake, isPlaceholder }
