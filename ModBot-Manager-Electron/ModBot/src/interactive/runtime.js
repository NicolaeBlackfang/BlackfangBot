'use strict'

// Human-facing controls for a running interactive session. The Manager's
// JSON-lines protocol lives in src/control.js and is intentionally NOT started
// here: interactive stdin/stdout belong to the person at the terminal.

const { handleChatCommand, validateChatMessage } = require('../control')
const { Cancelled } = require('./prompt')
const { MASK } = require('../logUtil')

const SILENT_OUTPUT = { write () {} }

function masker (secret) {
  const value = typeof secret === 'string' ? secret : ''
  return function safe (input) {
    const text = typeof input === 'string' ? input : String(input)
    return value ? text.split(value).join(MASK) : text
  }
}

function positionText (position) {
  if (!position) return 'unknown'
  return `${Number(position.x).toFixed(1)}, ${Number(position.y).toFixed(1)}, ${Number(position.z).toFixed(1)}`
}

function botName (bot) {
  return bot && bot.options && bot.options.username ? bot.options.username : 'unknown'
}

function findBot (bots, name) {
  return bots.find(bot => botName(bot) === name)
}

function createRuntimeMenu (options = {}) {
  const prompter = options.prompter
  const output = options.output || process.stdout
  const bots = options.bots || []
  const names = options.names && options.names.length
    ? options.names
    : bots.map(botName).filter(name => name !== 'unknown')
  const controller = options.controller
  const safe = masker(options.secret)

  let stopped = false
  let quitCalled = false

  function allNames () {
    const seen = new Set([...names, ...bots.map(botName)])
    seen.delete('unknown')
    return [...seen]
  }

  function quitAll (reason) {
    if (quitCalled) return
    quitCalled = true
    stopped = true
    try {
      if (controller && typeof controller.quitAll === 'function') {
        controller.quitAll(reason)
      }
    } catch (error) {
      output.write(`  ! error while quitting: ${safe(error && error.message ? error.message : error)}\n`)
    }
  }

  function stop () {
    if (stopped) return
    stopped = true
    if (prompter && typeof prompter.cancel === 'function') prompter.cancel()
  }

  function statusText () {
    const lines = ['--- Bot status ---']
    const all = allNames()
    if (all.length === 0) {
      lines.push('  no bots configured')
      return lines.join('\n')
    }

    for (const name of all) {
      const bot = findBot(bots, name)
      if (!bot) {
        lines.push(`  ${safe(name)}: not started yet`)
        continue
      }
      const client = bot._client || {}
      const state = client.state || 'not started'
      const authState = (bot.auth && bot.auth.state) || {}
      lines.push(
        `  ${safe(name)}: state=${safe(state)} inPlay=${bot.isInPlay ? bot.isInPlay() ? 'yes' : 'no' : 'unknown'} ` +
        `position=${positionText(bot.position)}`
      )
      if (authState.prompt) lines.push(`    auth prompt: ${safe(authState.prompt)}`)
      if (authState.commandSent) lines.push(`    auth command sent: ${safe(authState.commandSent)}`)
      if (authState.serverReply) lines.push(`    auth server reply: ${safe(authState.serverReply)}`)
    }
    return lines.join('\n')
  }

  async function chooseTarget () {
    const choice = await prompter.askValidated(
      'Send to — 1) all bots 2) one bot 3) back [1]: ',
      value => value === '' ? '1' : value,
      { defaultValue: '1' }
    )
    if (choice === '3') return null
    const all = allNames()
    if (choice === '1') return all
    if (all.length === 0) {
      output.write('  ! no bots are configured\n')
      return null
    }
    return prompter.askValidated(
      `Bot name (${all.map(safe).join(', ')}): `,
      value => {
        const name = String(value).trim()
        if (!all.includes(name)) throw new TypeError(`Choose one of: ${all.join(', ')}`)
        return [name]
      }
    )
  }

  async function sendChat () {
    const targets = await chooseTarget()
    if (!targets) return

    const message = await prompter.ask('Message: ')
    // Reuse the Manager's validator, but send output to a sink so no JSON
    // `chatResult` line is printed in an interactive session.
    const results = handleChatCommand(
      { getBots: () => bots, names: targets, output: SILENT_OUTPUT },
      { type: 'chat', message }
    )
    for (const result of results) {
      const error = result.error ? ` (${safe(result.error)})` : ''
      output.write(`  ${safe(result.bot || 'input')}: ${safe(result.status)}${error}\n`)
    }
  }

  async function run () {
    while (!stopped) {
      output.write('\n--- ModBot running ---\n')
      output.write(`connected: ${bots.length} bot(s)\n`)
      output.write('1) send chat   2) status   3) quit\n')
      try {
        const choice = await prompter.askValidated(
          'Choose [1]: ',
          value => value === '' ? '1' : value,
          { defaultValue: '1' }
        )
        if (choice === '1') await sendChat()
        else if (choice === '2') output.write(`${statusText()}\n`)
        else if (choice === '3') quitAll('interactive quit')
        else output.write('  ! choose 1, 2, or 3\n')
      } catch (error) {
        if (error instanceof Cancelled) break
        output.write(`  ! ${safe(error && error.message ? error.message : error)}\n`)
      }
    }
    quitAll('interactive session ended')
    output.write('Disconnected.\n')
  }

  return { run, stop, quitAll, statusText, sendChat, validateChatMessage }
}

module.exports = { createRuntimeMenu, masker }
