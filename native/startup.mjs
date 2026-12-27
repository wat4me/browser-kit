// One fresh process per sample, real project and token checks, no browser.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {mkdir,realpath,writeFile,unlink} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {projectKey} from '../lib/projects.js'
import {codeStamp} from '../lib/version.js'
import {fixture} from './harness.mjs'

const f=await fixture()
const projectId=projectKey(await realpath(f.cwd))
const file=join(f.env.BROWSER_KIT_HOME,'.sessions',projectId,f.name+'.json')
const session=randomUUID(),token=randomUUID()
const server=createServer(async(req,res)=>{
  if(req.url==='/identity' && !req.headers.authorization)return res.end(session)
  if(req.url!=='/api'||req.headers.authorization!=='Bearer '+token)return res.writeHead(403).end()
  let text=''
  for await(const chunk of req)text+=chunk
  const body=JSON.parse(text)
  res.end(JSON.stringify({ok:body.instance===session && body.argv?.[0]==='status'}))
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const clients=[{client:'current',samples:[]}]
if(process.argv[2])clients.push({client:'previous',binary:resolve(process.argv[2]),samples:[]})
try{
  await mkdir(dirname(file),{recursive:true})
  await writeFile(file,JSON.stringify({projectId,pid:process.pid,port:server.address().port,session,token,
    viewerToken:randomUUID(),nativeCli:1,codeStamp:codeStamp()}),{mode:0o600})
  for(let i=0;i<23;i++){
    for(const c of i%2?[...clients].reverse():clients){
      const r=await f.run(true,['status'],{binary:c.binary,profile:true})
      assert.equal(r.code,0,r.stdout)
      assert.equal(JSON.parse(r.stdout).ok,true)
      const {entryUnixUs,lookupUs:l,identityUs:v,commandUs:p}=JSON.parse(r.stderr)
      if(i>=2)c.samples.push({wall:r.ms,lookup:l/1000,identity:v/1000,command:p/1000,
        beforeMain:entryUnixUs==null?null:entryUnixUs/1000-r.startedAt,
        beforePost:(l+v)/1000,
        outside:r.ms-(l+v+p)/1000})
    }
  }
  console.table(clients.map(({client,samples})=>{
    const q=(k,p=.5)=>+samples.map(s=>s[k]).sort((a,b)=>a-b)[Math.ceil(samples.length*p)-1].toFixed(2)
    return {client,n:samples.length,p50Ms:q('wall'),p90Ms:q('wall',.9),lookupMs:q('lookup'),
      identityMs:q('identity'),commandMs:q('command'),outsideMs:q('outside'),
      beforeMainMs:samples[0].beforeMain==null?'—':q('beforeMain'),mainToPostMs:q('beforePost')}
  }))
}finally{
  server.close()
  await unlink(file).catch(()=>{})
  await f.close()
}
