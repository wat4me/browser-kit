#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { launch, loadPlugins } from './index.js'
import { parseCommand } from './lib/parse.js'
import { commands } from './lib/actions.js'
import { named, closeAll } from './lib/client.js'

import { historyCommand } from './lib/history-cli.js'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const usage = `browser-kit [--headed] [--run=NAME] [--key=data-order-id] [URL]
Interactive: open URL | snap [--diff] [--compact] | click REF | fill REF TEXT | pause | resume [NOTE] | close
Pipes: one JSON command per line, e.g. {"cmd":"snap","diff":true}
A session lasts until close or EOF. Use --headed for manual handoff.
Offline timeline: browser-kit --run=NAME --report
Persistent: browser-kit -s=NAME open URL [--plugin=FILE] [--run=NAME] [--shots]
Then: browser-kit -s=NAME snap|click|fill|show|status|pause|resume|capture|close
Targets: eN | text | label:NAME | css:SELECTOR   Scope: --frame=NAME
Actions: dblclick rightclick hover drag upload press type scroll reload
Read: inspect text eval wait wait-for wait-loading screenshot trace
Tabs: tab-list tab-new tab-select tab-close   Sessions: close-all
History: show [--port=PORT] | run list|detail|shots|evidence|finish|export|storage|merge|favorite
Mining: mine [--dir=PATH] [--min-sessions=2] [--md] [--out=FILE]`
const emit = data => console.log(JSON.stringify(data))
const interactive = !!process.stdin.isTTY
function parse(line) {
  if (!interactive || line.startsWith('{')) return JSON.parse(line)
  return parseCommand(line.split(' '))
}

async function main(args, defaults) {
  if (['run','show','mine'].includes(args[0]) && !args.some(a=>a.startsWith('-s='))) {
    const output=await historyCommand(args)
    return typeof output==='string'?console.log(output):emit(output)
  }
  if (args[0] === '--help') return console.log(usage)
  if (args[0] === 'close-all') {
    if (args.slice(1).some(a=>!['--force','-f'].includes(a))) throw Error('INVALID_ARGUMENTS')
    return emit(await closeAll(args.length>1))
  }
  const options = args.slice(0,args.includes('--') ? args.indexOf('--') : args.length)
  const run = options.find(a => a.startsWith('--run='))?.slice(6)
  if (run !== undefined && !/^[a-zA-Z0-9_-]{1,64}$/.test(run)) throw Error('INVALID_RUN')
  const recordKeys = options.filter(a => a.startsWith('--key=')).map(a => a.slice(6))
  const pluginPaths = options.filter(a => a.startsWith('--plugin=')).map(a => a.slice(9))
  const task = options.find(a=>a.startsWith('--task='))?.slice(7)
  const explicitPlugin=pluginPaths.length>0
  pluginPaths.unshift(...defaults)
  const sessionFlag = options.find(a => a.startsWith('-s='))
  if (sessionFlag) {
    const command = parseCommand(args.filter((_,i) => i !== options.indexOf(sessionFlag)))
    const mode=options.findLast(a=>['--shots','--auto-shot','--no-auto-shot'].includes(a))
    const keep=options.findLast(a=>['--keep-open','--no-keep-open'].includes(a))
    if (mode) command.shots=mode!=='--no-auto-shot'
    if (keep) command.keepOpen=keep==='--keep-open'
    const traceFile=options.find(a=>a.startsWith('--trace-file='))?.slice(13)
    const shotDir=options.find(a=>a.startsWith('--shot-dir='))?.slice(11)
    const result = await named(sessionFlag.slice(3),command,{run,task,recordKeys,pluginPaths,explicitPlugin,
      headed:options.includes('--headed'),shots:command.shots,keepOpen:command.keepOpen,traceFile,shotDir})
    emit(result)
    if (!result.ok) process.exitCode = 1
    return
  }
  if (task) throw Error('NAMED_SESSION_REQUIRED')
  const urls = args.filter(a => !a.startsWith('--'))
  if (urls.length > 1 || args.some(a => a.startsWith('--') && !/^--(headed$|report$|key=|plugin=|run=)/.test(a))) throw Error('INVALID_ARGUMENTS')
  const session = randomUUID()
  const dir = run && join('.browser-kit', run)
  if (args.includes('--report')) {
    if (!dir) throw Error('RUN_REQUIRED')
    const events = []
    for (const file of await readdir(dir)) {
      if (!file.endsWith('.jsonl')) continue
      const lines = await readFile(join(dir, file), 'utf8')
      for (const line of lines.trim().split('\n')) if (line) events.push(JSON.parse(line))
    }
    events.sort((a, b) => a.at.localeCompare(b.at))
    return emit({ run, sessions: new Set(events.map(e => e.session)).size, events })
  }
  if (dir) await mkdir(dir, { recursive: true })
  const browser = await launch({ headed: args.includes('--headed'), recordKeys, plugins: await loadPlugins(pluginPaths) })
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  const lines = input[Symbol.asyncIterator]()
  let seq = 0
  async function dispatch(command) {
    const cmd = commands.has(command?.cmd) ? command.cmd : 'unknown'
    let result
    try {
      const data = cmd === 'close' ? { closed: true } : await browser.send(command)
      result = { ok: true, ...data }
    } catch (error) {
      const known = /^[A-Z_]+$/.test(error.message)
      result = { ok: false, error: known ? error.message : 'COMMAND_FAILED',
        executed: known ? false : null }
      if (!interactive) process.exitCode = 1
    }
    emit(result)
    if (dir) {
      const event = { session, seq: ++seq, at: new Date().toISOString(), cmd, ok: result.ok,
        executed: result.executed, error: result.error, counts: result.handoff?.counts }
      await appendFile(join(dir, session + '.jsonl'), JSON.stringify(event) + '\n', { mode: 0o600 })
    }
  }
  try {
    if (interactive) console.error(usage)
    if (urls.length) await dispatch({ cmd: 'open', url: urls[0] })
    for await (const line of lines) {
      if (!line.trim()) continue
      let command
      try { command = parse(line) } catch { command = {} }
      await dispatch(command)
      if (command?.cmd === 'close') break
    }
  } finally {
    input.close()
    await browser.close()
  }
}
export function createCLI({pluginPaths=[]}={}) {
  return {run:(args=process.argv.slice(2))=>main(args,pluginPaths).catch(error => {
  emit({ ok: false, error: /^[A-Z_]+$/.test(error.message) ? error.message : 'SESSION_FAILED' })
  process.exitCode = 1
  process.stdin.pause()
  })}
}
if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) await createCLI().run()
