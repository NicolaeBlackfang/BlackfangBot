'use strict'

// Reads the generated mods-info/mods.json. It never opens the real jars.
// Set MODS_DIR to change where `npm run scan-mods` looks for jars.

const fs = require('fs')
const path = require('path')
const { DEFAULT_MODS_DIR, NOT_FOUND } = require('./modScanner')

// Set MODS_INFO_OUT_DIR to keep generated scan reports outside the app bundle
// (useful when ModBot is bundled inside an installed read-only application).
const REPORT_PATH = path.join(process.env.MODS_INFO_OUT_DIR || path.join(__dirname, '..', 'mods-info'), 'mods.json')

function getModsDir () {
  return process.env.MODS_DIR || DEFAULT_MODS_DIR
}

function loadModsInfo (filePath = process.env.MODS_INFO_FILE || REPORT_PATH) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function optionalModsInfo () {
  try {
    return loadModsInfo()
  } catch {
    return null
  }
}

function getRequiredModIds (info) {
  return (info && info.handshake && info.handshake.requiredModIds) || []
}

function getChannels (info) {
  return (info && info.handshake && info.handshake.channels) || []
}

/** Turn the scan report into the `mods` option shape used by createBot(). */
function buildModOptions (info) {
  if (!info) return null
  const mods = (info.mods || [])
    .filter(mod => mod.modId && mod.modId !== NOT_FOUND)
    .map(mod => ({
      id: mod.modId,
      name: mod.name,
      version: mod.version,
      channels: (mod.channels || []).map(c => c.id)
    }))
  return { loader: info.loader === NOT_FOUND ? null : info.loader, mods }
}

module.exports = {
  REPORT_PATH,
  DEFAULT_MODS_DIR,
  getModsDir,
  loadModsInfo,
  optionalModsInfo,
  getRequiredModIds,
  getChannels,
  buildModOptions
}
