import runs from './runs.cjs'
import { bakeHighlightOnJpeg } from './annotate.js'
import { documentFor, diagnose, stepMetadata } from './record.js'
import { link, copyFile } from 'node:fs/promises'
import { exportTrace } from './trace.js'
import { createStream } from './stream.js'
import { commands, writes, masks } from './actions.js'
import { combinePlugins } from './plugins.js'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdir, appendFile, readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { launch, loadPlugins } from '../index.js'
import { stateFile } from './client.js'

const inputs = new Set(['pointer','insert','key','wheel'])
const allowed = new Set([...commands,'capture',...inputs])
const viewer = new Set(['perception','pause','resume','status','capture','image',...inputs])
const token = randomUUID()
const viewerToken = randomUUID()
const session = randomUUID()
let archive, renderer, renderBrowser, stream, browser, server, file, registered = false, stopping = false

async function stop() {
  if (stopping) return
  stopping = true
  if (registered) await unlink(file).catch(() => {})
  try { archive?.close(true) } catch {}
  await stream?.close()
  server?.close()
  await renderBrowser?.close().catch(()=>{})
  await browser?.close().catch(() => {})
}

async function boot({ name, options }) {
  file = stateFile(name)
  const { headed, recordKeys, run, task, pluginPaths = [],traceFile,shotDir } = options
  let {shots=false,keepOpen=false}=options
  const plugins = await loadPlugins(pluginPaths)
  browser = await launch({ headed, recordKeys, plugins, studio: true })
  const plugin = combinePlugins(plugins)
  stream = createStream(() => browser.page,plugin)
  const html = await readFile(new URL('../studio/index.html', import.meta.url))
  const dir = join('.browser-kit', run || '_local')
  const imageDir=shotDir || dir
  const history = []
  const windows = new WeakMap()
  let nextWindow=1, journal=[]
  function windowId() {
    const page=browser.page
    if(!page)return
    if (!windows.has(page)) windows.set(page,nextWindow++)
    return windows.get(page)
  }
  async function save(event) {
    for(const side of ['before','after']) {
      const file=event[side]
      if(!file)continue
      const src=join(imageDir,file)
      if(side==='before' && (event.target?.box || event.point)){
        if (headed && !renderBrowser) {
          const {chromium}=await import('playwright')
          renderBrowser=await chromium.launch({headless:true,channel:'chrome'})
        }
        renderer ||= await (renderBrowser||browser.page.context().browser()).newPage()
        const r=event.target?.box
        const coords=event.point || {gx:r.x+r.width/2,gy:r.y+r.height/2}
        const jpg=await bakeHighlightOnJpeg(renderer,await readFile(src),{rect:r,coords,click:true})
        await writeFile(src,jpg)
      }
      const dest=join(archive.images,file)
      await link(src,dest).catch(()=>copyFile(src,dest))
    }
  }
  let paused = false, owner, pending, queue = Promise.resolve(), seq = 0
  const screenshot = () => browser.page.screenshot({type:'jpeg',quality:72,timeout:4000,mask:masks(browser.page,plugin)})

  async function capture(side) {
    await mkdir(imageDir, { recursive:true })
    const filename = session + '-' + seq + '-' + side + '.jpg'
    await writeFile(join(imageDir,filename), await screenshot(), { mode:0o600 })
    return filename
  }

  async function perform(c,event) {
    const page = browser.page
    if (inputs.has(c.cmd)) {
      if (!paused) throw Error('TAKEOVER_REQUIRED')
      if (c.cmd === 'pointer') {
        const {width,height} = page.viewportSize()
        if (!(c.x >= 0 && c.x < width && c.y >= 0 && c.y < height)) throw Error('INVALID_POINT')
        event.point={gx:c.x,gy:c.y}
        await page.mouse.click(c.x, c.y)
      }
      if (c.cmd === 'insert') await page.keyboard.insertText(c.value)
      if (c.cmd === 'wheel') await page.mouse.wheel(0, c.delta)
      if (c.cmd === 'key') {
        if (!['Enter','Backspace','Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(c.key)) throw Error('INVALID_KEY')
        await page.keyboard.press(c.key)
      }
      if (journal.length<100) journal.push({action:c.cmd,point:event.point,key:c.cmd==='key'?c.key:undefined})
      return { executed:true }
    }
    if (c.cmd === 'capture') return { image:await capture('manual') }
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
    if (c.cmd === 'perception') return {ok:true,...await browser.preview()}
    if(!fromViewer){
      if(typeof c.shots==='boolean')shots=c.shots
      if(typeof c.keepOpen==='boolean')keepOpen=c.keepOpen
    }
    if(c.cmd==='close' && keepOpen && !c.force)return {ok:true,closed:false,keptOpen:true}
    if (c.cmd === 'trace') return {ok:true,...await exportTrace(history,c)}
    if (c.cmd === 'status') return {ok:true,name,session,runId:archive.id,sid:archive.sid,paused,locked:!!owner && owner !== c.viewer,
      run,keepOpen,shots:!!shots,plugins:plugins.map(p=>p.name),history:history.slice(-150)}
    if (c.cmd === 'image') {
      if (!c.file || !history.some(e => [e.before,e.after].includes(c.file))) throw Error('UNKNOWN_IMAGE')
      return {ok:true,data:(await readFile(join(imageDir,c.file))).toString('base64')}
    }
    if (!allowed.has(c.cmd)) throw Error('UNKNOWN_COMMAND')
    if (!fromViewer && inputs.has(c.cmd)) throw Error('STUDIO_ONLY')
    if (fromViewer && (inputs.has(c.cmd) || ['pause','resume'].includes(c.cmd))) {
      if (typeof c.viewer !== 'string' || !c.viewer) throw Error('VIEWER_REQUIRED')
      if (owner && owner !== c.viewer) throw Error('TAKEN_OVER')
    }
    if (pending && !fromViewer && (writes.has(c.cmd) || ['eval','open','reload','tab-close','tab-new','tab-select'].includes(c.cmd))) {
      return {ok:false,executed:false,error:'HANDOFF_REQUIRES_SNAP',previousHandoff:pending}
    }
    const event = {session,windowId:windowId(),seq:++seq,cmd:c.cmd,at:new Date().toISOString(),source:fromViewer?'studio':'cli'}
    const auto = shots && (writes.has(c.cmd) || ['pointer','key','resume'].includes(c.cmd))
    if (auto) {
      const take=async()=>{event.before=await capture('before').catch(()=>null)}
      if (['click','dblclick','rightclick','fill','drag','upload','hover'].includes(c.cmd)) c.captureTarget=take
      else await take()
    }
    let result
    try { result = {ok:true,...await perform(c,event)} }
    catch (e) {
      const known = /^[A-Z_]+$/.test(e.message)
      result = {ok:false,...diagnose(e),executed:known && e.message!=='FILL_MISMATCH' ? false : null}
    }
    if (result.image) event.after = result.image
    else if (auto || (shots && (!result.ok || c.cmd === 'open'))) event.after = await capture('after').catch(() => null)
    if (event.before === null || event.after === null) result.warning = 'SCREENSHOT_FAILED'
    Object.assign(event,{ok:result.ok,error:result.error,executed:result.executed,counts:result.handoff?.counts})
    if (result.category) Object.assign(event,{category:result.category,hint:result.hint})
    event.afterWindowId=windowId()
    event.durationMs=Date.now()-Date.parse(event.at)
    if (fromViewer) stepMetadata(c,event)
    history.push(event)
    try { await save(event) } catch { result.warning='EVIDENCE_FAILED' }
    try {
      const doc=documentFor(history,session)
      archive.persist(doc)
      if (traceFile) await writeFile(traceFile,JSON.stringify(doc,null,2),{mode:0o600}).catch(()=>{result.warning='TRACE_FAILED'})
      if (c.cmd==='close') archive.close(false,!!c.finish)
    } catch { result.warning='ARCHIVE_FAILED' }
    if (c.cmd==='open') Object.assign(result,{runId:archive.id,sid:archive.sid})
    if (run || shots || c.cmd === 'capture') {
      try {
        await mkdir(dir,{recursive:true})
        await appendFile(join(dir,session+'.jsonl'),JSON.stringify(event)+'\n',{mode:0o600})
      } catch { result.warning = 'LOG_FAILED' }
    }
    if (result.ok && c.cmd === 'pause' && fromViewer) owner = c.viewer
    if (result.handoff) owner = undefined
    if (fromViewer && result.handoff) pending = result.handoff
    if (c.cmd === 'close') {
      const folder = join('.browser-kit','.traces')
      try {
        await mkdir(folder,{recursive:true})
        await writeFile(join(folder,name+'.json'),JSON.stringify(history),{mode:0o600})
      } catch { result.warning = 'TRACE_FAILED' }
    }
    if (!fromViewer && pending && c.cmd === 'snap' && result.ok) {
      result.previousHandoff = pending
      pending = undefined
    }
    return result
  }

  server = createServer(async (req,res) => {
    const host = '127.0.0.1:' + server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) return res.writeHead(403).end()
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
      const command = JSON.parse(body)
      if (fromViewer && !viewer.has(command.cmd)) return res.writeHead(403).end()
      const task = queue.then(() => dispatch(command,fromViewer))
      queue = task.catch(() => {})
      const result = await task
      if (result.closed) await stop()
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
    } catch (error) {
      res.end(JSON.stringify({ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'REQUEST_FAILED'}))
    }
  })
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const info = { pid:process.pid,port:server.address().port,token,viewerToken }
  await writeFile(file,JSON.stringify(info),{flag:'wx',mode:0o600})
  registered = true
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
