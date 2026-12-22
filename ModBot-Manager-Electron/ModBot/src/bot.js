'use strict'

const { EventEmitter } = require('events')
const mc = require('minecraft-protocol')
const minecraftData = require('minecraft-data')

const { resolveVersion } = require('./version')
const { resolveAddress } = require('./address')
const { resolveAuthMode, createAuthController } = require('./auth')
const { componentToText, componentToJsonText } = require('./chatUtil')
const { createHandshake } = require('./handshake')
const {
  BehaviorController,
  normalizeBehaviorSettings,
  parseBehaviorSettings
} = require('./behaviors')

const DEFAULTS = {
  host: 'localhost',
  username: 'ModBot',
  version: '26.1.2',
  auth: 'offline',
  mods: null
}

/**
 * @typedef {object} BotOptions
 * @property {string} [host]
 * @property {number|string} [port]
 * @property {string} [username]
 * @property {string} [version]
 * @property {string|object|function} [auth]
 * @property {RegExp|string} [registerPattern]
 * @property {RegExp|string} [loginPattern]
 * @property {object} [mods]
 * @property {import('./behaviors').BehaviorSettingsInput} [behaviors]
 * @property {Record<string, any>} [env]
 * @property {boolean} [hideErrors]
 */

class Bot extends EventEmitter {
  /**
   * @param {object} [options]
   * @param {string} [options.host='localhost'] - Hostname, optionally with an
   *   embedded port (`"example.com:25570"`) or a bracketed IPv6 literal
   *   (`"[::1]:25570"`).
   * @param {number|string} [options.port=25565] - TCP port. Optional; defaults
   *   to 25565. SRV lookup is handled by minecraft-protocol when this is 25565.
   * @param {string} [options.username='ModBot']
   * @param {string} [options.version='26.1.2']
   * @param {string|object|function} [options.auth='offline'] - Auth mode, or an
   *   object `{ mode, register: { password }, login: { password } }` for
   *   chat-based server accounts.
   * @param {RegExp|string} [options.registerPattern] - Override the register
   *   prompt matcher (default `/\/register/i`).
   * @param {RegExp|string} [options.loginPattern] - Override the login prompt
   *   matcher (default `/\/login/i`).
   * @param {object} [options.mods] - Loader and required mod list.
   * @param {object} [options.behaviors] - Parsed jump/roam/greet settings. When
   *   omitted, the BOT_* behavior environment variables are parsed.
   * @param {object} [options.env] - Environment-like object used when
   *   `options.behaviors` is omitted (defaults to `process.env`).
   * @param {boolean} [options.hideErrors] - Suppress minecraft-protocol error logging.
   */
  constructor (options = {}) {
    super()

    this.options = { ...DEFAULTS, ...options }

    if (!this.options.username) throw new TypeError('username is required')

    const address = resolveAddress(this.options.host, this.options.port)
    this.options.host = address.host
    this.options.port = address.port
    this.host = address.host
    this.port = address.port

    const resolved = resolveVersion(this.options.version)
    this.version = resolved.requested
    this.protocolVersion = resolved.protocolVersion
    this.dataVersion = resolved.dataVersion
    this.versionNormalizedTo = resolved.normalized ? resolved.clientVersion : null
    this.mcData = minecraftData(resolved.clientVersion)

    this._position = { x: 0, y: 0, z: 0 }
    this._yaw = 0
    this._pitch = 0
    this._joined = false
    this._spawnEmitted = false
    this.spawnPoint = null
    this.entities = new Map()

    this._client = mc.createClient({
      host: this.options.host,
      port: this.options.port,
      username: this.options.username,
      version: resolved.clientVersion,
      auth: resolveAuthMode(this.options.auth),
      hideErrors: this.options.hideErrors || false
    })

    this._wireClientEvents()

    this.auth = createAuthController(this, this.options)

    this.handshake = createHandshake(this._client, this.options.mods)
    this.handshake.start()

    const behaviorSettings = this.options.behaviors === undefined
      ? parseBehaviorSettings(this.options.env || process.env)
      : normalizeBehaviorSettings(this.options.behaviors)
    this.behaviorSettings = behaviorSettings
    this.behaviors = new BehaviorController(this, behaviorSettings)
    this.behaviors.start()
  }

  /** Read-only copy of the bot's current position. */
  get position () {
    return { x: this._position.x, y: this._position.y, z: this._position.z }
  }

  /** True when the protocol client is in the play state. */
  isInPlay () {
    return Boolean(this._client && this._client.state === 'play')
  }

  /** Send a chat message (or a slash command, which starts with '/'). */
  chat (message) {
    if (typeof message !== 'string') throw new TypeError('chat message must be a string')
    if (message.length === 0) return
    if (typeof this._client.chat !== 'function') {
      throw new Error('Cannot chat before joining the world. Wait for the "login" event.')
    }
    this._client.chat(message)
  }

  /** Disconnect from the server. */
  quit (reason = 'ModBot quitting') {
    if (this.behaviors) this.behaviors.stop()
    this._client.end(reason)
  }

  _applyPositionPacket (packet) {
    const flags = packet.flags || {}
    const x = flags.x ? this._position.x + packet.x : packet.x
    const y = flags.y ? this._position.y + packet.y : packet.y
    const z = flags.z ? this._position.z + packet.z : packet.z
    const yaw = flags.yaw ? this._yaw + packet.yaw : packet.yaw
    const pitch = flags.pitch ? this._pitch + packet.pitch : packet.pitch

    this._position = { x, y, z }
    this._yaw = yaw
    this._pitch = pitch

    if (this._client.state === 'play' && packet.teleportId !== undefined) {
      this._client.write('teleport_confirm', { teleportId: packet.teleportId })
    }
  }

  _emitChat (entry) {
    this.emit('chat', entry)
  }

  _wireClientEvents () {
    /** @type {any} */
    const client = this._client

    // Servers using Polymer (and some proxies) send `ping` packets during the
    // configuration phase and wait for matching `pong` packets before letting
    // the client into the world. minecraft-protocol does not answer these for
    // us, so without this handler a bot stays stuck at `configuration`.
    client.on('ping', (packet) => {
      if (packet && packet.id !== undefined) client.write('pong', { id: packet.id })
    })

    client.on('playerJoin', () => {
      this._joined = true
      this.emit('login', {
        username: client.username,
        uuid: client.uuid
      })
    })

    client.on('spawn_position', (packet) => {
      const loc = packet.globalPos && packet.globalPos.location
      if (loc) this.spawnPoint = { x: loc.x, y: loc.y, z: loc.z }
      if (!this._spawnEmitted && this.spawnPoint) {
        this._spawnEmitted = true
        this.emit('spawn', this.position)
      }
    })

    client.on('position', (packet) => {
      this._applyPositionPacket(packet)
      this.emit('move', { ...this.position, yaw: this._yaw, pitch: this._pitch })
      if (!this._spawnEmitted) {
        this._spawnEmitted = true
        this.emit('spawn', this.position)
      }
    })

    client.on('player_chat', (packet) => {
      const message = packet.plainMessage !== undefined
        ? packet.plainMessage
        : componentToJsonText(packet.unsignedChatContent)
      this._emitChat({
        type: 'player',
        username: componentToJsonText(packet.networkName) || packet.senderUuid || '',
        uuid: packet.senderUuid,
        message,
        raw: packet
      })
    })

    client.on('profileless_chat', (packet) => {
      this._emitChat({
        type: 'player',
        username: componentToJsonText(packet.name) || '',
        message: componentToJsonText(packet.message),
        raw: packet
      })
    })

    client.on('system_chat', (packet) => {
      // The raw packet field is `content`; minecraft-protocol's chat plugin
      // renames it to `formattedMessage` on its own higher-level event.
      this._emitChat({
        type: 'system',
        username: '',
        message: componentToJsonText(packet.formattedMessage !== undefined
          ? packet.formattedMessage
          : packet.content),
        raw: packet
      })
    })

    // Legacy (<1.19) packet name; harmless on modern versions.
    client.on('chat', (packet) => {
      this._emitChat({
        type: packet.position === 0 ? 'player' : 'system',
        username: packet.sender || '',
        message: componentToText(packet.message),
        raw: packet
      })
    })

    client.on('spawn_entity', (packet) => {
      const entity = {
        id: packet.entityId,
        uuid: packet.objectUUID,
        typeId: packet.type,
        type: (this.mcData.entities && this.mcData.entities[packet.type] &&
          this.mcData.entities[packet.type].name) || String(packet.type),
        x: packet.x,
        y: packet.y,
        z: packet.z
      }
      this.entities.set(entity.id, entity)
      this.emit('entitySpawn', { ...entity })
    })

    client.on('entity_destroy', (packet) => {
      for (const id of packet.entityIds || []) {
        const entity = this.entities.get(id)
        this.entities.delete(id)
        this.emit('entityGone', { id, uuid: entity && entity.uuid, entity: entity || null })
      }
    })

    const updateEntityAbsolute = (packet) => {
      const entity = this.entities.get(packet.entityId)
      if (!entity) return
      const flags = packet.flags || {}
      entity.x = flags.x ? entity.x + packet.x : packet.x
      entity.y = flags.y ? entity.y + packet.y : packet.y
      entity.z = flags.z ? entity.z + packet.z : packet.z
    }

    // In protocol 775 these deltas are i16 fixed-point values (1/128 of a
    // block), not the f64 fields used by the absolute packets above.
    const updateEntityRelative = (packet) => {
      const entity = this.entities.get(packet.entityId)
      if (!entity) return
      entity.x += (packet.dX || 0) / 128
      entity.y += (packet.dY || 0) / 128
      entity.z += (packet.dZ || 0) / 128
    }

    client.on('entity_teleport', updateEntityAbsolute)
    client.on('sync_entity_position', updateEntityAbsolute)
    client.on('rel_entity_move', updateEntityRelative)
    client.on('entity_move_look', updateEntityRelative)

    const onKick = (packet) => {
      this.emit('kicked', {
        reason: componentToJsonText(packet && packet.reason) || 'Disconnected by server',
        raw: packet
      })
    }
    client.on('kick_disconnect', onKick)
    client.on('disconnect', onKick)

    client.on('error', (error) => this.emit('error', error))
    client.on('end', (reason) => this.emit('end', reason))
  }
}

module.exports = Bot
