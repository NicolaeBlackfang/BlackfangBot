'use strict'

/**
 * Convert a Minecraft chat component (or an NBT-decoded component produced by
 * minecraft-protocol's `processNbtMessage`) into plain text.
 *
 * This is intentionally dependency-free and defensive: modded servers send
 * all sorts of slightly malformed components.
 */
/** Peel NBT wrappers such as { type: 'string', value: 'text' } at any depth. */
function unwrapNbt (value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const keys = Object.keys(value)
  if (keys.includes('value') && keys.every(k => k === 'type' || k === 'value' || k === 'name')) {
    return unwrapNbt(value.value)
  }
  return value
}

/** NBT list wrappers may hide the `with` arguments of a translation. */
function componentToArray (value) {
  const unwrapped = unwrapNbt(value)
  if (Array.isArray(unwrapped)) return unwrapped
  if (typeof unwrapped === 'string') return [unwrapped]
  return []
}

function componentToText (input) {
  const component = unwrapNbt(input)
  if (component === null || component === undefined) return ''
  if (typeof component === 'string' || typeof component === 'number') return String(component)
  if (typeof component === 'boolean') return String(component)

  if (Array.isArray(component)) {
    return component.map(componentToText).join('')
  }

  if (typeof component !== 'object') return ''

  // NBT scalar/array wrappers, e.g. { type: 'string', value: 'hi' }.
  if (Object.prototype.hasOwnProperty.call(component, 'value') &&
      Object.keys(component).every(k => k === 'type' || k === 'value' || k === 'name')) {
    return componentToText(component.value)
  }

  if (component.text !== undefined) {
    return componentToText(component.text) +
      (component.extra !== undefined ? componentToText(component.extra) : '')
  }

  if (component.translate !== undefined) {
    const key = componentToText(component.translate)
    const args = componentToArray(component.with).map(componentToText)
    if (args.length > 0) {
      let out = key
      for (const arg of args) out = out.replace(/%[sd]/, arg)
      return out + (component.extra !== undefined ? componentToText(component.extra) : '')
    }
    // Some servers send only a translation key plus a plain English fallback.
    if (component.fallback !== undefined) {
      return componentToText(component.fallback) +
        (component.extra !== undefined ? componentToText(component.extra) : '')
    }
    return key + (component.extra !== undefined ? componentToText(component.extra) : '')
  }

  if (component.fallback !== undefined) return componentToText(component.fallback)
  if (component.extra !== undefined) return componentToText(component.extra)
  if (component.value !== undefined) return componentToText(component.value)
  if (component.score !== undefined && component.score.value !== undefined) {
    return String(component.score.value)
  }

  return ''
}

function componentToJsonText (value) {
  if (typeof value === 'string') {
    try {
      return componentToText(JSON.parse(value))
    } catch {
      return value
    }
  }
  return componentToText(value)
}

module.exports = { componentToText, componentToJsonText }
