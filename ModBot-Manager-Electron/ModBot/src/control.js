'use strict'

// JSON-lines control channel used by ModBot Manager while a fleet is running.
// The Manager keeps the child's stdin open and writes one command per line.
// ModBot writes one result line per bot. No message text is ever echoed back.

const MAX_MESSAGE_LENGTH = 256

function validateChatMessage (message) {
  if (typeof message !== 'string') {
    return 'Chat message must be a string.'
  }
  if (message.length === 0) {
    return 'Chat message must not be empty.'
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return `Chat message must be at most ${MAX_MESSAGE_LENGTH} characters.`
  }
  return null
}

const BOT_ACTIONS = new Set(['pause', 'resume', 'reconnect', 'disconnect'])

/** @param {{write: (text: string) => void}} output @param {object} result */
function writeResult (output, result) {
  try {
    output.write(`${JSON.stringify({ type: 'chatResult', ...result })}\n`)
  } catch {
    // A closed stdout must not crash the running fleet.
  }
}

/**
 * Per-bot lifecycle command from the Manager's stdin control channel.
 * The handler is provided by the fleet runner so one protocol stays in use.
 */
function handleBotActionCommand (options, command) {
  const name = typeof command.name === 'string' ? command.name : ''
  const action = typeof command.action === 'string' ? command.action : ''
  if (!name) return { name, action, status: 'invalid_name' }
  if (!BOT_ACTIONS.has(action)) return { name, action, status: 'invalid_action' }
  if (typeof options.handleBotAction !== 'function') return { name, action, status: 'unsupported' }
  try {
    return { name, action, status: options.handleBotAction(name, action) || 'ok' }
  } catch (error) {
    return { name, action, status: 'error', error: error && error.message ? error.message : String(error) }
  }
}

/**
 * Send one chat command to every configured bot.
 * @returns {Array<{bot:string,status:string,error?:string}>} one result per configured bot
 */
function handleChatCommand (options, command) {
  const output = options.output || process.stdout
  const message = command && command.message
  const invalid = validateChatMessage(message)
  if (invalid) {
    writeResult(output, { bot: '', status: 'error', error: invalid })
    return [{ bot: '', status: 'error', error: invalid }]
  }

  const bots = typeof options.getBots === 'function'
    ? (options.getBots() || [])
    : (options.getBots || [])
  const names = options.names && options.names.length
    ? options.names
    : bots.map(bot => bot && bot.options && bot.options.username).filter(Boolean)

  const results = []
  for (const name of names) {
    const bot = bots.find(candidate =>
      candidate && candidate.options && candidate.options.username === name
    )
    let result
    if (!bot || typeof bot.isInPlay !== 'function' || !bot.isInPlay()) {
      result = { bot: name, status: 'not_in_play' }
    } else {
      try {
        // Send the exact text once. No prefix, suffix, or retry.
        bot.chat(message)
        result = { bot: name, status: 'sent' }
      } catch (error) {
        result = {
          bot: name,
          status: 'error',
          error: error && error.message ? error.message : String(error)
        }
      }
    }
    writeResult(output, result)
    results.push(result)
  }
  return results
}

function startControl (options = {}) {
  const input = options.input || process.stdin
  const output = options.output || process.stdout
  let buffer = ''

  const handleLine = (line) => {
    const text = line.trim()
    if (!text) return
    let command
    try {
      command = JSON.parse(text)
    } catch {
      // Ignore malformed or non-control lines; never terminate the fleet.
      return
    }
    if (command && command.type === 'botAction') {
      writeResult(output, { type: 'botActionResult', ...handleBotActionCommand(options, command) })
      return
    }
    if (!command || command.type !== 'chat') return
    handleChatCommand({ ...options, output }, command)
  }

  const onData = (chunk) => {
    buffer += chunk.toString()
    let index = buffer.indexOf('\n')
    while (index !== -1) {
      handleLine(buffer.slice(0, index))
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
    }
  }
  const onEnd = () => { buffer = '' }
  const onError = () => { buffer = '' }

  input.on('data', onData)
  input.on('end', onEnd)
  input.on('error', onError)
  if (typeof input.resume === 'function') input.resume()

  return () => {
    input.off('data', onData)
    input.off('end', onEnd)
    input.off('error', onError)
  }
}

module.exports = {
  startControl,
  handleChatCommand,
  handleBotActionCommand,
  validateChatMessage,
  MAX_MESSAGE_LENGTH
}
