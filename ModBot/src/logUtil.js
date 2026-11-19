'use strict'

const MASK = '***'

/**
 * Create a console logger that never emits the configured secret.
 * Every string is masked before it reaches stdout.
 *
 * @param {object} [options]
 * @param {string} [options.secret] - Value to replace with `***`.
 * @param {string} [options.prefix] - e.g. `[Bot1]`.
 * @returns {function(...*): void}
 */
function createLogger ({ secret, prefix } = {}) {
  return function log (...parts) {
    let text = parts.map(part => {
      if (typeof part === 'string') return part
      if (part instanceof Error) return part.message || part.name
      if (part === undefined) return 'undefined'
      if (part === null) return 'null'
      try {
        return JSON.stringify(part)
      } catch {
        return String(part)
      }
    }).join(' ')

    if (secret) text = text.split(secret).join(MASK)
    console.log(prefix ? `${prefix} ${text}` : text)
  }
}

module.exports = { createLogger, MASK }
