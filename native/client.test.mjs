import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {connect} from 'node:net'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {mkdir,readFile,writeFile,unlink,realpath} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fixture} from './harness.mjs'
import {projectKey} from '../lib/projects.js'
import {codeStamp} from '../lib/version.js'
import {serve} from '../benchmark/fixtures.mjs'

test('native version flags match the npm CLI',async t=>{
  const f=await fixture()
  t.after(()=>f.close())
  const expected=await f.run(false,['--version'],{global:true})
  assert.equal(expected.code,0)
  for(const option of ['--version','-v']){
    const actual=await f.run(true,[option],{global:true})
    assert.equal(actual.code,0)
    assert.equal(actual.stdout,expected.stdout)
  }
})

async function state(f){
  const projectId=projectKey(await realpath(f.cwd))
  return {projectId,file:join(f.env.BROWSER_KIT_HOME,'.sessions',projectId,f.name+'.json')}
}

test('native and JS use the same named session, parser, output and viewer restrictions',async t=>{
  const server=await serve()
  const f=await fixture()
  t.after(async()=>{server.close();await f.close()})
  const page=server.create('<input aria-label="Name"><button onclick="this.textContent=Number(this.textContent)+1">0</button>')
  const open=await f.run(true,['open',page.url,'--no-learning','--no-auto-shot'])
  assert.equal(open.code,0,open.stdout)
  assert.ok(open.ms<30000,'CLI output pipes must close before the daemon exits')
  const args=['snap','--limit=0','--compact']
  const js=await f.run(false,args)
  const native=await f.run(true,args,{profile:true})
  const profile=JSON.parse(native.stderr)
  assert.equal(profile.transport,'ipc')
  const http=await f.run(true,args,{profile:true,http:true})
  assert.equal(JSON.parse(http.stderr).transport,'http')
  assert.deepEqual(JSON.parse(http.stdout).lines,JSON.parse(js.stdout).lines)
  assert.ok(profile.identityUs>=0 && profile.entryUnixUs>0)
  assert.deepEqual(JSON.parse(native.stdout).lines,JSON.parse(js.stdout).lines)
  const [field,button]=JSON.parse((await f.run(true,['snap'])).stdout).controls
  assert.equal((await f.run(true,['fill',field.ref,'--quiet','--','--quiet 中文'])).stdout,'')
  assert.equal((await f.run(true,['click',button.ref])).code,0)
  const result=await f.run(false,['eval','document.querySelector("input").value+"|"+document.querySelector("button").textContent'])
  assert.match(result.stdout,/--quiet 中文\|1/)
  for(const bad of [['snap','--brief','--compact'],['fill',field.ref],['snap','--limit=-1','--quiet'],['bogus']]){
    const a=await f.run(false,bad),b=await f.run(true,bad)
    assert.equal(b.code,1)
    assert.deepEqual(JSON.parse(b.stdout),JSON.parse(a.stdout))
  }
  const {file}=await state(f)
  const info=JSON.parse(await readFile(file,'utf8'))
  const send=token=>fetch('http://127.0.0.1:'+info.port+'/api',{method:'POST',
    headers:{authorization:'Bearer '+token},body:JSON.stringify({cmd:'native-cli',instance:'other',argv:['click',button.ref]})})
  assert.equal((await send(info.viewerToken)).status,403)
  assert.equal((await (await send(info.token)).json()).error,'SESSION_CHANGED')
  assert.equal((await f.run(true,['close','--force'])).code,0)
  assert.equal(JSON.parse((await f.run(true,['snap'])).stdout).error,'SESSION_NOT_RUNNING')
})

test('persistent IPC checks credentials, keeps order, survives idle and never follows a replacement',{timeout:45000},async t=>{
  const f=await fixture()
  const page='data:text/html,'+encodeURIComponent('<input aria-label="X"><button onclick="this.textContent=Number(this.textContent)+1">0</button>')
  const open=()=>f.run(true,['open',page,'--no-learning','--no-auto-shot'])
  let pipe
  t.after(async()=>{try{await pipe?.close()}finally{await f.close()}})
  assert.equal((await open()).code,0)
  const {file}=await state(f)
  const s=JSON.parse(await readFile(file,'utf8'))
  const path=process.platform==='win32'?'\\\\.\\pipe\\browser-kit-'+s.nativeIpc:'/tmp/browser-kit-'+s.nativeIpc+'/cli.sock'
  for(const auth of [{token:s.viewerToken,instance:s.session},{token:s.token,instance:'replaced'}]){
    const socket=connect(path)
    const [id]=await once(socket,'data')
    assert.equal(id.toString().trim(),s.session)
    const closed=once(socket,'close')
    let replied=false
    socket.on('data',()=>{replied=true})
    socket.write(JSON.stringify(auth)+'\n')
    await closed
    assert.equal(replied,false)
  }
  pipe=f.pipe()
  await sleep(3300)
  assert.equal((await pipe.send(['status'])).session,s.session)
  const [field,button]=(await pipe.send(['snap'])).controls
  assert.equal((await pipe.send(['fill',field.ref,'--quiet','--','--quiet 中文'])).ok,true)
  assert.equal((await pipe.send('bad input')).error,'INVALID_ARGUMENTS')
  assert.equal((await pipe.send(['close'])).error,'INVALID_ARGUMENTS')
  assert.equal((await pipe.send(['snap','--brief','--compact'])).error,'INVALID_ARGUMENTS')
  assert.equal((await pipe.send(['click',button.ref])).ok,true)
  const check=await pipe.send(['eval','document.querySelector("input").value+"|"+document.querySelector("button").textContent'])
  assert.equal(check.result,'--quiet 中文|1')
  assert.equal((await f.run(true,['close','--force'])).code,0)
  assert.equal((await open()).code,0)
  assert.equal((await pipe.send(['click',button.ref])).error,'SESSION_UNAVAILABLE')
  assert.equal(await pipe.close(),1)
  pipe=f.pipe()
  assert.equal((await pipe.send(['eval','document.querySelector("button").textContent'])).result,'0')
  assert.equal(await pipe.close(),0)
  pipe=null
})

test('identity before credentials, no redirects or replay, preserve handoff checks',async t=>{
  const f=await fixture()
  const {projectId,file}=await state(f)
  const session=randomUUID(),token=randomUUID()
  let mode='redirect',posts=0,probes=0,leaked=false,waited=false
  const server=createServer(async(req,res)=>{
    if(req.url==='/identity'){
      probes++
      if(req.headers.authorization)leaked=true
      if(mode==='redirect')return res.writeHead(302,{Location:'/other'}).end()
      return res.end(mode==='wrong'?'other':session)
    }
    posts++
    if(req.url!=='/api' || req.headers.authorization!=='Bearer '+token)leaked=true
    let raw=''
    for await(const part of req)raw+=part
    const body=JSON.parse(raw)
    if(mode==='drop')return req.socket.destroy()
    if(mode==='redirect-post')return res.writeHead(307,{Location:'/other'}).end()
    if(mode==='chunked'){
      res.write('{"ok":true,')
      return res.end('"warnings":["test"]}')
    }
    if(body.cmd==='status')return res.end(JSON.stringify({ok:true,session,paused:false}))
    waited=body.waitedForHandoff===true
    res.end(JSON.stringify(waited?{ok:false,error:'HANDOFF_REQUIRES_SNAP'}:{ok:false,pausedByHuman:true,error:'PAUSED'}))
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(async()=>{
    server.close()
    await unlink(file)
    await f.close()
  })
  await mkdir(dirname(file),{recursive:true})
  await writeFile(file,JSON.stringify({projectId,pid:process.pid,port:server.address().port,session,token,viewerToken:randomUUID(),nativeCli:1,codeStamp:codeStamp()}))
  const click=async(...flags)=>JSON.parse((await f.run(true,['click','e1',...flags])).stdout).error
  for(mode of ['redirect','wrong'])assert.equal(await click(),'SESSION_IDENTITY_MISMATCH')
  assert.equal(posts,0)
  mode='drop'
  assert.equal(await click(),'SESSION_UNAVAILABLE')
  assert.equal(posts,1)
  mode='pause'
  assert.equal(await click('--no-wait'),'PAUSED')
  assert.equal(await click(),'HANDOFF_REQUIRES_SNAP')
  assert.equal(posts,5)
  assert.equal(probes,7)
  mode='redirect-post'
  assert.equal(await click(),'SESSION_UNAVAILABLE')
  assert.equal(posts,6)
  mode='chunked'
  const response=await f.run(true,['snap','--quiet'])
  assert.equal(response.code,0)
  assert.deepEqual(JSON.parse(response.stdout),{ok:true,warnings:['test']})
  assert.equal(posts,7)
  assert.ok(waited && !leaked)
})
