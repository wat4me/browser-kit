import { exportTrace } from './trace.js'
import { fork,execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir, readdir, readFile, unlink, lstat, writeFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { codeStamp } from './version.js'
import { userHome, projectKey, projects, registerProject, projectFor } from './projects.js'

const sessionDir = resolve(userHome,'.sessions')

export function stateFile(name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw Error('INVALID_SESSION')
  return resolve(sessionDir, projectKey(realpathSync.native(process.cwd())), name + '.json')
}

async function readState(file) {
  let info
  try { info = JSON.parse(await readFile(file, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (!Number.isSafeInteger(info?.pid) || info.pid<=0 || !Number.isInteger(info.port) ||
      info.port<1 || info.port>65535 || typeof info.token!=='string' || typeof info.viewerToken!=='string')
    throw Error('INVALID_SESSION_STATE')
  return info
}

async function lookup(file,command) {
  const info=await readState(file)
  if (!info) return null
  let stale=exited(info.pid,info.session)
  if(!stale && command==='open' && info.session){
    try { await verify(info) }
    catch(error){
      stale=await isStale(file,info)
      if(!stale)throw error
    }
  }
  if(stale){
    if(command==='trace')return null
    if(command!=='close')throw Error('SESSION_STALE')
    await removeStale(file,info)
    return {cleaned:true}
  }
  return info
}

// Probe without the bearer token first, in case a different service reused the port.
async function verify(info) {
  if (!info.session) return // Pre-identity daemons still support explicit commands.
  try {
    const res=await fetch('http://127.0.0.1:'+info.port+'/identity',{
      redirect:'error',signal:AbortSignal.timeout(2000)
    })
    if (!res.ok || await res.text()!==info.session) throw Error('SESSION_IDENTITY_MISMATCH')
  } catch (error) {
    if (error.message==='SESSION_IDENTITY_MISMATCH') throw error
    throw Error('SESSION_UNAVAILABLE')
  }
}

async function start(name, options) {
  await mkdir(dirname(stateFile(name)), { recursive: true, mode: 0o700 })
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

export async function request(info, body, timeout=60000) {
  await verify(info)
  const res = await fetch('http://127.0.0.1:' + info.port + '/api', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
    headers: { authorization: 'Bearer ' + info.token, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw Error('SESSION_UNAVAILABLE')
  return res.json()
}

// Bind a long-lived client to exactly one daemon. Never reuse an existing
// session as an owned one or resolve the name again during cleanup.
export async function bindSession(name,options){
  if(options){
    await registerProject()
    return start(name,options)
  }
  const info=await lookup(stateFile(name),'status')
  if(!info)throw Error('SESSION_NOT_RUNNING')
  if(!info.session || info.projectId!==(await projectFor()).projectId)throw Error('SESSION_CHANGED')
  await verify(info)
  return info
}

export async function named(name, command, options = {}) {
  const file = await locate(name)
  let info = await lookup(file,command.cmd)
  if(info?.projectId && info.projectId!==(await projectFor()).projectId)throw Error('SESSION_CHANGED')
  if(info?.cleaned)return {ok:true,closed:true,cleaned:true}
  if (!info) {
    if (command.cmd === 'trace') {
      const path = resolve('.browser-kit','.traces',name+'.json')
      const history = JSON.parse(await readFile(path,'utf8').catch(() => { throw Error('TRACE_NOT_FOUND') }))
      return {ok:true,...await exportTrace(history,command)}
    }
    if (command.cmd !== 'open') throw Error('SESSION_NOT_RUNNING')
    await registerProject()
    info = await start(name, options)
  } else if (command.cmd === 'open' && (options.headed || options.shots || options.explicitPlugin || options.noLearning ||
    options.recordKeys?.length || options.run || options.task || options.traceFile || options.shotDir)) throw Error('SESSION_ALREADY_CONFIGURED')
  const outdated=info.codeStamp!==codeStamp()
  const show=command.cmd==='show'
  let response
  try {
    response=await request(info,show?{cmd:'status',limit:1}:command)
  } catch(error) {
    if(await isStale(file,info)){
      if(command.cmd!=='close')throw Error('SESSION_STALE')
      await removeStale(file,info)
      return {ok:true,closed:true,cleaned:true}
    }
    throw error
  }
  if(response.pausedByHuman && options.onPause){
    options.onPause()
    while(response.pausedByHuman){
      await delay(500)
      const status=await request(info,{cmd:'status',limit:1})
      if(!status.ok || status.session!==info.session)throw Error('SESSION_CHANGED')
      if(!status.paused)response=await request(info,{...command,waitedForHandoff:true})
    }
  }
  // Previously started daemons use a separate token for the session sidebar.
  const result=show && response.ok ? {ok:true,studio:'http://127.0.0.1:'+info.port+'/#'+(info.workspaceToken??info.viewerToken)} : response
  if (outdated && !result.closed) {
    (result.warnings ||= []).push(info.codeStamp?'DAEMON_CODE_CHANGED':'DAEMON_VERSION_UNKNOWN')
  }
  return result
}

async function sessionNames(dir) {
  const files = await readdir(dir).catch(e => {
    if (e.code !== 'ENOENT') throw e
    return []
  })
  return files.filter(f=>/^[a-zA-Z0-9_-]{1,64}\.json$/.test(f)).map(f=>f.slice(0,-5)).sort()
}

// Keep old daemons in charge of their own state until they exit.
async function sessionFiles() {
  const files=[]
  const add=async (dir,project)=>{
    for(const name of await sessionNames(dir)){
      files.push({name,file:resolve(dir,name+'.json'),project})
    }
  }
  await add(sessionDir)
  const entries=await readdir(sessionDir,{withFileTypes:true}).catch(e=>{
    if(e.code==='ENOENT')return []
    throw e
  })
  for(const entry of entries){
    if(entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name))await add(resolve(sessionDir,entry.name))
  }
  const known=await projects()
  const local=await projectFor()
  if(!known.some(p=>p.projectId===local.projectId))known.push(local)
  for(const project of known){
    const dir=resolve(project.projectDir,'.browser-kit','.sessions')
    if(dir!==sessionDir)await add(dir,project).catch(()=>{})
  }
  return files.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
}

async function locate(name) {
  const file=stateFile(name)
  if(await readState(file))return file
  const local=resolve('.browser-kit','.sessions',name+'.json')
  const shared=resolve(sessionDir,name+'.json')
  if(local!==shared && await readState(local))return local
  const previous=await readState(shared)
  if(previous?.projectId===(await projectFor()).projectId)return shared
  return file
}

function exited(pid,instance) {
  try { process.kill(pid,0); return false }
  catch(error){
    if(error.code==='ESRCH')return true
    // Restricted hosts can deny PID inspection. Only modern daemons can be
    // independently verified over loopback before sending credentials.
    if(error.code==='EPERM' && instance)return false
    throw error
  }
}

async function processStart(pid){
  const win=process.platform==='win32'
  const exe=win?resolve(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):'/bin/ps'
  const args=win?['-NoProfile','-NonInteractive','-Command',
    '([DateTimeOffset](Get-Process -Id '+pid+' -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()']:
    ['-p',String(pid),'-o','lstart=']
  const {stdout}=await promisify(execFile)(exe,args,{windowsHide:true,timeout:4000,env:{...process.env,LC_ALL:'C',TZ:'UTC'}})
  return win?Number(stdout.trim()):Date.parse(stdout.trim()+' UTC')
}

// A failed connection alone cannot establish that a process is gone.
export async function isStale(file,info,start=processStart){
  try {
    const stat=await lstat(file)
    if(!stat.isFile() || !Number.isSafeInteger(info.pid) || info.pid<1)return false
    if(exited(info.pid))return true
    const ms=await start(info.pid)
    return Number.isFinite(ms) && stat.mtimeMs>0 && ms>stat.mtimeMs+1000
  } catch { return false }
}

async function removeStale(file,info){
  const lock=file+'.cleaning'
  await writeFile(lock,'',{flag:'wx'})
  try {
    if(!await isStale(file,info))throw Error('SESSION_RUNNING')
    const current=await readState(file)
    if(current?.token!==info.token || current.session!==info.session || current.pid!==info.pid)throw Error('SESSION_CHANGED')
    await unlink(file)
  } finally {await unlink(lock)}
}

export async function liveAction(name,instance,action,force=false) {
  if(typeof name!=='string' || !instance)throw Error('INVALID_SESSION')
  // Global UI actions are bound to a specific instance, even for duplicate names.
  let file,info
  for(const entry of await sessionFiles()){
    if(entry.name!==name)continue
    const candidate=await readState(entry.file).catch(()=>null)
    if(candidate?.session!==instance)continue
    file=entry.file
    info=candidate
    break
  }
  if(!info)throw Error('SESSION_CHANGED')
  return applySessionAction(file,info,action,force)
}

async function applySessionAction(file,info,action,force=false){
  if(action==='clean'){
    await removeStale(file,info)
    return true
  }
  if(action==='show'){
    await verify(info)
    return 'http://127.0.0.1:'+info.port+'/#'+(info.workspaceToken??info.viewerToken)
  }
  if(action==='preview'){
    const result=await request(info,{cmd:'thumbnail'},3500)
    if(result.ok && result.data)return Buffer.from(result.data,'base64')
  }
  if(action==='close' || action==='terminate'){
    const terminate=action==='terminate'
    const result=await request(info,{cmd:'close',force:terminate || force===true,...(terminate && {terminate:true})},terminate?8000:60000)
    if(result.closed)return true
  }
  throw Error('SESSION_UNAVAILABLE')
}

export async function sessions({live=false}={}) {
  return inspectSessions(await sessionFiles(),live)
}

async function inspectSessions(files,live){
  const version=codeStamp()
  return Promise.all(files.map(async ({name,file,project})=>{
    let source={}
    try {
      const info=await readState(file)
      if (!info) return {name,state:'closed'}
      source=project || {projectId:info.projectId,projectDir:info.projectDir,projectName:info.projectName}
      if (!info.session) return {...source,name,state:'legacy'}
      source={...source,instance:info.session}
      if(exited(info.pid,info.session))return {...source,name,state:'stale'}
      let status
      try {status=await request(info,{cmd:'status',limit:1,...(live && {live:true})},3000)}
      catch(error){
        if(await isStale(file,info))return {...source,name,state:'stale'}
        throw error
      }
      if (!status.ok || status.session!==info.session || status.name!==name) throw Error('SESSION_IDENTITY_MISMATCH')
      return {...source,name,state:status.paused?'paused':'running',runId:status.runId,keepOpen:status.keepOpen,
        shots:status.shots,steps:status.total,codeChanged:version!==status.codeStamp,
        ...(live && {startedAt:status.startedAt,hostname:status.hostname,title:status.title,
          tabCount:status.tabCount,locked:status.locked,activeCommand:status.activeCommand})}
    } catch (error) {
      return {...source,name,state:'unavailable',error:/^[A-Z_]+$/.test(error.message)?error.message:'SESSION_UNAVAILABLE'}
    }
  }))
}

// Select by immutable instance, never by a name shared across projects.
export async function killSessions(target,{force=false,dryRun=false}={}) {
  const stale=target==='--stale', all=target==='--all'
  if((all && !force && !dryRun) || (stale && force) ||
    (!all && !stale && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(target)))
    throw Error('INVALID_ARGUMENTS')
  const files=await sessionFiles()
  const list=await inspectSessions(files,true)
  const selected=list.map((s,i)=>({session:s,file:files[i].file}))
    .filter(({session:s})=>all || (stale ? s.state==='stale' : s.instance===target))
  if(!stale && !all && selected.length!==1)throw Error('SESSION_CHANGED')
  const results=await Promise.all(selected.map(async ({session:s,file})=>{
    const {name,projectDir,instance,state}=s
    const action=state==='stale'?'clean':(force || all)?'terminate':'close'
    const result={name,projectDir,instance,state,action}
    if(!instance)return {...result,ok:false,error:s.error || 'SESSION_UNAVAILABLE'}
    if(action==='close' && s.keepOpen)return {...result,ok:false,error:'KEEP_OPEN'}
    if(dryRun)return {...result,ok:true}
    try {
      const info=await readState(file)
      if(info?.session!==instance)throw Error('SESSION_CHANGED')
      await applySessionAction(file,info,action)
      return {...result,ok:true}
    } catch(error) {
      return {...result,ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'SESSION_UNAVAILABLE'}
    }
  }))
  return {ok:results.every(s=>s.ok),dryRun,sessions:results}
}

export async function closeAll(force=false) {
  const sessions = []
  const local=await projectFor()
  for (const {name,file,project} of await sessionFiles()) {
    try {
      if((project?.projectId || (await readState(file))?.projectId)!==local.projectId)continue
      sessions.push({name,...await named(name,{cmd:'close',force})})
    }
    catch (error) { sessions.push({name,ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'SESSION_UNAVAILABLE'}) }
  }
  return {sessions}
}
