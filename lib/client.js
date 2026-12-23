import { exportTrace } from './trace.js'
import { fork } from 'node:child_process'
import { mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'

export function stateFile(name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw Error('INVALID_SESSION')
  return resolve('.browser-kit', '.sessions', name + '.json')
}

async function lookup(file) {
  let info
  try { info = JSON.parse(await readFile(file, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  try { process.kill(info.pid, 0) }
  catch (error) {
    if (error.code !== 'ESRCH') throw error
    await unlink(file)
    return null
  }
  return info
}

async function start(name, options) {
  await mkdir(resolve('.browser-kit', '.sessions'), { recursive: true, mode: 0o700 })
  const child = fork(new URL('./daemon.js', import.meta.url), [], {
    detached: true, windowsHide: true, stdio: ['ignore','ignore','ignore','ipc'], execArgv: []
  })
  return new Promise((done, fail) => {
    child.once('error', fail)
    child.once('exit', () => fail(Error('DAEMON_EXITED')))
    child.once('message', msg => {
      child.disconnect()
      child.unref()
      if (msg.error) fail(Error(msg.error))
      else done(msg)
    })
    child.send({ name, options })
  })
}

export async function request(info, body) {
  const res = await fetch('http://127.0.0.1:' + info.port + '/api', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
    headers: { authorization: 'Bearer ' + info.token, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw Error('SESSION_UNAVAILABLE')
  return res.json()
}

export async function named(name, command, options = {}) {
  const file = stateFile(name)
  let info = await lookup(file)
  if (!info) {
    if (command.cmd === 'trace') {
      const path = resolve('.browser-kit','.traces',name+'.json')
      const history = JSON.parse(await readFile(path,'utf8').catch(() => { throw Error('TRACE_NOT_FOUND') }))
      return {ok:true,...await exportTrace(history,command)}
    }
    if (command.cmd !== 'open') throw Error('SESSION_NOT_RUNNING')
    info = await start(name, options)
  } else if (command.cmd === 'open' && (options.headed || options.shots || options.explicitPlugin ||
    options.recordKeys?.length || options.run || options.task || options.traceFile || options.shotDir)) throw Error('SESSION_ALREADY_CONFIGURED')
  if (command.cmd === 'show') {
    await request(info, { cmd: 'status' })
    return { ok: true, studio: 'http://127.0.0.1:' + info.port + '/#' + info.viewerToken }
  }
  return request(info, command)
}

export async function closeAll(force=false) {
  const files = await readdir(resolve('.browser-kit','.sessions')).catch(e => {
    if (e.code !== 'ENOENT') throw e
    return []
  })
  const sessions = []
  for (const file of files.filter(f => f.endsWith('.json'))) {
    const name = file.slice(0,-5)
    try { sessions.push({name,...await named(name,{cmd:'close',force})}) }
    catch { sessions.push({name,ok:false}) }
  }
  return {sessions}
}
