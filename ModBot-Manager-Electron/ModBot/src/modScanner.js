'use strict'

// Read-only JAR scanner. Nothing here writes to the mods folder.
// It uses a tiny in-process ZIP reader so `npm run scan-mods` needs no extra
// tools. `javap` is optional: when present it resolves channel identifiers
// that are built at runtime; otherwise those are marked NOT FOUND.

const fs = require('fs')
const path = require('path')
const os = require('os')
const zlib = require('zlib')
const { execFileSync } = require('child_process')

const DEFAULT_MODS_DIR = '/home/.minecraft/mods'
const NOT_FOUND = 'NOT FOUND'

function readJarEntries (buffer) {
  let eocd = -1
  const floor = Math.max(0, buffer.length - 65557)
  for (let i = buffer.length - 22; i >= floor; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('Not a ZIP/JAR file (end of central directory not found)')

  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = new Map()

  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP central directory')
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)

    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Invalid ZIP local header')
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)

    let data = null
    if (method === 0) data = compressed
    else if (method === 8) data = zlib.inflateRawSync(compressed)
    entries.set(name, data)

    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function printableStrings (buffer) {
  if (!buffer) return []
  return buffer.toString('latin1').match(/[ -~]{3,}/g) || []
}

function parseToml (text) {
  const result = { modId: NOT_FOUND, name: NOT_FOUND, version: NOT_FOUND, dependencies: {} }
  const section = (name) => {
    const match = new RegExp(`^\\s*\\[([\\w."-]*${name}[\\w."-]*)\\]\\s*$`, 'im').exec(text)
    return match ? match[1] : null
  }
  const value = (sectionName, key) => {
    const sec = section(sectionName)
    if (!sec) return NOT_FOUND
    const match = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, 'im').exec(
      text.slice(text.indexOf(`[${sec}]`))
    )
    return match ? match[1] : NOT_FOUND
  }
  result.modId = value('mods', 'modId') === NOT_FOUND ? value('mods', 'modid') : value('mods', 'modId')
  result.name = value('mods', 'displayName') === NOT_FOUND ? value('mods', 'name') : value('mods', 'displayName')
  result.version = value('mods', 'version')
  const deps = section('dependencies')
  if (deps) {
    for (const line of text.slice(text.indexOf(`[${deps}]`)).split('\n')) {
      const m = /^\s*([\w.-]+)\s*=\s*["']([^"']+)["']/.exec(line)
      if (m && !/^\[/.test(m[1])) result.dependencies[m[1]] = m[2]
    }
  }
  return result
}

function extractMetadata (entries) {
  const metaNames = [
    'META-INF/neoforge.mods.toml',
    'META-INF/mods.toml',
    'fabric.mod.json'
  ]
  for (const name of metaNames) {
    const data = entries.get(name)
    if (!data) continue
    if (name === 'fabric.mod.json') {
      const json = JSON.parse(data.toString('utf8'))
      return {
        file: name,
        loader: 'fabric',
        modId: json.id || NOT_FOUND,
        name: json.name || NOT_FOUND,
        version: json.version || NOT_FOUND,
        dependencies: json.depends || {}
      }
    }
    const parsed = parseToml(data.toString('utf8'))
    return {
      file: name,
      loader: name.includes('neoforge') ? 'neoforge' : 'forge',
      modId: parsed.modId,
      name: parsed.name,
      version: parsed.version,
      dependencies: parsed.dependencies
    }
  }
  return {
    file: NOT_FOUND,
    loader: NOT_FOUND,
    modId: NOT_FOUND,
    name: NOT_FOUND,
    version: NOT_FOUND,
    dependencies: {}
  }
}

// Only classes that reference real Fabric networking APIs are inspected. This
// deliberately excludes config keys, render pipelines, tags, data tickets and
// resource-condition identifiers, which are not network channels.
const NETWORK_CLASS_MARKERS = [
  'CustomPacketPayload',
  'PayloadTypeRegistry',
  'registerGlobalReceiver',
  'ServerPlayNetworking',
  'ClientPlayNetworking',
  'registerPacket' // mod-specific registries, e.g. Point Blank NetworkService
]
const IDENTIFIER_RE = /^([a-z0-9_]+):([a-z0-9_/.-]+)$/
const PATH_RE = /^[a-z0-9_]+(\/[a-z0-9_]+)*$/
const SKIP_NAMESPACES = new Set(['minecraft']) // vanilla-owned, not mod-registered

function javap (jarPath, className) {
  try {
    return execFileSync('javap', ['-classpath', jarPath, '-c', '-p', className], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20000
    })
  } catch {
    return null
  }
}

function ldcString (line) {
  const m = /\/\/ String (.+)$/.exec(line)
  return m ? m[1].trim() : null
}

/**
 * Analyze `javap -c` output for one class. Every result requires an actual
 * CustomPacketPayload.Type construction, so plain Identifiers are ignored.
 */
function channelsFromJavap (out, modId) {
  const lines = out.split('\n').map(line => line.trim())
  const found = []
  const push = (id, pattern) => {
    if (IDENTIFIER_RE.test(id)) found.push({ id, pattern })
  }
  const isPayloadType = out.includes('CustomPacketPayload$Type."<init>"') ||
    out.includes('CustomPacketPayload$Type.<init>')
  const registersPayload = /PayloadTypeRegistry\.register|registerGlobalReceiver/.test(out)

  for (let i = 0; i < lines.length; i++) {
    const s = ldcString(lines[i])
    if (s === null) continue
    const after = lines.slice(i + 1, i + 4).join('\n')

    // Fabric API style: Identifier.parse("c:version")
    if (IDENTIFIER_RE.test(s) && /Identifier\.parse/.test(after) && isPayloadType) {
      push(s, 'Identifier.parse + CustomPacketPayload.Type')
    }

    // Two-argument style: Identifier.fromNamespaceAndPath("ns", "path")
    const s2 = ldcString(lines[i + 1] || '')
    if (s2 !== null) {
      const after2 = lines.slice(i + 2, i + 6).join('\n')
      if (/^[a-z0-9_]+$/.test(s) && /^[a-z0-9_/.-]+$/.test(s2) &&
          /Identifier\.(fromNamespaceAndPath|fromNamespace)|Identifier\."<init>"|Identifier\.<init>/.test(after2) &&
          isPayloadType) {
        push(`${s}:${s2}`, 'Identifier(namespace, path) + CustomPacketPayload.Type')
      }
    }

    // Fabric convention: a PACKET_ID/CHANNEL field used by a registering class.
    const s2b = ldcString(lines[i + 1] || '')
    if (s2b !== null) {
      const after2b = lines.slice(i + 2, i + 6).join('\n')
      if (/^[a-z0-9_]+$/.test(s) && /^[a-z0-9_/.-]+$/.test(s2b) &&
          /Identifier\.(fromNamespaceAndPath|fromNamespace)|Identifier\."<init>"|Identifier\.<init>/.test(after2b) &&
          registersPayload &&
          /putstatic\s+#\d+\s+\/\/\s+Field\s+(PACKET_ID|CHANNEL|CHANNEL_ID|ID)\b/.test(after2b)) {
        push(`${s}:${s2b}`, 'PACKET_ID field + payload registration')
      }
    }

    // GeckoLib style: GeckoLibConstants.id("entity_anim_trigger")
    const helper = /\/\/ Method ([\w/$]+)\.id:\(Ljava\/lang\/String;\)Lnet\/minecraft\/resources\/Identifier;/.exec(after)
    if (helper && isPayloadType && PATH_RE.test(s)) {
      const owner = helper[1].split('/').pop().replace(/Constants$/, '').toLowerCase()
      const ns = modId && modId !== NOT_FOUND ? modId.toLowerCase() : owner
      if (ns) push(`${ns}:${s}`, `${owner}.id helper + CustomPacketPayload.Type`)
    }

    // Runtime-composed id: namespace + message class simple name lowercased.
    // The concrete class names are collected from the registration class below.
    const afterLong = lines.slice(i + 1, i + 11).join('\n')
    if (/^[a-z0-9_]+$/.test(s) && isPayloadType &&
        /getSimpleName/.test(afterLong) && /toLowerCase/.test(afterLong) &&
        /Identifier\.fromNamespaceAndPath/.test(afterLong)) {
      found.push({ id: `${s}:<MessageClass>`, namespace: s, pattern: 'runtime id scheme' })
    }
  }
  return found
}

/** Classes passed to an actual registerPacket/registerGlobalReceiver call. */
function registeredPayloadClasses (out) {
  const found = []
  const lines = out.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /\/\/ class ([\w/$]+)/.exec(lines[i])
    if (!m) continue
    const window = lines.slice(i, i + 10).join('\n')
    // Require an interface/static registration call, not a local method
    // declaration or an invokevirtual of an internal helper.
    if (/invoke(?:interface|static).*(?:NetworkService\.registerPacket|PayloadTypeRegistry\.register|registerGlobalReceiver)/.test(window)) {
      found.push(m[1].split('/').pop())
    }
  }
  return found
}

function extractChannels (jarPath, label, entries, namespaces, tempDir, classPathJar, modId) {
  const channels = []
  const add = (id, evidence) => {
    if (!id || SKIP_NAMESPACES.has(id.split(':')[0])) return
    if (channels.some(c => c.id === id)) return
    channels.push({ id, source: label + '::' + evidence, payloadFormat: NOT_FOUND })
  }

  let classPath = classPathJar || jarPath
  if (!classPathJar) {
    const nestedName = [...entries.keys()].find(n => n === 'META-INF/jars/' + path.basename(label))
    if (nestedName && entries.get(nestedName)) {
      classPath = path.join(tempDir, path.basename(nestedName))
      fs.writeFileSync(classPath, entries.get(nestedName))
    }
  }

  const scanned = []
  for (const [name, data] of entries) {
    if (!name.endsWith('.class') || !data) continue
    const text = data.toString('latin1')
    if (!NETWORK_CLASS_MARKERS.some(marker => text.includes(marker))) continue

    const out = javap(classPath, name.slice(0, -6).replace(/\//g, '.'))
    if (!out) {
      // javap unavailable: only accept full ns:path strings in payload classes.
      for (const raw of printableStrings(data)) {
        if (IDENTIFIER_RE.test(raw) && text.includes('CustomPacketPayload$Type')) {
          add(raw, name + ' (strings; javap unavailable)')
        }
      }
      continue
    }
    scanned.push({ name, out })
    for (const c of channelsFromJavap(out, modId)) {
      if (!c.namespace) add(c.id, name + ' (javap: ' + c.pattern + ')')
    }
  }

  // Runtime-composed ids need the registration class from the same jar.
  for (const scheme of scanned) {
    for (const c of channelsFromJavap(scheme.out, modId)) {
      if (!c.namespace) continue
      for (const reg of scanned) {
        if (!/registerPacket|registerGlobalReceiver|PayloadTypeRegistry/.test(reg.out)) continue
        for (const cls of registeredPayloadClasses(reg.out)) {
          add(`${c.namespace}:${cls.toLowerCase()}`, reg.name + ' (javap: runtime id scheme)')
        }
      }
    }
  }
  return channels
}

/**
 * Scan a mods directory read-only and return a plain report object.
 * @param {string} [dir] - defaults to MODS_DIR or /home/.minecraft/mods
 */
function scanModsDir (dir = process.env.MODS_DIR || DEFAULT_MODS_DIR) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`Mods directory not found: ${dir}. Set MODS_DIR to the real folder.`)
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'modbot-scan-'))
  const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.jar')).sort()
  const jars = []
  const allNamespaces = new Set(['c', 'fabric', 'minecraft'])

  try {
    for (const file of files) {
      const buffer = fs.readFileSync(path.join(dir, file))
      const entries = readJarEntries(buffer)
      const meta = extractMetadata(entries)
      if (meta.modId !== NOT_FOUND) allNamespaces.add(meta.modId)
      jars.push({ file, meta, entries, channels: [] })
    }

    for (const jar of jars) {
      jar.channels = extractChannels(
        path.join(dir, jar.file), jar.file, jar.entries, [...allNamespaces], tempDir,
        undefined, jar.meta.modId
      )
      for (const [name, data] of jar.entries) {
        if (name.startsWith('META-INF/jars/') && name.endsWith('.jar') && data) {
          const nestedEntries = readJarEntries(data)
          const nestedPath = path.join(tempDir, path.basename(name))
          fs.writeFileSync(nestedPath, data)
          jar.channels.push(...extractChannels(
            path.join(dir, jar.file), jar.file + '!' + name, nestedEntries,
            [...allNamespaces], tempDir, nestedPath, jar.meta.modId
          ))
        }
      }
      const seen = new Set()
      jar.channels = jar.channels.filter(c => !seen.has(c.id) && seen.add(c.id))
    }

    const loader = jars.some(j => j.meta.loader === 'fabric') ? 'fabric'
      : jars.some(j => j.meta.loader === 'neoforge') ? 'neoforge' : NOT_FOUND
    const byId = new Map()
    for (const jar of jars) if (jar.meta.modId !== NOT_FOUND) byId.set(jar.meta.modId, jar)

    const required = ['fabric-api', 'geckolib', 'pointblank'].filter(id => byId.has(id))
    const todos = []
    if (required.includes('geckolib')) todos.push('GeckoLib: payload encoders/decoders for its animation channels are NOT FOUND.')
    if (required.includes('pointblank')) todos.push('Point Blank: payload encoders/decoders for its gameplay channels are NOT FOUND (no gameplay features implemented).')
    todos.push('Fabric API: payload formats for the configuration channels are NOT FOUND.')
    todos.push('Verify with the real server whether answering these channels is enough to reach play state.')

    return {
      generatedAt: new Date().toISOString(),
      modsDir: dir,
      loader,
      mods: jars.map(jar => ({
        file: jar.file,
        loader: jar.meta.loader,
        modId: jar.meta.modId,
        name: jar.meta.name,
        version: jar.meta.version,
        dependencies: jar.meta.dependencies,
        nestedJars: [...jar.entries.keys()].filter(n => n.startsWith('META-INF/jars/') && n.endsWith('.jar')),
        channels: jar.channels
      })),
      handshake: {
        requiredModIds: required,
        channels: [...new Set(jars.flatMap(j => j.channels.map(c => c.id)))],
        todos
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

module.exports = { scanModsDir, DEFAULT_MODS_DIR, NOT_FOUND, readJarEntries }
