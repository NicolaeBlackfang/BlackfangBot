'use strict'

const { createLoaderHandshake } = require('./common')

// ---------------------------------------------------------------------------
// NEOFORGE HANDSHAKE SKELETON — INCOMPLETE ON PURPOSE
//
// NeoForge's registration/handshake channels are version-specific. Do not
// assume they match Forge. Extract every identifier and payload shape from
// the installed mod jars before enabling this loader.
// ---------------------------------------------------------------------------

const TODOS = [
  'Read META-INF/neoforge.mods.toml inside Geckolib and Point Blank to get their real mod ids and versions.',
  'Extract NeoForge\'s own network channel names from the NeoForge version shipped with the server; do not reuse Forge channel names without verification.',
  'Find Geckolib and Point Blank payload serializers (search for payload registration and stream codecs in the jars/sources).',
  'Determine which phase carries the handshake for this version (login plugin messages vs configuration/play custom payloads).',
  'Implement the exact ACK/response payloads as options.mods.loginPluginHandlers / customPayloadHandlers.',
  'Fill options.mods.mods with the full required mod list if the server validates all mods.'
]

/**
 * @param {object} ctx
 * @param {object} ctx.client - minecraft-protocol client
 * @param {object} ctx.mods - the `mods` option from createBot
 */
function create ({ client, mods }) {
  return createLoaderHandshake({
    client,
    mods,
    loader: 'neoforge',

    // TODO: loader-level handshake channels, sourced from the jars.
    loaderChannels: [],

    loginPluginHandlers: (mods && mods.loginPluginHandlers) || {},
    customPayloadHandlers: (mods && mods.customPayloadHandlers) || {},

    todos: TODOS
  })
}

module.exports = { name: 'neoforge', create, todos: TODOS }
