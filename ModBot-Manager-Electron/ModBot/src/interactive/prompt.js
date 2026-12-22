'use strict'

// Small prompt helper for the guided CLI. It deliberately has no third-party
// dependencies. Secrets are read without echoing them, and non-TTY input is
// buffered line-by-line so piped sessions keep working after stdin reaches EOF.

class Cancelled extends Error {
  constructor (message = 'Interactive mode cancelled') {
    super(message)
    this.name = 'Cancelled'
  }
}

function createPrompter (input = process.stdin, output = process.stdout) {
  const isTTY = Boolean(input && input.isTTY)
  let closed = false
  let ended = false
  let buffer = ''
  const lines = []
  let waiting = null
  let active = null
  /** @type {(reason?: any) => void} */
  let cancelRequest = () => {}
  const cancelled = new Promise((resolve, reject) => { cancelRequest = reject })
  cancelled.catch(() => {})

  function deliver () {
    if (!waiting) return
    if (lines.length > 0) {
      const { resolve } = waiting
      waiting = null
      resolve(lines.shift())
    } else if (ended) {
      const { reject } = waiting
      waiting = null
      reject(new Cancelled('Input closed'))
    }
  }

  function onData (chunk) {
    buffer += chunk.toString('utf8')
    let index = buffer.indexOf('\n')
    while (index !== -1) {
      lines.push(buffer.slice(0, index).replace(/\r$/, ''))
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
    }
    deliver()
  }

  function onEnd () {
    ended = true
    deliver()
  }

  if (!isTTY) {
    input.on('data', onData)
    input.on('end', onEnd)
    if (typeof input.resume === 'function') input.resume()
  }

  function takeLine () {
    if (lines.length > 0) return Promise.resolve(lines.shift())
    if (ended) return Promise.reject(new Cancelled('Input closed'))
    return new Promise((resolve, reject) => { waiting = { resolve, reject } })
  }

  function ttyQuestion (query, secret) {
    const wasRaw = input.isRaw
    input.setRawMode(true)
    input.resume()
    output.write(query)

    return new Promise((resolve, reject) => {
      let value = ''
      let done = false

      const cleanup = () => {
        input.off('data', onData)
        if (wasRaw === false && typeof input.setRawMode === 'function') {
          input.setRawMode(false)
        }
        if (active && active.reject === reject) active = null
      }

      const finish = (error, result) => {
        if (done) return
        done = true
        cleanup()
        output.write('\n')
        if (error) reject(error)
        else resolve(result)
      }

      const onData = (chunk) => {
        const text = chunk.toString('utf8')
        for (const ch of text) {
          if (ch === '\r' || ch === '\n') {
            finish(null, value)
            return
          }
          if (ch === '\u0003') {
            finish(new Cancelled(), null)
            return
          }
          if (ch === '\u0004') {
            finish(new Cancelled('End of input'), null)
            return
          }
          if (ch === '\u007f' || ch === '\b') {
            if (value.length > 0) {
              value = value.slice(0, -1)
              if (!secret) output.write('\b \b')
            }
            continue
          }
          if (ch < ' ' || ch === '\u007f') continue
          value += ch
          output.write(secret ? '*' : ch)
        }
      }

      active = { reject, cleanup }
      input.on('data', onData)
    })
  }

  async function ask (query, { secret = false } = {}) {
    if (closed) throw new Cancelled('Prompt stream is closed')

    if (isTTY) return Promise.race([ttyQuestion(query, secret), cancelled])

    // Piped stdin has no local echo, so secrets are never printed.
    output.write(query)
    return Promise.race([takeLine(), cancelled]).finally(() => {
      waiting = null
    })
  }

  async function askYesNo (query, defaultValue = false) {
    const hint = defaultValue ? 'Y/n' : 'y/N'
    const answer = (await ask(`${query} [${hint}]: `)).trim().toLowerCase()
    if (answer === '') return defaultValue
    if (answer === 'y' || answer === 'yes') return true
    if (answer === 'n' || answer === 'no') return false
    throw new Error('Answer yes or no.')
  }

  async function askValidated (query, validate, options = {}) {
    const { defaultValue, secret = false } = options
    for (;;) {
      const answer = await ask(query, { secret })
      const candidate = answer.trim() === '' && defaultValue !== undefined
        ? defaultValue
        : answer
      try {
        return await validate(candidate)
      } catch (error) {
        if (error instanceof Cancelled) throw error
        output.write(`  ! ${error && error.message ? error.message : String(error)}\n`)
      }
    }
  }

  function cancel () {
    if (closed) return
    if (waiting) {
      const { reject } = waiting
      waiting = null
      reject(new Cancelled())
    }
    if (active) active.reject(new Cancelled())
    cancelRequest(new Cancelled())
    close()
  }

  function close () {
    if (closed) return
    closed = true
    if (active) active.cleanup()
    if (!isTTY) {
      input.off('data', onData)
      input.off('end', onEnd)
    }
  }

  return { ask, askYesNo, askValidated, close, cancel, isTTY }
}

module.exports = { createPrompter, Cancelled }
