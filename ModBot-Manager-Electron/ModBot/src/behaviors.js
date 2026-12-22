'use strict'

// Own-position / own-chat behaviors only. There is deliberately no combat,
// weapon use, pathfinding, or player targeting here.

const KNOWN_BEHAVIORS = new Set(['jump', 'roam', 'greet'])
const DEFAULT_JUMP_INTERVAL_S = 5
const DEFAULT_ROAM_RADIUS = 8
const ROAM_STEP_BLOCKS = 0.5
const ROAM_STEP_MS = 250
const MAX_GREETING_LENGTH = 256
const JUMP_RELEASE_MAX_MS = 100

/**
 * Parse `BOT_BEHAVIORS` and its companion variables from an environment-like
 * object. Empty/unset values mean "disabled"; invalid values fail fast before
 * a connection is opened.
 *
 * @param {Record<string, any>} [env]
 * @returns {BehaviorSettings}
 */
function parseBehaviorSettings (env = process.env) {
  const behaviors = parseBehaviorList(env.BOT_BEHAVIORS)
  const jump = behaviors.has('jump')
  const roam = behaviors.has('roam')
  return finalizeBehaviorSettings({
    jump,
    jumpIntervalS: jump ? env.BOT_JUMP_INTERVAL_S : undefined,
    roam,
    roamRadius: roam ? env.BOT_ROAM_RADIUS : undefined,
    greet: behaviors.has('greet'),
    greeting: env.BOT_GREETING
  })
}

/**
 * @typedef {object} BehaviorSettingsInput
 * @property {string|string[]} [behaviors]
 * @property {boolean} [jump]
 * @property {boolean} [roam]
 * @property {boolean} [greet]
 * @property {boolean} [jumpEnabled]
 * @property {boolean} [roamEnabled]
 * @property {boolean} [greetEnabled]
 * @property {number} [jumpIntervalS]
 * @property {number} [jumpInterval]
 * @property {number} [jumpIntervalMs]
 * @property {number} [roamRadius]
 * @property {string|null} [greeting]
 */

/**
 * @typedef {object} BehaviorSettings
 * @property {boolean} jump
 * @property {number} jumpIntervalMs
 * @property {boolean} roam
 * @property {number} roamRadius
 * @property {boolean} greet
 * @property {string|null} greeting
 * @property {string[]} enabled
 */

/**
 * Normalize an already-parsed or programmatic behavior settings object.
 * @param {BehaviorSettingsInput} [settings]
 * @returns {BehaviorSettings}
 */
function normalizeBehaviorSettings (settings = {}) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new TypeError('behavior settings must be an object')
  }

  let enabled = []
  if (typeof settings.behaviors === 'string') {
    enabled = [...parseBehaviorList(settings.behaviors)]
  } else if (Array.isArray(settings.behaviors)) {
    enabled = [...parseBehaviorList(settings.behaviors.join(','))]
  } else {
    for (const name of KNOWN_BEHAVIORS) {
      if (settings[name] === true || settings[`${name}Enabled`] === true) enabled.push(name)
    }
  }

  const jumpIntervalValue = settings.jumpIntervalS ??
    settings.jumpInterval ?? (settings.jumpIntervalMs === undefined
      ? undefined
      : settings.jumpIntervalMs / 1000)

  return finalizeBehaviorSettings({
    jump: enabled.includes('jump'),
    jumpIntervalS: jumpIntervalValue,
    roam: enabled.includes('roam'),
    roamRadius: settings.roamRadius,
    greet: enabled.includes('greet'),
    greeting: settings.greeting
  })
}

function parseBehaviorList (value) {
  if (value === undefined || value === null) return new Set()
  const text = String(value).trim()
  if (text === '') return new Set()

  const list = new Set()
  for (const raw of text.split(',')) {
    const name = raw.trim().toLowerCase()
    if (name === '') continue
    if (!KNOWN_BEHAVIORS.has(name)) {
      throw new TypeError(
        `Unknown BOT_BEHAVIORS entry ${JSON.stringify(name)}; expected jump, roam, or greet`
      )
    }
    list.add(name)
  }
  return list
}

function parsePositiveNumber (value, label, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) {
    throw new RangeError(`${label} must be a positive number`)
  }
  return number
}

/**
 * @param {{jump?: boolean, jumpIntervalS?: number, roam?: boolean,
 *   roamRadius?: number, greet?: boolean, greeting?: string|null}} input
 * @returns {BehaviorSettings}
 */
function finalizeBehaviorSettings ({
  jump = false,
  jumpIntervalS,
  roam = false,
  roamRadius,
  greet = false,
  greeting
}) {
  const jumpEnabled = Boolean(jump)
  const roamEnabled = Boolean(roam)
  const greetEnabled = Boolean(greet)

  const interval = parsePositiveNumber(
    jumpEnabled ? jumpIntervalS : undefined,
    'BOT_JUMP_INTERVAL_S',
    DEFAULT_JUMP_INTERVAL_S
  )
  const radius = parsePositiveNumber(
    roamEnabled ? roamRadius : undefined,
    'BOT_ROAM_RADIUS',
    DEFAULT_ROAM_RADIUS
  )

  let greetingText = null
  if (greetEnabled) {
    greetingText = typeof greeting === 'string' ? greeting.trim() : ''
    if (greetingText === '') {
      throw new TypeError('BOT_GREETING is required when greet is enabled')
    }
    if (greetingText.length > MAX_GREETING_LENGTH) {
      throw new RangeError(`BOT_GREETING must be at most ${MAX_GREETING_LENGTH} characters`)
    }
    if (greetingText.startsWith('/')) {
      throw new TypeError('BOT_GREETING must not start with "/"; greetings are chat messages, not commands')
    }
  }

  const enabled = []
  if (jumpEnabled) enabled.push('jump')
  if (roamEnabled) enabled.push('roam')
  if (greetEnabled) enabled.push('greet')

  return {
    jump: jumpEnabled,
    jumpIntervalMs: interval * 1000,
    roam: roamEnabled,
    roamRadius: radius,
    greet: greetEnabled,
    greeting: greetingText,
    enabled
  }
}

/** Deterministic PRNG used by the roam-bound tests. */
function createSeededRandom (seed) {
  let state = (Number(seed) >>> 0) || 0x9e37_79b9
  return function next () {
    state = (state + 0x6d2b7_9f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function unitRandom (value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0.5
  // Never allow a custom RNG to put a target outside the disk by rounding.
  return Math.min(0.999999999, Math.max(0, number))
}

/** Clamp a horizontal point to the closed disk of `radius` around `origin`. */
function clampToRadius (point, origin, radius) {
  const limits = finalizeRadius(radius)
  const dx = point.x - origin.x
  const dz = point.z - origin.z
  const distance = Math.hypot(dx, dz)
  if (distance <= limits) {
    return { x: point.x, y: origin.y, z: point.z }
  }
  const scale = limits / distance
  return {
    x: origin.x + dx * scale,
    y: origin.y,
    z: origin.z + dz * scale
  }
}

/** Uniformly pick a horizontal target inside `radius`, keeping the spawn Y. */
function randomRoamTarget (origin, radius, random = Math.random) {
  const limits = finalizeRadius(radius)
  const angle = unitRandom(random()) * 2 * Math.PI
  const distance = Math.sqrt(unitRandom(random())) * limits
  return clampToRadius({
    x: origin.x + Math.cos(angle) * distance,
    y: origin.y,
    z: origin.z + Math.sin(angle) * distance
  }, origin, limits)
}

function finalizeRadius (radius) {
  const number = Number(radius)
  if (!Number.isFinite(number) || number <= 0) {
    throw new RangeError('roam radius must be a positive number')
  }
  return number
}

/**
 * Wire the three verified behaviors to a Bot instance. Packet names and fields
 * were checked against minecraft-data 26.1 / protocol 775:
 *   player_input  { inputs: bitflags[forward..sprint] }
 *   position_look { x, y, z, yaw, pitch, flags: MovementFlags }
 *   chat_command  { command }
 */
class BehaviorController {
  constructor (bot, settings) {
    this.bot = bot
    this.client = bot._client
    this.settings = settings
    this.active = false
    this.spawn = null
    this.target = null
    this.roamStopped = false
    this.greeted = false

    this._jumpTimer = null
    this._roamTimer = null
    this._releaseTimers = new Set()
    this._listeners = []
  }

  start () {
    if (this.active) return
    this.active = true

    this._listen(this.bot, 'login', () => {
      if (this.settings.greet) this._sendGreeting()
    })

    this._listen(this.client, 'position', (packet) => {
      if (!this.spawn) {
        // The first position packet is the spawn/teleport into the world.
        // Requirement: spawn is recorded from that packet, not spawn_position.
        this.spawn = { ...this.bot.position }
        if (this.settings.roam) this._startRoam()
        return
      }
      // A later server position packet is an authoritative correction. Stop
      // roaming instead of fighting it or pathfinding around it.
      if (packet && packet.teleportId !== undefined) this._stopRoam()
    })

    if (this.settings.jump) {
      this._jumpTimer = setInterval(() => this._jumpOnce(), this.settings.jumpIntervalMs)
      this._jumpTimer.unref?.()
    }
  }

  stop () {
    this.active = false
    if (this._jumpTimer) clearInterval(this._jumpTimer)
    if (this._roamTimer) clearInterval(this._roamTimer)
    for (const timer of this._releaseTimers) clearTimeout(timer)
    this._jumpTimer = null
    this._roamTimer = null
    this._releaseTimers.clear()
    for (const [emitter, event, listener] of this._listeners) {
      emitter.removeListener(event, listener)
    }
    this._listeners = []
  }

  _listen (emitter, event, listener) {
    emitter.on(event, listener)
    this._listeners.push([emitter, event, listener])
  }

  _sendGreeting () {
    if (this.greeted || !this.active || this.client.state !== 'play') return
    this.greeted = true
    // A plain greeting is emitted as chat_message. Only slash-prefixed text
    // would become chat_command, so this stays the bot's own chat, never a command.
    this.bot.chat(this.settings.greeting)
    this.bot.emit('behavior', { name: 'greet', message: 'greeting sent once' })
  }

  _jumpOnce () {
    if (!this.active || this.client.state !== 'play') return

    const position = this.bot.position
    const look = {
      x: position.x,
      y: position.y,
      z: position.z,
      yaw: this.bot._yaw,
      pitch: this.bot._pitch
    }

    // Press jump, then release it shortly afterwards. The position_look pair
    // marks the transition off/on the ground using the verified MovementFlags.
    this.client.write('player_input', { inputs: { jump: true } })
    this.client.write('position_look', {
      ...look,
      flags: { onGround: false, hasHorizontalCollision: false }
    })

    const releaseMs = Math.min(JUMP_RELEASE_MAX_MS, Math.max(20, this.settings.jumpIntervalMs / 4))
    const timer = setTimeout(() => {
      this._releaseTimers.delete(timer)
      if (!this.active || this.client.state !== 'play') return
      const current = this.bot.position
      this.client.write('player_input', { inputs: {} })
      this.client.write('position_look', {
        x: current.x,
        y: current.y,
        z: current.z,
        yaw: this.bot._yaw,
        pitch: this.bot._pitch,
        flags: { onGround: true, hasHorizontalCollision: false }
      })
    }, releaseMs)
    this._releaseTimers.add(timer)
    timer.unref?.()
  }

  _startRoam () {
    if (!this.active || this.roamStopped || this._roamTimer) return
    this._chooseTarget()
    this._roamTimer = setInterval(() => this._roamStep(), ROAM_STEP_MS)
    this._roamTimer.unref?.()
    this.bot.emit('behavior', { name: 'roam', message: 'roaming around spawn' })
  }

  _stopRoam () {
    if (this._roamTimer) clearInterval(this._roamTimer)
    this._roamTimer = null
    if (!this.roamStopped) {
      this.roamStopped = true
      this.bot.emit('behavior', {
        name: 'roam',
        message: 'stopped after server position correction'
      })
    }
  }

  _chooseTarget () {
    if (!this.spawn) return
    this.target = randomRoamTarget(this.spawn, this.settings.roamRadius, Math.random)
  }

  _roamStep () {
    if (!this.active || this.roamStopped || !this.spawn || this.client.state !== 'play') return
    if (!this.target) this._chooseTarget()
    if (!this.target) return

    const current = this.bot.position
    const dx = this.target.x - current.x
    const dz = this.target.z - current.z
    const distance = Math.hypot(dx, dz)
    if (distance <= ROAM_STEP_BLOCKS / 2) {
      this._chooseTarget()
      return
    }

    const travel = Math.min(ROAM_STEP_BLOCKS, distance)
    const next = clampToRadius({
      x: current.x + (dx / distance) * travel,
      y: this.spawn.y,
      z: current.z + (dz / distance) * travel
    }, this.spawn, this.settings.roamRadius)

    const yaw = (Math.atan2(dx, dz) * 180) / Math.PI
    this.client.write('position_look', {
      x: next.x,
      y: next.y,
      z: next.z,
      yaw,
      pitch: this.bot._pitch,
      flags: { onGround: true, hasHorizontalCollision: false }
    })

    // Keep our local estimate in step with the packets we sent. An incoming
    // server position packet with a teleportId stops this controller.
    this.bot._position = { ...next }
    this.bot.emit('move', { ...next, yaw, pitch: this.bot._pitch })
  }
}

module.exports = {
  KNOWN_BEHAVIORS,
  DEFAULT_JUMP_INTERVAL_S,
  DEFAULT_ROAM_RADIUS,
  ROAM_STEP_BLOCKS,
  ROAM_STEP_MS,
  BehaviorController,
  clampToRadius,
  createSeededRandom,
  finalizeBehaviorSettings,
  normalizeBehaviorSettings,
  parseBehaviorList,
  parseBehaviorSettings,
  parsePositiveNumber,
  randomRoamTarget
}
