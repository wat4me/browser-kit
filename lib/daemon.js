import runs from './runs.cjs'
import { Lease, deleteStep, TypingGroup, timelinePage, quickCommand } from './studio.js'
import { focusPoint } from './focus.js'
import { bakeHighlightOnJpeg } from './annotate.js'
import { documentFor, diagnose, stepMetadata } from './record.js'
import { link, copyFile } from 'node:fs/promises'
import { exportTrace } from './trace.js'
import { createStream } from './stream.js'
import { masks } from './actions.js'
import { commands, writes } from './commands.js'
import { parseNamed } from './parse.js'
import { listenNative } from './native-ipc.js'
import { combinePlugins } from './plugins.js'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdir, appendFile, readFile, writeFile, unlink, rename } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { launch, loadPlugins } from '../index.js'
import { stateFile, sessions, named, liveAction } from './client.js'
import { projectFor } from './projects.js'
import { codeStamp } from './version.js'
import { ControlLearning } from './learning.js'

const inputs = new Set(['pointer','insert','key','wheel','select-tab','control'])
const allowed = new Set([...commands,'capture',...inputs])
const viewer = new Set(['perception','pause','resume','status','capture','image','heartbeat','release','delete-step',
  'quick','settings','trace-view',...inputs])
const token = randomUUID()
const viewerToken = randomUUID()
const session = randomUUID()
const version=codeStamp()
let archive, renderer, renderBrowser, stream, browser, server, file, registered = false, stopping = false
let ipc
const shotWrites=new Set()

// Files are unique by session, sequence and side. Only trace publication needs
// a barrier; an after image need not wait for the before image's annotation.
function trackShot(task) {
  const saved=task.catch(()=>null)
  shotWrites.add(saved)
  saved.then(()=>shotWrites.delete(saved))
  return saved
}

async function stop() {
  if (stopping) return
  stopping = true
  await ipc?.close()
  if (registered) await unlink(file).catch(() => {})
  await Promise.all(shotWrites)
  try { archive?.close(true) } catch {}
  await stream?.close()
  server?.close()
  await renderBrowser?.close().catch(()=>{})
  await browser?.close().catch(() => {})
}

async function boot({ name, options }) {
  const startedAt=Date.now()
  file = stateFile(name)
  const { headed, recordKeys, run, task, pluginPaths = [],traceFile,shotDir } = options
  let {shots=true,keepOpen=false}=options
  const plugins = await loadPlugins(pluginPaths)
  async function dumpSnapshot(data){
    const dir=join('.browser-kit','.snapshots')
    await mkdir(dir,{recursive:true,mode:0o700})
    const file=join(dir,name+'.json'),tmp=file+'.'+session
    await writeFile(tmp,JSON.stringify(data),{mode:0o600})
    await rename(tmp,file)
    return file
  }
  const learning=options.noLearning?undefined:new ControlLearning({session,source:'cli'})
  browser = await launch({ headed, recordKeys, plugins, studio: true, dumpSnapshot, learning })
  const plugin = combinePlugins(plugins)
  stream = createStream(() => browser.page,plugin)
  stream.record(shots)
  const i18n = (await readFile(new URL('../studio/center-i18n.mjs', import.meta.url),'utf8')).replace(/^export /gm,'')
  const viewport = await readFile(new URL('../studio/viewport.js', import.meta.url),'utf8')
  const workspace = await readFile(new URL('../studio/workspace.js', import.meta.url),'utf8')
  const compare = (await readFile(new URL('../studio/center-compare.mjs', import.meta.url),'utf8'))
    .replace(/^import .* from '\.\/center-i18n\.mjs'\r?\n/m,'')
    .replace(/^export /gm,'')
  const styles = await readFile(new URL('../studio/workspace.css', import.meta.url),'utf8')
  const html = (await readFile(new URL('../studio/index.html', import.meta.url),'utf8'))
    .replaceAll('logo.svg','data:image/svg+xml;base64,'+await readFile(new URL('../studio/logo.svg',import.meta.url),'base64'))
    .replace('/* studio i18n */',()=>i18n)
    .replace('/* studio viewport */',()=>viewport)
    .replace('/* studio workspace */',()=>compare+'\n'+workspace)
    .replace('/* workspace styles */',()=>styles)
  const privateSelectors=['[data-private]',...plugin.privateSelectors].join(',')
  const dir = join('.browser-kit', run || '_local')
  const imageDir=shotDir || dir
  const history = []
  const windows = new WeakMap()
  let nextWindow=1, journal=[]
  function windowId(page=browser.page) {
    if(!page)return
    if (!windows.has(page)) windows.set(page,nextWindow++)
    return windows.get(page)
  }
  async function createRenderer() {
    if (headed && !renderBrowser) {
      const {chromium}=await import('playwright')
      renderBrowser=await chromium.launch({headless:true,channel:'chrome'})
    }
    return (renderBrowser||browser.page.context().browser()).newPage()
  }
  function prepareRenderer(){
    return renderer ||= createRenderer().catch(error=>{renderer=undefined;throw error})
  }
  async function saveImage(file,bytes) {
    await mkdir(imageDir,{recursive:true})
    const src=join(imageDir,file)
    await writeFile(src,bytes,{mode:0o600})
    const dest=join(archive.images,file)
    await link(src,dest).catch(()=>copyFile(src,dest))
    return file
  }
  function archiveFile(file,sourcePath) {
    return trackShot(readFile(sourcePath).then(bytes=>saveImage(file,bytes)))
  }
  const lease=new Lease()
  const typing=new TypingGroup()
  let paused = false, humanPause=false, pending, queue = Promise.resolve(), seq = 0, revision=0
  let activeCommand, preview
  async function monitor(cmd) {
    const page=browser.page
    if(cmd==='thumbnail'){
      if(preview?.page!==page || preview.url!==page.url() || Date.now()-preview.at>2000){
        const data=page.screenshot({type:'jpeg',quality:42,scale:'css',timeout:1800,mask:masks(page,plugin)})
        preview={page,url:page.url(),at:Date.now(),data}
      }
      return {ok:true,data:(await preview.data).toString('base64')}
    }
    const title=await page.title().catch(()=>'')
    return {ok:true,name,session,startedAt,title:title.slice(0,180),hostname:new URL(page.url()).hostname,
      tabCount:context.pages().length,paused,locked:!!lease.owner,activeCommand,keepOpen,total:history.length,
      codeStamp:version,runId:archive.id,shots:!!shots}
  }

  function capture(side,event,bytes) {
    const filename = session + '-' + event.seq + '-' + side + '.jpg'
    return trackShot((async()=>{
      bytes ||= await stream.capture()
      if(side==='before' && (event.target?.box || event.point)){
        const r=event.target?.box
        const coords=event.point || {gx:r.x+r.width/2,gy:r.y+r.height/2}
        bytes=await bakeHighlightOnJpeg(await prepareRenderer(),bytes,{rect:r,coords,click:true})
      }
      return saveImage(filename,bytes)
    })())
  }

  async function perform(c,event,quick) {
    const page = browser.page
    if(quick){
      const result=await browser.studioCommand(c,event)
      if(quick.write && journal.length<100)journal.push({action:c.cmd,windowId:windowId()})
      return result
    }
    if (inputs.has(c.cmd)) {
      if (!paused) throw Error('TAKEOVER_REQUIRED')
      if(c.cmd==='control'){
        await browser.inspectorAction(c,event)
        event.cmd=c.action
        event.controlId=c.id
      }
      if (c.cmd==='select-tab') {
        await browser.selectTab(context.pages().find(p=>windowId(p)===c.windowId))
      }
      if (c.cmd === 'pointer') {
        const {width,height} = page.viewportSize()
        if (!(c.x >= 0 && c.x < width && c.y >= 0 && c.y < height)) throw Error('INVALID_POINT')
        event.point={gx:c.x,gy:c.y}
        const button=c.button==='right'?'right':'left'
        event.button=button
        await browser.observeInput(event,{x:c.x,y:c.y})
        await browser.pointer(c.x,c.y,button)
      }
      if(c.cmd==='key' || (c.cmd==='insert' && !event.grouped))await browser.observeInput(event)
      if (c.cmd === 'insert') await page.keyboard.insertText(c.value)
      if (c.cmd === 'wheel') {
        if (![c.delta,c.dx??0].every(Number.isFinite)) throw Error('INVALID_DELTA')
        if (Number.isFinite(c.x) && Number.isFinite(c.y)) await page.mouse.move(c.x,c.y)
        await page.mouse.wheel(c.dx??0,c.delta)
      }
      if (c.cmd === 'key') {
        if (!['Enter','Backspace','Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(c.key)) throw Error('INVALID_KEY')
        await page.keyboard.press(c.key)
      }
      if (journal.length<100) journal.push({action:event.cmd,point:event.point,key:c.cmd==='key'?c.key:undefined,windowId:windowId()})
      const focus=await focusPoint(browser.page,privateSelectors).catch(()=>null)
      return { executed:true,focus }
    }
    if (c.cmd === 'capture') {
      const image=await capture('manual',event)
      if(!image)throw Error('SCREENSHOT_FAILED')
      return {image}
    }
    if (c.cmd === 'close') return { closed:true }
    const result = await browser.send(c,event)
    if (result.handoff) {
      result.handoff.actions=journal
      journal=[]
    }
    if (c.cmd === 'pause') paused = true
    if (c.cmd === 'resume') paused = false
    return result
  }

  async function dispatch(c, fromViewer) {
    if (stopping) throw Error('CLOSED')
    if(fromViewer && c.cmd==='trace-view')return {ok:true,trace:documentFor(history,session)}
    if(fromViewer && c.cmd==='settings'){
      if(lease.owner)lease.renew(c.viewer)
      if(typeof c.shots==='boolean'){shots=c.shots;stream.record(shots)}
      if(typeof c.keepOpen==='boolean')keepOpen=c.keepOpen
      return {ok:true,shots,keepOpen}
    }
    let quick
    if(fromViewer && c.cmd==='quick'){
      quick=quickCommand(c.line)
      if(quick.write || paused)lease.renew(c.viewer)
      if(quick.write && !paused)throw Error('TAKEOVER_REQUIRED')
      c=quick.command
    }
    if(!fromViewer && paused && humanPause && commands.has(c.cmd) && !['resume','pause','close','trace'].includes(c.cmd))
      return {ok:false,executed:false,error:'PAUSED',pausedByHuman:true}
    if (c.cmd === 'perception') return {ok:true,...await browser.preview()}
    if(!fromViewer){
      if(typeof c.shots==='boolean'){
        shots=c.shots
        stream.record(shots)
      }
      if(typeof c.keepOpen==='boolean')keepOpen=c.keepOpen
    }
    if(c.cmd==='close' && keepOpen && !c.force)return {ok:true,closed:false,keptOpen:true}
    if (c.cmd === 'trace') return {ok:true,...await exportTrace(history,c)}
    if (c.cmd === 'status') {
      const owner=lease.owner
      const limit=Number.isSafeInteger(c.limit) && c.limit>0 ? c.limit : 150
      return {ok:true,name,session,codeStamp:version,runId:archive.id,sid:archive.sid,paused,locked:!!owner && owner !== c.viewer,
        ...(fromViewer && {tabs:context.pages().map(p=>({id:windowId(p),active:p===browser.page}))}),
        owned:!!owner && owner===c.viewer,revision,total:history.length,
        run,keepOpen,shots:!!shots,plugins:plugins.map(p=>p.name),
        ...(fromViewer && c.timeline ? timelinePage(history,revision,limit,c.cursor,c.older) : {history:history.slice(-limit)})}
    }
    if (fromViewer && ['heartbeat','release','delete-step'].includes(c.cmd)) {
      lease.renew(c.viewer)
      if (c.cmd==='release') lease.release()
      if (c.cmd==='delete-step') {
        deleteStep({history,session,archive,traceFile},c.seq,c.at)
        revision++
      }
      return {ok:true}
    }
    if (c.cmd === 'image') {
      if (!c.file || !history.some(e => [e.before,e.after].includes(c.file))) throw Error('UNKNOWN_IMAGE')
      return {ok:true,data:(await readFile(join(imageDir,c.file))).toString('base64')}
    }
    if (!allowed.has(c.cmd)) throw Error('UNKNOWN_COMMAND')
    if (!fromViewer && inputs.has(c.cmd)) throw Error('STUDIO_ONLY')
    if (fromViewer && (inputs.has(c.cmd) || ['pause','resume'].includes(c.cmd))) {
      if (c.cmd==='pause') {
        lease.check(c.viewer,true)
        if (paused) {
          lease.renew(c.viewer,true)
          humanPause=true
          return {ok:true,paused:true}
        }
      } else lease.renew(c.viewer)
    }
    if ((pending || c.waitedForHandoff) && !fromViewer && (writes.has(c.cmd) || ['eval','open','reload','tab-close','tab-new','tab-select'].includes(c.cmd))) {
      return {ok:false,executed:false,error:'HANDOFF_REQUIRES_SNAP',previousHandoff:pending}
    }
    const event = {session,windowId:windowId(),seq:++seq,cmd:c.cmd,at:new Date().toISOString(),source:fromViewer?'studio':'cli'}
    const group=c.cmd==='insert'?await typing.start(browser.page,c.viewer,history.at(-1)):null
    if(group)event.grouped=true
    const auto = shots && (quick?.write || writes.has(c.cmd) || ['pointer','key','resume','control'].includes(c.cmd))
    let before,savingBefore,savingAfter
    if (auto) {
      if (['click','dblclick','rightclick','fill','drag','upload','hover'].includes(c.cmd)) {
        // Capture before dispatch, in parallel with read-only locator inspection.
        // Rendering and file I/O can then overlap the action and its settle time.
        c.captureTarget=async details=>{
          const image=trackShot(stream.capture(true))
          if(!renderer)trackShot(prepareRenderer())
          const [bytes,target]=await Promise.all([image,details])
          savingBefore=bytes ? capture('before',{seq:event.seq,target},bytes).catch(()=>null) : null
        }
      } else before=await stream.capture(true).catch(()=>null)
    }
    // Plugins may still mutate the page in afterAction. Keep those captures late.
    if(!plugins.length && (auto || (shots && c.cmd==='open'))){
      c.captureAfter=()=>{savingAfter ||= capture('after',event).catch(()=>null)}
    }
    let result
    try { result = {ok:true,...await perform(c,event,quick)} }
    catch (e) {
      const known = /^[A-Z_]+$/.test(e.message)
      result = {ok:false,executed:known && !['FILL_MISMATCH','FOCUS_LOST','NAVIGATION_TIMEOUT'].includes(e.message) ? false : null,...diagnose(e)}
    }
    if (result.warnings) event.warnings=[...new Set([...(event.warnings||[]),...result.warnings])]
    // Studio inputs and early failures may not have reached the capture hooks.
    // Publish the trace only once both files are durable.
    if (before!==undefined)savingBefore=before ? capture('before',event,before) : null
    savingAfter ||= result.image || (c.cmd==='screenshot' && result.ok && result.path ?
      archiveFile(session+'-'+event.seq+'-after'+extname(result.path).toLowerCase(),result.path) :
      (auto || (shots && (!result.ok || c.cmd === 'open'))) ? capture('after',event).catch(()=>null) : undefined)
    Object.assign(event,{ok:result.ok,error:result.error,executed:result.executed,counts:result.handoff?.counts})
    if (result.category) Object.assign(event,{category:result.category,hint:result.hint,blocker:result.blocker})
    event.afterWindowId=windowId()
    event.durationMs=Date.now()-Date.parse(event.at)
    if (fromViewer) {
      stepMetadata(c,event)
      await learning?.finish(event,'studio')
    }
    if(event.warnings?.includes('LEARNING_WRITE_FAILED'))result.warning='LEARNING_WRITE_FAILED'
    const [first,second]=await Promise.all([savingBefore,savingAfter])
    if(first)event.before=first
    if(second)event.after=second
    const storageFailure=code=>{
      result.warning=code
      event.storageErrors ||= []
      event.storageErrors.push(code)
    }
    if(first===null || second===null)storageFailure('SCREENSHOT_FAILED')
    if (group && group===history.at(-1) && result.ok) {
      group.params={count:(group.params?.count||1)+1}
      group.durationMs=Date.now()-Date.parse(group.at)
      typing.finish(group)
      revision++
    } else {
      history.push(event)
      if(c.cmd==='insert' && result.ok) typing.finish(event)
    }
    try {
      const doc=documentFor(history,session)
      archive.persist(doc)
      if (traceFile) await writeFile(traceFile,JSON.stringify(doc,null,2),{mode:0o600}).catch(()=>storageFailure('TRACE_FAILED'))
      if (c.cmd==='close') archive.close(false,!!c.finish)
    } catch { storageFailure('ARCHIVE_FAILED') }
    if (c.cmd==='open') Object.assign(result,{runId:archive.id,sid:archive.sid})
    if (run || shots || c.cmd === 'capture') {
      try {
        await mkdir(dir,{recursive:true})
        await appendFile(join(dir,session+'.jsonl'),JSON.stringify(event)+'\n',{mode:0o600})
      } catch { storageFailure('LOG_FAILED') }
    }
    if (result.ok && c.cmd === 'pause' && fromViewer) {
      lease.renew(c.viewer,true)
      humanPause=true
    }
    if(result.ok && c.cmd==='resume')humanPause=false
    if (result.handoff) lease.release()
    if (result.handoff && (fromViewer || result.handoff.actions.length)) pending = result.handoff
    if (c.cmd === 'close') {
      const folder = join('.browser-kit','.traces')
      try {
        await mkdir(folder,{recursive:true})
        await writeFile(join(folder,name+'.json'),JSON.stringify(history),{mode:0o600})
      } catch { result.warning = 'TRACE_FAILED' }
    }
    if (!fromViewer && pending && c.cmd === 'snap' && result.ok) {
      result.previousHandoff = pending
      if (!c.brief) pending = undefined
    }
    return result
  }

  function nativeCommand(command){
    if(command.instance!==session)throw Error('SESSION_CHANGED')
    if(!Array.isArray(command.argv) || !command.argv.every(a=>typeof a==='string'))throw Error('INVALID_ARGUMENTS')
    const parsed=parseNamed(command.argv)
    if(['open','show','close','trace'].includes(parsed.cmd))throw Error('INVALID_ARGUMENTS')
    if(command.waitedForHandoff===true)parsed.waitedForHandoff=true
    if(command.maskText===true && parsed.cmd==='text')parsed.maskText=true
    return parsed
  }
  function enqueue(command,fromViewer){
    const task = queue.then(async()=>{
      if(!fromViewer && !['status','image','trace'].includes(command.cmd))activeCommand=command.cmd
      try { return await dispatch(command,fromViewer) }
      finally { activeCommand=undefined }
    })
    queue = task.catch(() => {})
    return task
  }
  server = createServer(async (req,res) => {
    const host = '127.0.0.1:' + server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) return res.writeHead(403).end()
    if (req.method==='GET' && req.url==='/identity') return res.writeHead(200,{'Content-Type':'text/plain'}).end(session)
    if (req.method === 'GET' && req.url === '/') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
    const fromViewer = req.headers.authorization === 'Bearer '+viewerToken
    if (fromViewer && req.method === 'GET' && req.url === '/stream') return stream.subscribe(res)
    if (req.method !== 'POST' || req.url !== '/api' || (!fromViewer && req.headers.authorization !== 'Bearer '+token)) return res.writeHead(403).end()
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 262144) return res.writeHead(413).end()
      }
      let command = JSON.parse(body)
      if(command?.cmd==='native-cli'){
        if(fromViewer)return res.writeHead(403).end()
        command=nativeCommand(command)
      }
      if(fromViewer && ['sessions','switch','end-session','clean-session'].includes(command.cmd)){
        let result
        if(command.cmd==='sessions')result={ok:true,sessions:await sessions({live:true})}
        else if(command.cmd==='switch')result=command.instance ?
          {ok:true,studio:await liveAction(command.name,command.instance,'show')} : await named(command.name,{cmd:'show'})
        else{
          const action=command.cmd==='end-session'?'close':'clean'
          if(command.instance===session && lease.owner)lease.check(command.viewer)
          await liveAction(command.name,command.instance,action,command.force)
          result={ok:true}
        }
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
      }
      if (fromViewer && !viewer.has(command.cmd)) return res.writeHead(403).end()
      // A verified CLI force-stop must not wait behind a stalled page operation.
      if(!fromViewer && command.cmd==='close' && command.force===true && command.terminate===true){
        const watchdog=setTimeout(()=>process.exit(1),5000)
        watchdog.unref()
        await stop()
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({ok:true,closed:true}))
      }
      // Monitoring must stay responsive during a long CLI operation and never record steps.
      if(!fromViewer && (command.cmd==='thumbnail' || (command.cmd==='status' && command.live))){
        const result=await monitor(command.cmd)
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
      }
      const result = await enqueue(command,fromViewer)
      if (result.closed) await stop()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
    } catch (error) {
      res.end(JSON.stringify({ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'REQUEST_FAILED'}))
    }
  })
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const info = { ...await projectFor(),pid:process.pid,port:server.address().port,token,viewerToken,session,codeStamp:version,nativeCli:1 }
  // Hosts without local sockets still support the authenticated HTTP transport.
  ipc=await listenNative(session,token,request=>enqueue(nativeCommand(request),false)).catch(()=>null)
  if(ipc)info.nativeIpc=ipc.id
  // Publish the complete state atomically. Concurrent starts cannot replace the winner.
  const pendingFile=file+'.'+session
  await writeFile(pendingFile,JSON.stringify(info),{flag:'wx',mode:0o600})
  try {
    await link(pendingFile,file)
    registered = true
  } finally { await unlink(pendingFile).catch(()=>{}) }
  if (traceFile) await writeFile(traceFile,'{}',{flag:'wx',mode:0o600})
  archive=runs.begin(name,task,run)
  const context = browser.page.context()
  const track = page => {
    page.once('close', () => { if (!context.pages().length) stop() })
    page.on('dialog', dialog => {
      history.push({session,seq:++seq,cmd:'dialog',at:new Date().toISOString(),dialogType:dialog.type(),source:'browser',ok:true})
      dialog.dismiss().catch(()=>{})
    })
  }
  context.on('page',track)
  context.pages().forEach(track)
  context.once('close',stop)
  process.once('SIGTERM',stop)
  process.send(info)
}

process.once('message', config => boot(config).catch(async e => {
  await stop()
  process.send({error:e.code==='EEXIST'?'ALREADY_EXISTS':e.message==='Run already finished'?'RUN_FINISHED':'SESSION_START_FAILED'})
}))
