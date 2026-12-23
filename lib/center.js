import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { named } from './client.js'
import runs from './runs.cjs'
import history from './run-api.cjs'

// A separate loopback-only capability for history. Never expose the CLI token.
export async function center(port=0) {
  const base='/'+randomUUID()+'/'
  const server=createServer(async(req,res)=>{
    const host='127.0.0.1:'+server.address().port
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Frame-Options','DENY')
    if(req.headers.host!==host || !req.url.startsWith(base) ||
      (req.headers.origin && req.headers.origin!=='http://'+host)) return res.writeHead(403).end()
    try {
      const url=new URL(req.url,'http://'+host)
      if(!url.pathname.startsWith(base))return res.writeHead(403).end()
      const route=url.pathname.slice(base.length)
      if(route.startsWith('api/runs')){
        url.pathname='/'+route
        return history(req,res,url)
      }
      if(req.method!=='GET')return res.writeHead(405).end()
      if(!route && url.searchParams.has('studio')){
        const active=runs.list().flatMap(r=>r.sessions.filter(s=>s.active))
        const name=url.searchParams.get('session')
        if(name){
          if(!active.some(s=>s.name===name))return res.writeHead(404).end('Session closed')
          const {studio}=await named(name,{cmd:'show'})
          return res.writeHead(302,{Location:studio}).end()
        }
        const links=active.filter(s=>/^[\w-]+$/.test(s.name)).map(s=>'<p><a href="./?studio=1&session='+s.name+'">'+s.name+'</a></p>')
        return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<title>Browser Kit</title><a href="./">执行中心</a><h2>实时会话</h2>'+ (links.join('')||'当前没有运行中的会话'))
      }
      if(route && !/^studio\/(?:brand\.css|center(?:-[a-z]+)?\.(?:css|mjs))$/.test(route))return res.writeHead(404).end()
      const file=route||'studio/center.html'
      const mime=file.endsWith('.css')?'text/css':file.endsWith('.mjs')?'text/javascript':'text/html'
      const buf=await readFile(new URL('../'+file,import.meta.url))
      res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'}).end(buf)
    }catch{res.writeHead(404).end('Not available')}
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:'+server.address().port+base,close:()=>server.close()}
}
