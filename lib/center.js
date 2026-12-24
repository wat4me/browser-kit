import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, unlink, link, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { sessions, liveAction } from './client.js'
import { userHome, projects, projectFor, registerProject } from './projects.js'
import runs from './runs.cjs'
import history from './run-api.cjs'

// A separate loopback-only capability for history. Never expose the CLI token.
export async function center(port=0) {
  await registerProject()
  const identity=randomUUID()
  const base='/'+randomUUID()+'/'
  const server=createServer(async(req,res)=>{
    const host='127.0.0.1:'+server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    if(req.headers.host===host && req.method==='GET' && req.url==='/identity')return res.end(identity)
    if(req.headers.host!==host || !req.url.startsWith(base) ||
      (req.headers.origin && req.headers.origin!=='http://'+host)) return res.writeHead(403).end()
    try {
      const url=new URL(req.url,'http://'+host)
      if(!url.pathname.startsWith(base))return res.writeHead(403).end()
      const route=url.pathname.slice(base.length)
      const projectId=url.searchParams.get('project')
      if(route.startsWith('api/runs')){
        url.pathname='/'+route
        if(route==='api/runs' && req.method==='GET' && !url.searchParams.has('id') && projectId===null){
          const list=(await projects()).flatMap(project=>{
            try { return runs.forProject(project.projectDir).list().map(run=>({...run,...project})) }
            catch { return [] }
          }).sort((a,b)=>b.updated-a.updated)
          return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(list))
        }
        const project=await projectFor(projectId)
        return history(req,res,url,runs.forProject(project.projectDir))
      }
      if(route==='api/live' && req.method==='GET'){
        const list=await sessions({live:true})
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(list))
      }
      if(route==='api/live/preview' && req.method==='GET'){
        const data=await liveAction(url.searchParams.get('name'),url.searchParams.get('instance'),'preview')
        return res.writeHead(200,{'Content-Type':'image/jpeg'}).end(data)
      }
      if(route==='api/live' && req.method==='POST'){
        if(req.headers['content-type']!=='application/json')return res.writeHead(415).end()
        let body=''
        for await(const chunk of req){
          body+=chunk
          if(body.length>1024)return res.writeHead(413).end()
        }
        const {action,name,instance,force}=JSON.parse(body)
        if(!['clean','close'].includes(action))return res.writeHead(400).end()
        try { await liveAction(name,instance,action,force) }
        catch { return res.writeHead(409).end() }
        return res.writeHead(204).end()
      }
      if(req.method!=='GET')return res.writeHead(405).end()
      if(!route && url.searchParams.has('studio') && url.searchParams.has('session')){
        const instance=url.searchParams.get('instance')
        const name=url.searchParams.get('session')
        if(instance)return res.writeHead(302,{Location:await liveAction(name,instance,'show')}).end()
        const targets=(await sessions({live:true})).filter(s=>s.name===name && s.instance &&
          (!projectId || s.projectId===projectId) && s.runId===url.searchParams.get('fromRun'))
        if(targets.length!==1)return res.writeHead(404).end('Session closed')
        const studio=await liveAction(name,targets[0].instance,'show')
        return res.writeHead(302,{Location:studio}).end()
      }
      if(route && !/^studio\/(?:logo\.svg|brand\.css|center(?:-[a-z0-9]+)?\.(?:css|mjs))$/.test(route))return res.writeHead(404).end()
      const file=route||'studio/center.html'
      const mime=file.endsWith('.svg')?'image/svg+xml':file.endsWith('.css')?'text/css':file.endsWith('.mjs')?'text/javascript':'text/html'
      const buf=await readFile(new URL('../'+file,import.meta.url))
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'}).end(buf)
    }catch{res.writeHead(404).end('Not available')}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port+base,identity,close:()=>server.close()}
}

// Publish a single center for this user, independent of the caller's directory.
export async function singleCenter(port=0) {
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('INVALID_PORT')
  await registerProject()
  const dir=userHome
  const file=resolve(dir,'.global-center.json')
  const id=randomUUID(), temp=file+'.'+id+'.starting', published=file+'.'+id
  const read=async()=>JSON.parse(await readFile(file,'utf8'))
  const release=async owner=>{
    if((await read().catch(()=>null))?.id===owner)await unlink(file).catch(()=>{})
  }
  await writeFile(temp,JSON.stringify({pid:process.pid,id}),{flag:'wx',mode:0o600})
  try {
    for(let i=0;i<100;i++){
      try { await link(temp,file) }
      catch(error) {
        if(error.code!=='EEXIST')throw error
        const existing=await read().catch(e=>{if(e.code!=='ENOENT')throw e})
        if(!existing)continue
        if(!Number.isSafeInteger(existing.pid)||existing.pid<1||!/^[a-f0-9-]{36}$/.test(existing.id))throw Error('INVALID_CENTER_STATE')
        try { process.kill(existing.pid,0) }
        catch(e){
          if(e.code!=='ESRCH')throw e
          await release(existing.id)
          await unlink(file+'.'+existing.id).catch(()=>{})
          continue
        }
        const ready=await readFile(file+'.'+existing.id,'utf8').catch(()=>null)
        if(!ready){await delay(50);continue}
        const {url,identity}=JSON.parse(ready)
        if(!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]{36}\/$/.test(url))throw Error('INVALID_CENTER_STATE')
        const probe=await fetch(new URL('/identity',url),{redirect:'error',signal:AbortSignal.timeout(2000)})
        if(!probe.ok || await probe.text()!==identity) throw Error('CENTER_UNAVAILABLE')
        return {url,reused:true,close:()=>{}}
      }
      let app
      try {
        app=await center(port)
        await writeFile(temp+'.ready',JSON.stringify({url:app.url,identity:app.identity}),{mode:0o600,flag:'wx'})
        await rename(temp+'.ready',published)
        return {url:app.url,reused:false,close:async()=>{
          app.close()
          await release(id)
          await unlink(published).catch(()=>{})
        }}
      }catch(error){app?.close();await release(id);throw error}
    }
    throw Error('CENTER_BUSY')
  } finally {
    await unlink(temp).catch(()=>{})
    await unlink(temp+'.ready').catch(()=>{})
  }
}
