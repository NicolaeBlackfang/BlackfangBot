'use strict'

// Offline test: builds a tiny fixture JAR and scans it. No real jars needed.

const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { scanModsDir } = require('../src/modScanner')
const { loadModsInfo, buildModOptions } = require('../src/modsConfig')

function crc32 (buffer) {
  let crc = ~0
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0)
  }
  return (~crc) >>> 0
}

/** Write a minimal ZIP/JAR containing one stored (uncompressed) file. */
function writeJar (file, entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, content] of Object.entries(entries)) {
    const data = Buffer.from(content, 'utf8')
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    locals.push(local, nameBuf, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, nameBuf)

    offset += local.length + nameBuf.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(entries).length, 8)
  eocd.writeUInt16LE(Object.keys(entries).length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  fs.writeFileSync(file, Buffer.concat([...locals, centralBuf, eocd]))
}

async function runModsTests () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modbot-mods-'))
  try {
    writeJar(path.join(dir, 'fixture-mod-1.2.3.jar'), {
      'fabric.mod.json': JSON.stringify({
        id: 'fixture_mod',
        name: 'Fixture Mod',
        version: '1.2.3',
        depends: { minecraft: '>=26.1' }
      })
    })

    const report = scanModsDir(dir)
    assert.strictEqual(report.loader, 'fabric')
    assert.strictEqual(report.mods.length, 1)
    assert.strictEqual(report.mods[0].modId, 'fixture_mod')
    assert.strictEqual(report.mods[0].version, '1.2.3')
    assert.deepStrictEqual(report.mods[0].dependencies, { minecraft: '>=26.1' })

    const reportFile = path.join(dir, 'mods.json')
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2))
    const loaded = loadModsInfo(reportFile)
    assert.strictEqual(loaded.mods[0].modId, 'fixture_mod')
    assert.deepStrictEqual(buildModOptions(loaded), {
      loader: 'fabric',
      mods: [{ id: 'fixture_mod', name: 'Fixture Mod', version: '1.2.3', channels: [] }]
    })

    console.log('mods (fixture jar scan) passed')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

module.exports = { runModsTests }
