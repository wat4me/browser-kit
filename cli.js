#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { parseCommand } from './lib/parse.js'
import { commands, help, usage } from './lib/commands.js'
import { diagnose } from './lib/record.js'
import { named, closeAll, sessions, killSessions } from './lib/client.js'
import { ControlLearning } from './lib/learning.js'

import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const emit = data => console.log(JSON.stringify(data))
const interactive = !!process.stdin.isTTY
function parse(line) {
  if (!interactive || line.startsWith('{')) return JSON.parse(line)
  return parseCommand(line.trim().split(/\s+/),{named:false})
}

export function shouldEmit(result,quiet) {
  return !quiet || !result.ok || !!(result.warning || result.warnings?.length || result.refreshRequired ||
    result.keptOpen || result.handoff || result.previousHandoff)
}

async function main(args, defaults) {
  if (args.length===1 && ['--version','-v'].includes(args[0])) {
    const {version}=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'))
    return console.log(version)
  }
  if (['--help','help'].includes(args[0])) return console.log(help(args.slice(1)))
  if (args.length===2 && args[1]==='--help') return console.log(help([args[0]]))
  if (args[0]==='sessions') {
    if (args.length!==1) throw Error('INVALID_ARGUMENTS')
    return emit({sessions:await sessions()})
  }
  if (['run','show','mine'].includes(args[0]) && !args.some(a=>a.startsWith('-s='))) {
    const { historyCommand } = await import('./lib/history-cli.js')
    const output=await historyCommand(args)
    return typeof output==='string'?console.log(output):emit(output)
  }
  if (args[0]==='kill') {
    const flags=args.slice(1)
    const targets=flags.filter(a=>!['--force','--dry-run'].includes(a))
    if(targets.length!==1 || new Set(flags).size!==flags.length)throw Error('INVALID_ARGUMENTS')
    const result=await killSessions(targets[0],{force:flags.includes('--force'),dryRun:flags.includes('--dry-run')})
    if(!result.ok)process.exitCode=1
    return emit(result)
  }
  if (args[0] === 'close-all') {
    if (args.slice(1).some(a=>!['--force','-f'].includes(a))) throw Error('INVALID_ARGUMENTS')
    return emit(await closeAll(args.length>1))
  }
  const options = args.slice(0,args.includes('--') ? args.indexOf('--') : args.length)
  if(options.includes('--help')){
    const subject=options.filter(word=>!word.startsWith('-s=') && word!=='--help')
    return console.log(help(subject))
  }
  const run = options.find(a => a.startsWith('--run='))?.slice(6)
  if (run !== undefined && !/^[a-zA-Z0-9_-]{1,64}$/.test(run)) throw Error('INVALID_RUN')
  const recordKeys = options.filter(a => a.startsWith('--key=')).map(a => a.slice(6))
  const pluginPaths = options.filter(a => a.startsWith('--plugin=')).map(a => a.slice(9))
  const task = options.find(a=>a.startsWith('--task='))?.slice(7)
  const explicitPlugin=pluginPaths.length>0
  pluginPaths.unshift(...defaults)
  const sessionFlag = options.find(a => a.startsWith('-s='))
  if (sessionFlag) {
    if(options.filter(a=>a.startsWith('-s=')).length!==1)throw Error('INVALID_ARGUMENTS')
    const command = parseCommand(args.filter((_,i) => i !== options.indexOf(sessionFlag)))
    const mode=options.findLast(a=>['--shots','--auto-shot','--no-auto-shot'].includes(a))
    const keep=options.findLast(a=>['--keep-open','--no-keep-open'].includes(a))
    if (mode) command.shots=mode!=='--no-auto-shot'
    if (keep) command.keepOpen=keep==='--keep-open'
    const traceFile=options.find(a=>a.startsWith('--trace-file='))?.slice(13)
    const shotDir=options.find(a=>a.startsWith('--shot-dir='))?.slice(11)
    const result = await named(sessionFlag.slice(3),command,{run,task,recordKeys,pluginPaths,explicitPlugin,
      noLearning:options.includes('--no-learning'),
      onPause:options.includes('--no-wait')?undefined:()=>console.error('[PAUSED_BY_HUMAN] Waiting for Studio to return control.'),
      headed:options.includes('--headed'),shots:command.shots,keepOpen:command.keepOpen,traceFile,shotDir})
    if (shouldEmit(result,options.includes('--quiet'))) emit(result)
    if (!result.ok) process.exitCode = 1
    return
  }
  if (task) throw Error('NAMED_SESSION_REQUIRED')
  const urls = args.filter(a => !a.startsWith('--'))
  if (urls.length > 1 || args.some(a => a.startsWith('--') && !/^--(headed$|report$|no-learning$|key=|plugin=|run=)/.test(a))) throw Error('INVALID_ARGUMENTS')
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
  const { launch, loadPlugins } = await import('./index.js')
  const browser = await launch({ headed: args.includes('--headed'), recordKeys, plugins: await loadPlugins(pluginPaths),
    learning:!args.includes('--no-learning') && new ControlLearning({session,source:'cli'}) })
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
      result = { ok: false,
        executed: known && !['FILL_MISMATCH','FOCUS_LOST'].includes(error.message) ? false : null, ...diagnose(error) }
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
      try { command = parse(line) } catch (error) {
        if(interactive){
          emit({ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'INVALID_ARGUMENTS',executed:false})
          continue
        }
        command = {}
      }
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
  if(error.message==='SESSION_STALE')emit({ok:false,error:'SESSION_STALE',executed:null,
    hint:'The original daemon has exited. Verify prior actions. --keep-open cannot prevent host shutdown. Use close to clear this record before starting a new session from a persistent terminal.'})
  else if(['EPERM','EACCES'].includes(error.code))emit({ok:false,error:'ACCESS_DENIED',executed:null,
    hint:'Host access denied. Verify the original instance from the launching terminal before retrying.'})
  else emit({ ok: false, error: /^[A-Z_]+$/.test(error.message) ? error.message : 'SESSION_FAILED' })
  process.exitCode = 1
  process.stdin.pause()
  })}
}
if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) await createCLI().run()
