'use strict'

const DEFAULT_REGISTER_PATTERN = /\/register/i
const DEFAULT_LOGIN_PATTERN = /\/login/i

// A prompt is a line that asks the player to act, not merely an announcement
// that mentions the command. Override registerPattern / loginPattern if your
// server's prompt does not contain one of these cues.
const PROMPT_CUE = /\b(please|use|type|enter|need|must|to register|to log in|to login|not registered|not logged in|authenticate|before you can)\b/i

/**
 * Extract the auth mode that minecraft-protocol expects. The `auth` option may
 * still be the original string (or a custom function); an object form adds the
 * register/login handlers described below.
 */
function resolveAuthMode (auth) {
  if (typeof auth === 'function') return auth
  if (auth && typeof auth === 'object' && !Array.isArray(auth)) {
    return auth.mode || auth.auth || 'offline'
  }
  return auth || 'offline'
}

function firstPattern (...values) {
  for (const value of values) {
    if (value instanceof RegExp) return value
    if (typeof value === 'string' && value.length > 0) {
      try {
        return new RegExp(value, 'i')
      } catch {
        throw new TypeError(`Invalid auth prompt pattern: ${value}`)
      }
    }
  }
  return null
}

function stripFormatting (text) {
  return String(text || '').replace(/§./g, '')
}

/** Parse BOT_AUTH_ENABLED-style values; anything unset means enabled. */
function authEnabledFromEnv (env = process.env) {
  const value = env && env.BOT_AUTH_ENABLED
  if (value === undefined || value === null || value === '') return true
  return !['0', 'false', 'no', 'off', 'disabled'].includes(String(value).trim().toLowerCase())
}

function looksLikePrompt (text, pattern) {
  const clean = stripFormatting(text)
  if (!pattern || !pattern.test(clean)) return false
  const trimmed = clean.trim()
  if (/^\/?(register|login)\b/i.test(trimmed)) return true
  return PROMPT_CUE.test(clean)
}

/**
 * Add chat-driven /register and /login handling to a bot.
 *
 * Each command is sent at most once per session. A line is treated as a prompt
 * only when it matches the configured pattern AND looks like a prompt
 * (contains an action cue, or consists of the command itself). Plain
 * announcements that merely mention `/register` or `/login` are ignored.
 */
function createAuthController (bot, options) {
  const rawAuth = options.auth
  const config = (rawAuth && typeof rawAuth === 'object' && !Array.isArray(rawAuth))
    ? rawAuth
    : {}

  // `auth: { mode, password: '...' }` is shorthand for enabling both handlers.
  const sharedPassword = typeof config.password === 'string' && config.password !== ''
    ? config.password
    : null

  const register = config.register && typeof config.register === 'object'
    ? { ...config.register, password: config.register.password || sharedPassword }
    : (sharedPassword ? { password: sharedPassword } : null)
  const login = config.login && typeof config.login === 'object'
    ? { ...config.login, password: config.login.password || sharedPassword }
    : (sharedPassword ? { password: sharedPassword } : null)

  const registerPattern = firstPattern(
    options.registerPattern,
    register && register.pattern,
    DEFAULT_REGISTER_PATTERN
  )
  const loginPattern = firstPattern(
    options.loginPattern,
    login && login.pattern,
    DEFAULT_LOGIN_PATTERN
  )

  const state = {
    registerSent: false,
    loginSent: false,
    prompt: null,
    commandSent: null,
    serverReply: null,
    errorReply: null,
    replySeen: false
  }

  // BOT_AUTH_ENABLED=0 (or auth.enabled=false) turns off chat authentication
  // entirely: no /register or /login is sent, even if a password is present.
  const enabled = options.authEnabled !== false && config.enabled !== false
  if (!enabled) {
    state.reason = 'disabled'
    return {
      enabled: false,
      state,
      registerPattern,
      loginPattern,
      dispose () {}
    }
  }

  function onChat (entry) {
    const text = typeof entry.message === 'string' ? entry.message : String(entry.message || '')

    if (state.commandSent && !state.replySeen && text.length > 0) {
      state.replySeen = true
      state.serverReply = text
      if (/already registered|already logged in|wrong password|invalid password|incorrect password|error|failed|failure|too fast|banned/i.test(text)) {
        state.errorReply = text
      }
      bot.emit('authReply', { prompt: state.prompt, message: text, error: !!state.errorReply })
    }

    if (register && register.password && !state.registerSent && looksLikePrompt(text, registerPattern)) {
      state.registerSent = true
      state.prompt = 'register'
      state.commandSent = `/register ${register.password} ${register.password}`
      bot.chat(state.commandSent)
      bot.emit('authCommand', { prompt: 'register', command: state.commandSent })
      return
    }

    if (login && login.password && !state.loginSent && looksLikePrompt(text, loginPattern)) {
      state.loginSent = true
      state.prompt = 'login'
      state.commandSent = `/login ${login.password}`
      bot.chat(state.commandSent)
      bot.emit('authCommand', { prompt: 'login', command: state.commandSent })
    }
  }

  bot.on('chat', onChat)

  return {
    enabled: true,
    state,
    registerPattern,
    loginPattern,
    dispose () {
      bot.removeListener('chat', onChat)
    }
  }
}

module.exports = {
  resolveAuthMode,
  createAuthController,
  authEnabledFromEnv,
  DEFAULT_REGISTER_PATTERN,
  DEFAULT_LOGIN_PATTERN
}
