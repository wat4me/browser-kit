import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { named, stateFile, closeAll } from '../lib/client.js'

const cli=resolve('cli.js')
function run(status,...args){
  const r=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000})
  assert.equal(r.status,status,r.stderr+r.stdout)
  return JSON.parse(r.stdout)
}

test('global kill targets instances and only prunes confirmed stale records',{timeout:90000},async t=>{
  const cwd=process.cwd(),base=await mkdtemp(join(tmpdir(),'bk-kill-'))
  const dirs=[join(base,'a'),join(base,'b')]
  t.after(async()=>{
    for(const dir of dirs){
      process.chdir(dir)
      await closeAll(true)
    }
    process.chdir(cwd)
    await rm(base,{recursive:true,force:true,maxRetries:15})
  })
  for(const dir of dirs)await mkdir(dir)
  for(const dir of dirs){
    process.chdir(dir)
    await named('demo',{cmd:'open',url:'about:blank'},{shots:false,keepOpen:dir===dirs[1]})
  }
  const info=JSON.parse(await readFile(stateFile('demo'),'utf8'))
  const gone=stateFile('gone'),pid=spawnSync(process.execPath,['-e','']).pid
  await writeFile(gone,JSON.stringify({...info,pid,session:randomUUID()}))
  const uncertain=stateFile('uncertain')
  await writeFile(uncertain,JSON.stringify({...info,session:randomUUID()}))
  for(const args of [['snap'],['open','about:blank','--keep-open']]){
    const result=run(1,'-s=gone',...args)
    assert.equal(result.error,'SESSION_STALE')
    assert.equal(result.executed,null)
    assert.match(result.hint,/host shutdown/)
    assert.equal(JSON.parse(await readFile(gone,'utf8')).pid,pid)
  }
  process.chdir(base)
  const list=()=>run(0,'sessions').sessions
  const rows=list()
  assert.equal(rows.find(s=>s.name==='gone').state,'stale')
  assert.equal(rows.find(s=>s.name==='uncertain').state,'unavailable')
  const first=rows.find(s=>s.projectDir===dirs[0]).instance
  assert.notEqual(first,info.session)
  for(const args of [[],['--all'],['demo'],['--stale','--force'],['--all',first,'--force']])
    assert.equal(run(1,'kill',...args).error,'INVALID_ARGUMENTS')
  assert.equal(run(0,'kill','--stale','--dry-run').sessions.length,1)
  assert.equal(run(0,'kill','--stale').sessions.length,1)
  await assert.rejects(readFile(gone),{code:'ENOENT'})
  await readFile(uncertain)
  assert.equal(run(0,'kill','--stale').sessions.length,0)
  assert.equal(run(1,'kill',info.session).sessions[0].error,'KEEP_OPEN')
  assert.equal(run(0,'kill','--all','--dry-run').sessions.length,3)
  assert.equal(run(0,'kill',first).sessions[0].action,'close')
  assert.equal(run(1,'kill',first,'--force').error,'SESSION_CHANGED')
  assert.equal(list().find(s=>s.name==='demo').instance,info.session)
  const result=run(1,'kill','--all','--force')
  assert.equal(result.sessions.find(s=>s.name==='demo').ok,true)
  assert.equal(result.sessions.find(s=>s.name==='uncertain').ok,false)
  assert.deepEqual(list().map(s=>s.name),['uncertain'])
  await rm(uncertain)
  assert.deepEqual(run(0,'kill','--all','--force').sessions,[])
})
