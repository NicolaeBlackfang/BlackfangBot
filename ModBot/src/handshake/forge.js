'use strict'

const { createLoaderHandshake } = require('./common')

// ---------------------------------------------------------------------------
// FORGE HANDSHAKE SKELETON — INCOMPLETE ON PURPOSE
//
// Forge mod listings and handshake channels have changed several times across
// versions. Nothing here is assumed to be correct. Identify everything from
// the actual jars/modpack before enabling this loader.
// ---------------------------------------------------------------------------

const TODOS = [
  'Read META-INF/mods.toml (or mcmod.info for old jars) inside Geckolib and Point Blank to get their real mod ids and versions.',
  'Determine whether this server/version uses the legacy FML handshake or the modern login/configuration channel approach.',
  'Extract the exact handshake channel names from the Forge networking code bundled with the mods; do not copy them from memory.',
  'Extract the handshake payload codecs (version string lists, mod lists, ACK responses) from the mod/source jars.',
  'Provide the resulting handlers through options.mods.loginPluginHandlers and options.mods.customPayloadHandlers.',
  'Confirm whether the server rejects clients whose mod list is incomplete; if so, fill options.mods.mods with every required mod, not just Geckolib and Point Blank.'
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
    loader: 'forge',

    // TODO: loader-level handshake channels, sourced from the jars.
    loaderChannels: [],

    loginPluginHandlers: (mods && mods.loginPluginHandlers) || {},
    customPayloadHandlers: (mods && mods.customPayloadHandlers) || {},

    todos: TODOS
  })
}

module.exports = { name: 'forge', create, todos: TODOS }
