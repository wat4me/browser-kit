import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { named, sessions, stateFile, isStale } from '../lib/client.js'
import { codeStamp } from '../lib/version.js'

test('version tracks nested runtime content but ignores data and tests',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-version-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await mkdir(join(dir,'lib','nested'),{recursive:true})
  await mkdir(join(dir,'studio'))
  for(const file of ['index.js','cli.js','package.json','lib/nested/x.cjs','studio/index.html'])
    await writeFile(join(dir,file),'A')
  const original=codeStamp(dir)
  await writeFile(join(dir,'notes.log'),'hello')
  assert.equal(codeStamp(dir),original)
  await writeFile(join(dir,'lib/nested/x.cjs'),'B')
  const changed=codeStamp(dir)
  assert.notEqual(changed,original)
  await writeFile(join(dir,'studio/index.html'),'B')
  assert.notEqual(codeStamp(dir),changed)
})

test('session discovery is read-only and detects a reused port before sending credentials',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-list-')), initial=process.cwd()
  process.chdir(dir)
  t.after(async()=>{process.chdir(initial);await rm(dir,{recursive:true,force:true})})
  assert.deepEqual(await sessions(),[])
  await mkdir(resolve(stateFile('legacy'),'..'),{recursive:true})
  const info={pid:process.pid,token:'cli-secret',viewerToken:'studio-secret',port:31111}
  await writeFile(stateFile('legacy'),JSON.stringify(info))
  assert.equal(await isStale(stateFile('legacy'),info,async()=>Date.now()+5000),true)
  assert.equal(await isStale(stateFile('legacy'),info,async()=>Date.now()-5000),false)
  assert.equal(await isStale(stateFile('legacy'),info,async()=>{throw Error()}),false)
  await writeFile(stateFile('broken'),'{}')
  await writeFile(stateFile('wrong'),JSON.stringify({...info,session:'previous'}))
  await writeFile(stateFile('live'),JSON.stringify({...info,session:'actual',codeStamp:'older'}))
  const requests=[]
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push({url,options})
    if(url.endsWith('/identity'))return new Response('actual')
    return Response.json({ok:true,name:'live',session:'actual',paused:true,runId:'order',total:7,
      history:[{cmd:'click',target:'not-for-listing'}],codeStamp:'older'})
  })
  const list=await sessions()
  assert.deepEqual(list.map(s=>s.state),['unavailable','legacy','paused','unavailable'])
  assert.equal(list[2].codeChanged,true)
  assert.equal(list[3].error,'SESSION_IDENTITY_MISMATCH')
  assert.doesNotMatch(JSON.stringify(list),/secret|not-for-listing/)
  assert.equal(requests.filter(r=>r.options.method==='POST').length,1)
  requests.length=0
  await assert.rejects(named('wrong',{cmd:'close'}),/SESSION_IDENTITY_MISMATCH/)
  assert.equal(requests.length,1)
  assert.equal(requests[0].options.headers,undefined)
  assert.equal(JSON.parse(await readFile(stateFile('wrong'),'utf8')).session,'previous')
  assert.deepEqual((await named('live',{cmd:'status'})).warnings,['DAEMON_CODE_CHANGED'])
  t.mock.method(process,'kill',()=>{throw Object.assign(Error('restricted'),{code:'EPERM'})})
  requests.length=0
  assert.equal((await named('live',{cmd:'status'})).session,'actual')
  assert.equal(requests[0].options.headers,undefined)
  assert.equal((await sessions()).find(s=>s.name==='live').state,'paused')
  await assert.rejects(named('wrong',{cmd:'status'}),/SESSION_IDENTITY_MISMATCH/)
  await assert.rejects(named('legacy',{cmd:'status'}),{code:'EPERM'})
})
