'use strict'

const assert = require('assert')
const fs = require('fs')
const { Readable } = require('node:stream')
const { createPrompter, Cancelled } = require('../src/interactive/prompt')
const {
  collectConfig,
  buildBotOptions,
  formatSummary,
  DEFAULT_HOST
} = require('../src/interactive/config')
const { createRuntimeMenu } = require('../src/interactive/runtime')
const { runRemoteTest } = require('../src/remoteTest')

const PASSWORD = 'interactive-fake-password'

function oneLineStream (line) {
  const queue = line === null ? [] : [`${line}\n`]
  return new Readable({
    read () {
      if (queue.length === 0) return
      this.push(queue.shift())
    }
  })
}

function realPrompter (line) {
  const written = []
  const prompter = createPrompter(oneLineStream(line), {
    write (chunk) {
      written.push(String(chunk))
      return true
    }
  })
  return { prompter, written, text: () => written.join('') }
}

// The real prompter is exercised for masking/cancellation above. Config and
// runtime tests use a deterministic scripted prompter with the same interface.
function scriptedPrompter (lines, sink = []) {
  const queue = [...lines]
  const written = sink

  async function ask (query) {
    written.push(query)
    if (queue.length === 0) throw new Error(`No scripted answer for: ${query}`)
    return queue.shift()
  }

  async function askYesNo (query, defaultValue = false) {
    const answer = (await ask(`${query} [${defaultValue ? 'Y/n' : 'y/N'}]: `))
      .trim()
      .toLowerCase()
    if (answer === '') return defaultValue
    if (answer === 'y' || answer === 'yes') return true
    if (answer === 'n' || answer === 'no') return false
    throw new Error('Answer yes or no.')
  }

  async function askValidated (query, validate, options = {}) {
    const { defaultValue } = options
    for (;;) {
      const answer = await ask(query)
      const candidate = answer.trim() === '' && defaultValue !== undefined
        ? defaultValue
        : answer
      try {
        return await validate(candidate)
      } catch (error) {
        written.push(`  ! ${error.message}\n`)
      }
    }
  }

  return {
    prompter: {
      ask,
      askYesNo,
      askValidated,
      close () {},
      cancel () {},
      isTTY: false
    },
    written,
    text: () => written.join('')
  }
}

function quietDeps () {
  return {
    output: { write () {} },
    fs: { existsSync: () => false, readFileSync: () => { throw new Error('unexpected read') } },
    optionalModsInfo: () => null,
    scanModsDir: () => { throw new Error('unexpected scan') }
  }
}

function noWriteGuards () {
  const names = [
    'writeFileSync',
    'appendFileSync',
    'writeSync',
    'mkdirSync',
    'rmSync',
    'unlinkSync',
    'renameSync',
    'copyFileSync'
  ]
  const originals = new Map()
  for (const name of names) {
    originals.set(name, fs[name])
    fs[name] = () => { throw new Error(`forbidden write: fs.${name}`) }
  }
  return () => {
    for (const [name, original] of originals) fs[name] = original
  }
}

async function runInteractiveTests () {
  // Secret input is never echoed, even when the prompt stream is piped.
  {
    const { prompter, text } = realPrompter(PASSWORD)
    const value = await prompter.ask('Password: ', { secret: true })
    assert.strictEqual(value, PASSWORD, 'secret value is still available to the caller')
    assert.ok(!text().includes(PASSWORD), 'secret input is not echoed')
    prompter.close()
  }

  // Cancelling a pending prompt stops the runtime menu cleanly.
  {
    const { prompter } = realPrompter(null)
    const pending = prompter.ask('Waiting: ')
    prompter.cancel()
    await assert.rejects(pending, error => error instanceof Cancelled)
  }

  // A full single-bot config runs with in-memory defaults and writes nothing.
  {
    const restore = noWriteGuards()
    try {
      const lines = ['', '', '', '', 'n', 'MenuBot', 'n', 'n', '4']
      const { prompter } = scriptedPrompter(lines)
      const config = await collectConfig(
        prompter,
        { BOT_AUTH_ENABLED: '0', BOT_USERNAME: 'MenuBot' },
        quietDeps()
      )
      assert.strictEqual(config.mode, 'single')
      assert.strictEqual(config.connection.host, DEFAULT_HOST)
      assert.strictEqual(config.connection.port, 25565)
      assert.strictEqual(config.auth.enabled, false)
      assert.strictEqual(config.username, 'MenuBot')
      assert.deepStrictEqual(config.behaviors.enabled, [])
      assert.strictEqual(config.mods, undefined)

      const options = buildBotOptions(config)
      assert.ok(!Object.prototype.hasOwnProperty.call(options.auth, 'password'))
      const summary = formatSummary(config)
      assert.ok(!summary.includes(PASSWORD))
      assert.ok(summary.includes(`Server: ${DEFAULT_HOST}:25565`))
    } finally {
      restore()
    }
  }

  // Fleet names and limits are validated by the shared fleet helpers.
  {
    const lines = ['2', '', '', '', 'n', '', '1', 'Bot1,Bot2', '', 'n', 'n', '4']
    const { prompter } = scriptedPrompter(lines)
    const config = await collectConfig(prompter, { BOT_AUTH_ENABLED: '0' }, quietDeps())
    assert.strictEqual(config.mode, 'fleet')
    assert.deepStrictEqual(config.fleet.names, ['Bot1', 'Bot2'])
    assert.strictEqual(config.fleet.maxBots, 20)
    assert.strictEqual(config.fleet.staggerMs, 2000)
  }

  // Runtime chat uses the shared validator but emits no Manager JSON lines.
  {
    const lines = ['1', '1', 'hello world', '2', '3']
    const written = []
    const { prompter } = scriptedPrompter(lines, written)
    const sent = []
    const bot = {
      options: { username: 'MenuBot' },
      _client: { state: 'play' },
      position: { x: 1, y: 2, z: 3 },
      auth: { state: { prompt: 'login', commandSent: `/login ${PASSWORD}` } },
      isInPlay: () => true,
      chat: message => sent.push(message),
      quit: () => {}
    }
    let quitReason = null
    const menu = createRuntimeMenu({
      prompter,
      bots: [bot],
      names: ['MenuBot'],
      controller: { quitAll: reason => { quitReason = reason } },
      secret: PASSWORD,
      output: { write: chunk => written.push(String(chunk)) }
    })
    await menu.run()
    assert.deepStrictEqual(sent, ['hello world'])
    assert.ok(!written.join('').includes('chatResult'), 'no JSON control results are printed')
    assert.ok(!written.join('').includes(PASSWORD), 'password is masked in status output')
    assert.ok(written.join('').includes('***'), 'masked value is visible instead')
    assert.ok(quitReason, 'quit action disconnects the session')
  }

  // The remote test is callable without touching process.argv or the env files.
  {
    const logs = []
    const result = runRemoteTest({
      env: {},
      host: null,
      log: (...parts) => logs.push(parts.join(' '))
    })
    await result.finished
    assert.strictEqual(result.skipped, true)
    assert.strictEqual(result.exitCode, 0)
    assert.ok(logs.join('\n').includes('perahinzone.playwithbao.com'))
    assert.ok(!logs.join('\n').includes(PASSWORD))
  }

  console.log('interactive CLI tests passed')
}

module.exports = { runInteractiveTests }
