'use strict'

const mc = require('minecraft-protocol')
const minecraftData = require('minecraft-data')

const DEFAULT_VERSION = '26.1.2'

/**
 * Resolve a requested Minecraft version against the versions actually shipped
 * by the installed `minecraft-data` / `minecraft-protocol` packages.
 *
 * Verified against minecraft-protocol@1.68.0 / minecraft-data@3.119.0:
 *   - `26.1.2` exists in minecraft-data (protocol 775, dataVersion 4790).
 *   - `26.1.2` is NOT in `minecraft-protocol.supportedVersions`; its newest
 *     advertised PC version is `26.1`.
 *   - Passing `version: '26.1.2'` to `mc.createClient` silently resolves the
 *     internal client version to `26.1`, because `version.minecraftVersion`
 *     for all 26.1.x patches is `26.1`. Protocol data for 26.1 and 26.1.2 is
 *     byte-for-byte identical in the installed minecraft-data.
 *
 * We therefore pass the advertised equivalent version to `createClient` and
 * keep the requested version on the bot for reporting.
 */
function resolveVersion (requested) {
  const target = requested || DEFAULT_VERSION
  const data = minecraftData(target)

  if (!data) {
    throw new Error(
      `[modbot] minecraft-data has no data for Minecraft ${target}. ` +
      'Upgrade minecraft-data or pick a supported version.'
    )
  }

  const protocolVersion = data.version.version
  const clientVersion = mc.supportedVersions.find(v => {
    const d = minecraftData(v)
    return d && d.version.version === protocolVersion
  })

  if (!clientVersion) {
    throw new Error(
      `[modbot] minecraft-protocol@${require('minecraft-protocol/package.json').version} ` +
      `advertises no version matching protocol ${protocolVersion} (requested ${target}). ` +
      'Upgrade minecraft-protocol before writing protocol code for this version.'
    )
  }

  return {
    requested: target,
    clientVersion,
    protocolVersion,
    dataVersion: data.version.dataVersion,
    normalized: clientVersion !== target
  }
}

module.exports = { resolveVersion, DEFAULT_VERSION }
