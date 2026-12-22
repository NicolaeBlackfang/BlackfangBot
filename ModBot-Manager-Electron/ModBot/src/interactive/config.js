'use strict'

// Guided configuration for `npm run menu`. Every value is still validated by
// the same helpers the env-driven scripts use. Choices are kept in memory; this
// module never writes .env, bots.json, or the mods report.

const fs = require('fs')
const path = require('path')
const { resolveAddress } = require('../address')
const { resolveVersion, DEFAULT_VERSION } = require('../version')
const { authEnabledFromEnv } = require('../auth')
const {
  normalizeBehaviorSettings,
  DEFAULT_JUMP_INTERVAL_S,
  DEFAULT_ROAM_RADIUS
} = require('../behaviors')
const {
  parseBotsFile,
  resolveBotEntries,
  validateBotName
} = require('../fleet')
const {
  buildModOptions,
  getChannels,
  getRequiredModIds,
  optionalModsInfo
} = require('../modsConfig')
const { scanModsDir, DEFAULT_MODS_DIR, NOT_FOUND } = require('../modScanner')

const MODES = {
  1: 'single',
  2: 'fleet',
  3: 'remote'
}

function positiveInteger (value, label) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new TypeError(`${label} must be a positive whole number`)
  }
  return number
}

function nonNegativeNumber (value, label) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) {
    throw new TypeError(`${label} must be zero or a positive number`)
  }
  return number
}

function asRegExp (value, label) {
  const text = String(value || '').trim()
  if (text === '') throw new TypeError(`${label} must not be empty`)
  try {
    return new RegExp(text, 'i')
  } catch {
    throw new TypeError(`${label} is not a valid regular expression`)
  }
}

function choice (value, allowed, label, defaultValue) {
  const text = String(value || '').trim() || String(defaultValue)
  if (!allowed.includes(text)) {
    throw new TypeError(`${label} must be one of: ${allowed.join(', ')}`)
  }
  return text
}

function splitNames (value) {
  return String(value || '')
    .split(',')
    .map(name => name.trim())
    .filter(name => name !== '')
}

function hostHasPort (host) {
  const text = String(host || '').trim()
  return /^\[[^\]]+]:.+$/.test(text) || /^[^:\s]+:\d+$/.test(text)
}

const DEFAULT_HOST = 'perahinzone.playwithbao.com'

async function promptConnection (prompter, env, output) {
  const defaultHost = env.TEST_HOST || env.HOST || DEFAULT_HOST
  const host = await prompter.askValidated(
    `Server host [${defaultHost}]: `,
    value => {
      resolveAddress(value)
      return value
    },
    { defaultValue: defaultHost }
  )

  const embedded = hostHasPort(host)
  const defaultPort = embedded ? '' : (env.PORT || '25565')
  const port = await prompter.askValidated(
    embedded
      ? `Port (host already contains one; press Enter to use it): `
      : `Port (blank uses 25565 and keeps SRV lookup) [${defaultPort}]: `,
    value => resolveAddress(host, value).port,
    { defaultValue: defaultPort }
  )

  const defaultVersion = env.BOT_VERSION || DEFAULT_VERSION
  const version = await prompter.askValidated(
    `Minecraft version [${defaultVersion}]: `,
    value => resolveVersion(value).requested,
    { defaultValue: defaultVersion }
  )
  const resolved = resolveVersion(version)
  if (resolved.normalized) {
    output.write(`  version ${version} uses protocol ${resolved.protocolVersion} as ${resolved.clientVersion}\n`)
  }

  return { host: resolveAddress(host, port).host, port, version }
}

async function promptAuth (prompter, env) {
  const enabled = await prompter.askYesNo(
    'Handle /register and /login chat prompts?',
    authEnabledFromEnv(env)
  )
  const auth = { mode: 'offline', enabled, password: '' }
  if (!enabled) return auth

  auth.mode = await prompter.askValidated(
    `Minecraft auth mode [${env.BOT_AUTH_MODE || 'offline'}]: `,
    value => String(value).trim() || 'offline',
    { defaultValue: env.BOT_AUTH_MODE || 'offline' }
  )

  const stored = env.BOT_PASSWORD || ''
  let password = await prompter.ask(
    stored ? 'Password (press Enter to keep the value already in .env): ' : 'Password: ',
    { secret: true }
  )
  if (!password) password = stored
  while (!password) {
    password = await prompter.ask('Password is required when auth is enabled: ', { secret: true })
  }
  auth.password = password

  const custom = await prompter.askYesNo('Use custom prompt patterns?', false)
  if (custom) {
    auth.registerPattern = await prompter.askValidated(
      'Register pattern (default /register): ',
      value => asRegExp(value, 'register pattern').source
    )
    auth.loginPattern = await prompter.askValidated(
      'Login pattern (default /login): ',
      value => asRegExp(value, 'login pattern').source
    )
  }
  return auth
}

async function promptFleet (prompter, env, deps, output) {
  const fsDep = deps.fs || fs
  const maxBots = await prompter.askValidated(
    `Maximum bots [${env.BOT_LIMIT || 20}]: `,
    value => positiveInteger(value, 'Maximum bots'),
    { defaultValue: env.BOT_LIMIT || 20 }
  )

  const defaultSource = env.BOT_NAMES ? '1' : env.BOT_COUNT ? '2' : deps.hasBotsFile ? '3' : '1'
  const source = await prompter.askValidated(
    `Bot list source — 1) names 2) count 3) bots.json 4) one name [${defaultSource}]: `,
    value => choice(value, ['1', '2', '3', '4'], 'Bot list source', defaultSource),
    { defaultValue: defaultSource }
  )

  let names
  if (source === '1') {
    const defaultNames = env.BOT_NAMES || ''
    names = await prompter.askValidated(
      defaultNames ? `Bot names, comma-separated [${defaultNames}]: ` : 'Bot names, comma-separated: ',
      value => resolveBotEntries({ bots: splitNames(value), maxBots }, {}),
      { defaultValue: defaultNames }
    )
  } else if (source === '2') {
    const defaultCount = env.BOT_COUNT || ''
    const count = await prompter.askValidated(
      defaultCount ? `Bot count [${defaultCount}]: ` : 'Bot count: ',
      value => {
        const number = positiveInteger(value, 'Bot count')
        if (number > maxBots) throw new TypeError(`Bot count cannot exceed the maximum of ${maxBots}`)
        return number
      },
      { defaultValue: defaultCount }
    )
    names = resolveBotEntries({ bots: Array.from({ length: count }, (_, i) => `Bot${i + 1}`), maxBots }, {})
  } else if (source === '3') {
    const defaultFile = deps.botsFile || 'bots.json'
    const file = await prompter.askValidated(
      `bots.json path [${defaultFile}]: `,
      value => String(value).trim() || defaultFile,
      { defaultValue: defaultFile }
    )
    const entries = parseBotsFile(fsDep.readFileSync(file, 'utf8'))
    if (!entries) throw new TypeError('bots.json must contain a "bots" array')
    names = resolveBotEntries({ bots: entries, maxBots }, {})
  } else {
    const defaultName = env.BOT_USERNAME || 'ModBot'
    names = await prompter.askValidated(
      `Single bot name [${defaultName}]: `,
      value => resolveBotEntries({ bots: [validateBotName(value)], maxBots }, {}),
      { defaultValue: defaultName }
    )
  }

  const defaultStagger = env.BOT_STAGGER_MS || 2000
  const staggerMs = await prompter.askValidated(
    `Stagger between connections in ms [${defaultStagger}]: `,
    value => nonNegativeNumber(value, 'Stagger'),
    { defaultValue: defaultStagger }
  )

  output.write(`  selected ${names.length} bot(s): ${names.join(', ')}\n`)
  return { names, maxBots, staggerMs }
}

async function promptUsername (prompter, env, label = 'Bot username') {
  const defaultName = env.BOT_USERNAME || 'ModBot'
  return prompter.askValidated(
    `${label} [${defaultName}]: `,
    value => validateBotName(value),
    { defaultValue: defaultName }
  )
}

async function promptBehaviors (prompter, env, output) {
  const envBehaviors = splitNames(env.BOT_BEHAVIORS)
  const enabled = await prompter.askYesNo('Enable jump/roam/greet behaviors?', envBehaviors.length > 0)
  if (!enabled) return normalizeBehaviorSettings({})

  const jump = await prompter.askYesNo('  Jump?', envBehaviors.includes('jump'))
  const roam = await prompter.askYesNo('  Roam?', envBehaviors.includes('roam'))
  const greet = await prompter.askYesNo('  Greet?', envBehaviors.includes('greet'))

  const jumpIntervalS = jump
    ? await prompter.askValidated(
      `  Jump interval in seconds [${DEFAULT_JUMP_INTERVAL_S}]: `,
      value => {
        const number = Number(value)
        if (!Number.isFinite(number) || number <= 0) throw new TypeError('Jump interval must be positive')
        return number
      },
      { defaultValue: env.BOT_JUMP_INTERVAL_S || DEFAULT_JUMP_INTERVAL_S }
    )
    : undefined

  const roamRadius = roam
    ? await prompter.askValidated(
      `  Roam radius in blocks [${DEFAULT_ROAM_RADIUS}]: `,
      value => {
        const number = Number(value)
        if (!Number.isFinite(number) || number <= 0) throw new TypeError('Roam radius must be positive')
        return number
      },
      { defaultValue: env.BOT_ROAM_RADIUS || DEFAULT_ROAM_RADIUS }
    )
    : undefined

  const greeting = greet
    ? await prompter.askValidated(
      '  Greeting message (plain chat, not a command): ',
      value => {
        const text = String(value).trim()
        if (text === '') throw new TypeError('Greeting is required when greet is enabled')
        if (text.length > 256) throw new TypeError('Greeting must be at most 256 characters')
        if (text.startsWith('/')) throw new TypeError('Greeting must not start with "/"')
        return text
      },
      { defaultValue: env.BOT_GREETING || '' }
    )
    : undefined

  const settings = normalizeBehaviorSettings({
    behaviors: [jump && 'jump', roam && 'roam', greet && 'greet'].filter(Boolean),
    jumpIntervalS,
    roamRadius,
    greeting
  })
  output.write(`  behaviors: ${settings.enabled.join(', ') || 'none'}\n`)
  return settings
}

async function promptMods (prompter, env, deps, output) {
  const hasReport = Boolean(deps.optionalModsInfo())
  const defaultChoice = hasReport ? '1' : '4'
  const source = await prompter.askValidated(
    `Mod handshake — 1) generated report 2) scan folder 3) manual ids 4) none [${defaultChoice}]: `,
    value => choice(value, ['1', '2', '3', '4'], 'Mod handshake source', defaultChoice),
    { defaultValue: defaultChoice }
  )

  if (source === '1') {
    const info = deps.optionalModsInfo()
    if (!info) {
      output.write('  no generated mods report was found; using no handshake data\n')
      return undefined
    }
    const options = buildModOptions(info)
    output.write(`  report: ${info.mods.length} mod(s), loader ${info.loader}, ` +
      `${getChannels(info).length} channel(s), required ${getRequiredModIds(info).join(', ') || NOT_FOUND}\n`)
    return options
  }

  if (source === '2') {
    const defaultDir = env.MODS_DIR || DEFAULT_MODS_DIR
    const dir = await prompter.askValidated(
      `Mods folder to scan read-only [${defaultDir}]: `,
      value => String(value).trim() || defaultDir,
      { defaultValue: defaultDir }
    )
    const report = deps.scanModsDir(dir)
    const options = buildModOptions(report)
    output.write(`  scanned ${report.mods.length} jar(s), loader ${report.loader}, ` +
      `${getChannels(report).length} channel(s) — report files were not changed\n`)
    return options
  }

  if (source === '3') {
    const loader = await prompter.askValidated(
      'Loader (fabric/forge/neoforge, blank for none) [fabric]: ',
      value => String(value).trim().toLowerCase() || 'fabric',
      { defaultValue: 'fabric' }
    )
    const ids = await prompter.askValidated(
      'Required mod ids, comma-separated: ',
      value => {
        const list = splitNames(value)
        if (list.length === 0) throw new TypeError('Enter at least one mod id')
        return list
      }
    )
    return { loader, mods: ids.map(id => ({ id })) }
  }

  return undefined
}

async function collectConfig (prompter, env = process.env, deps = {}) {
  const output = deps.output || process.stdout
  const injectedFs = deps.fs || fs
  const botsFile = deps.botsFile || path.join(__dirname, '..', '..', 'bots.json')
  const hasBotsFile = Boolean(
    injectedFs.existsSync && injectedFs.existsSync(botsFile)
  )
  const configDeps = {
    ...deps,
    output,
    fs: injectedFs,
    botsFile,
    hasBotsFile,
    optionalModsInfo: deps.optionalModsInfo || optionalModsInfo,
    scanModsDir: deps.scanModsDir || scanModsDir
  }

  const modeChoice = await prompter.askValidated(
    'Mode — 1) one bot 2) fleet 3) remote test [1]: ',
    value => choice(value, ['1', '2', '3'], 'Mode', '1'),
    { defaultValue: '1' }
  )
  const mode = MODES[modeChoice]

  const connection = await promptConnection(prompter, env, output)
  const auth = await promptAuth(prompter, env)

  let fleet
  let username
  if (mode === 'fleet') {
    fleet = await promptFleet(prompter, env, configDeps, output)
  } else {
    const defaultRemoteName = env.TEST_USERNAME || 'RemoteSmokeBot'
    username = await prompter.askValidated(
      `Bot username [${mode === 'remote' ? defaultRemoteName : (env.BOT_USERNAME || 'MyBot')}]: `,
      value => validateBotName(value),
      { defaultValue: mode === 'remote' ? defaultRemoteName : (env.BOT_USERNAME || 'MyBot') }
    )
  }

  if (mode === 'remote') {
    const remoteFleet = await prompter.askYesNo(
      'Run the remote test with a fleet?',
      Boolean(env.BOT_NAMES || env.BOT_COUNT)
    )
    if (remoteFleet) fleet = await promptFleet(prompter, env, configDeps, output)
  }

  const behaviors = await promptBehaviors(prompter, env, output)
  const hideErrors = await prompter.askYesNo('Hide protocol error output?', false)
  const mods = await promptMods(prompter, env, configDeps, output)

  let durationMs
  if (mode === 'remote') {
    const defaultDuration = env.REMOTE_DURATION_MS || '10000'
    durationMs = await prompter.askValidated(
      `Remote test duration in ms [${defaultDuration}]: `,
      value => positiveInteger(value, 'Duration'),
      { defaultValue: defaultDuration }
    )
  }

  return {
    mode,
    connection,
    auth,
    fleet,
    username,
    behaviors,
    hideErrors,
    mods,
    durationMs
  }
}

function buildBotOptions (config) {
  const { connection, auth, behaviors, mods } = config
  const options = {
    host: connection.host,
    port: connection.port,
    version: connection.version,
    auth: {
      mode: auth.mode,
      enabled: auth.enabled
    },
    registerPattern: auth.registerPattern,
    loginPattern: auth.loginPattern,
    behaviors,
    hideErrors: config.hideErrors,
    mods
  }
  if (!auth.enabled) delete options.auth.password
  if (auth.enabled && auth.password) {
    options.auth.password = auth.password
    options.auth.register = { password: auth.password }
    options.auth.login = { password: auth.password }
  }
  return options
}

function formatSummary (config) {
  const lines = []
  lines.push(`Mode: ${config.mode}`)
  lines.push(`Server: ${config.connection.host}:${config.connection.port}`)
  lines.push(`Minecraft version: ${config.connection.version}`)
  if (config.mode === 'fleet') {
    lines.push(`Bots: ${config.fleet.names.join(', ')}`)
    lines.push(`Stagger: ${config.fleet.staggerMs} ms`)
  } else {
    lines.push(`Bot: ${config.username}`)
  }
  lines.push(`Chat auth: ${config.auth.enabled ? `enabled (password ${config.auth.password ? 'set' : 'missing'}, mode ${config.auth.mode})` : 'disabled'}`)
  lines.push(`Behaviors: ${config.behaviors.enabled.join(', ') || 'none'}`)
  lines.push(`Hide protocol errors: ${config.hideErrors ? 'yes' : 'no'}`)
  lines.push(`Mod handshake: ${config.mods ? `${(config.mods.mods || []).length} mod(s), loader ${config.mods.loader || NOT_FOUND}` : 'none'}`)
  if (config.mode === 'remote') {
    lines.push(`Remote duration: ${config.durationMs} ms`)
  }
  return lines.join('\n')
}

module.exports = {
  collectConfig,
  buildBotOptions,
  formatSummary,
  positiveInteger,
  nonNegativeNumber,
  asRegExp,
  splitNames,
  MODES,
  DEFAULT_HOST
}
