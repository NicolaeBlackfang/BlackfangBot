'use strict'

// Re-read the mods folder (read-only) and regenerate mods-info/*.
// Run with `npm run scan-mods`. Set MODS_DIR if the folder is not the default.

const fs = require('fs')
const path = require('path')
const { loadEnv } = require('./env')
loadEnv()

const { scanModsDir } = require('../src/modScanner')
const { getModsDir, REPORT_PATH } = require('../src/modsConfig')
const { NOT_FOUND } = require('../src/modScanner')

function md (value) {
  return String(value === undefined || value === null ? NOT_FOUND : value).replace(/\|/g, '\\|')
}

function buildMarkdown (report) {
  const lines = []
  lines.push('# Mods report')
  lines.push('')
  lines.push(`Generated: ${report.generatedAt}`)
  lines.push(`Mods directory: \`${report.modsDir}\``)
  lines.push(`Loader: **${report.loader}**`)
  lines.push('')
  lines.push('**The bot does not load the mod jars.** It reads their metadata and uses the channel names to answer the server\'s handshake.')
  lines.push('No jar was modified, moved, renamed or deleted by this scan.')
  lines.push('')
  lines.push('## Summary')
  lines.push('')
  lines.push('| Jar | Loader | Mod id | Name | Version | Channels found |')
  lines.push('| --- | --- | --- | --- | --- | --- |')
  for (const mod of report.mods) {
    lines.push(`| ${md(mod.file)} | ${md(mod.loader)} | ${md(mod.modId)} | ${md(mod.name)} | ${md(mod.version)} | ${mod.channels.length} |`)
  }
  lines.push('')
  lines.push('## Per-jar details')
  lines.push('')
  for (const mod of report.mods) {
    lines.push(`### ${mod.file}`)
    lines.push('')
    lines.push(`- Loader: ${md(mod.loader)}`)
    lines.push(`- Mod id: ${md(mod.modId)}`)
    lines.push(`- Name: ${md(mod.name)}`)
    lines.push(`- Version: ${md(mod.version)}`)
    const deps = Object.entries(mod.dependencies || {})
    lines.push(`- Dependencies: ${deps.length ? deps.map(([k, v]) => `\`${k} ${v}\``).join(', ') : NOT_FOUND}`)
    lines.push(`- Nested jars: ${mod.nestedJars.length ? mod.nestedJars.map(j => `\`${j}\``).join(', ') : NOT_FOUND}`)
    lines.push('- Channels found:')
    if (mod.channels.length === 0) {
      lines.push(`  - ${NOT_FOUND}`)
    } else {
      for (const channel of mod.channels) {
        lines.push(`  - \`${channel.id}\` — source: \`${channel.source}\` — payload format: **${channel.payloadFormat}**`)
      }
    }
    lines.push('')
  }
  lines.push('## Handshake inputs used by src/handshake/fabric.js')
  lines.push('')
  lines.push(`Required mod ids: ${report.handshake.requiredModIds.map(id => `\`${id}\``).join(', ') || NOT_FOUND}`)
  lines.push('')
  lines.push('Channels announced in the channel-name registration:')
  lines.push('')
  for (const channel of report.handshake.channels) lines.push(`- \`${channel}\``)
  if (report.handshake.channels.length === 0) lines.push(`- ${NOT_FOUND}`)
  lines.push('')
  lines.push('## TODO / NOT FOUND')
  lines.push('')
  lines.push('The handshake is still incomplete if any item below remains:')
  lines.push('')
  for (const todo of report.handshake.todos) lines.push(`- [ ] ${todo}`)
  lines.push('')
  return lines.join('\n')
}

function main () {
  const dir = getModsDir()
  const report = scanModsDir(dir)
  const outDir = path.dirname(REPORT_PATH)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n')
  const reportMd = path.join(outDir, 'mods-report.md')
  fs.writeFileSync(reportMd, buildMarkdown(report))

  console.log('[scan-mods] read', report.mods.length, 'jar(s) from', dir)
  console.log('[scan-mods] loader:', report.loader)
  console.log('[scan-mods] fabric API:', (report.mods.find(m => m.modId === 'fabric-api') || {}).version || NOT_FOUND)
  console.log('[scan-mods] channels found:', report.handshake.channels.length)
  console.log('[scan-mods] wrote', path.relative(process.cwd(), REPORT_PATH))
  console.log('[scan-mods] wrote', path.relative(process.cwd(), reportMd))
}

try {
  main()
} catch (error) {
  console.error('[scan-mods] ERROR:', error.message)
  process.exitCode = 1
}
