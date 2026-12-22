'use strict'

const fabric = require('./fabric')
const forge = require('./forge')
const neoforge = require('./neoforge')

const LOADERS = { fabric, forge, neoforge }

function normalizeLoader (value) {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase()
  if (key === 'neoforge' || key === 'neo-forge' || key === 'neo_forge') return 'neoforge'
  return LOADERS[key] ? key : null
}

/**
 * Build the handshake controller for the configured loader.
 *
 * Adding a new loader = add one file in this directory and one entry in
 * LOADERS. The bot core never needs to change.
 */
function createHandshake (client, modsOption) {
  const mods = modsOption || {}
  const loader = normalizeLoader(mods.loader)

  if (!loader) {
    return {
      loader: null,
      verified: false,
      status: 'skipped',
      unresolved: [],
      todos: [],
      channels: [],
      announced: () => false,
      start () {
        console.warn(
          '[modbot:handshake] No mod loader configured (options.mods.loader). ' +
          'Mod handshake skipped; this will not work on a modded server that requires one.'
        )
      },
      dispose () {}
    }
  }

  return LOADERS[loader].create({ client, mods })
}

module.exports = { createHandshake, LOADERS, normalizeLoader }
