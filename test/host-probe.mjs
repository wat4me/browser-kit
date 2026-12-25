// Run each phase from the same disposable project. Never use the user's session registry.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

process.env.BROWSER_KIT_HOME=resolve('.probe-home')
const {named,stateFile}=await import('../lib/client.js')
const [phase]=process.argv.slice(2)
const name='host-probe'
const call=(cmd,extra={})=>named(name,{cmd,...extra})
const state=async()=>JSON.parse(await readFile(stateFile(name),'utf8'))
if(phase==='start'){
  const marker=randomUUID()
  await writeFile('probe.json',JSON.stringify({marker,pids:{host:process.ppid,launcher:process.pid}}),{flag:'wx'})
  const opened=await named(name,{cmd:'open',url:'about:blank'},{keepOpen:true,shots:false,noLearning:true})
  assert.ok(opened.ok)
  const info=await state()
  assert.equal((await call('eval',{js:'window.probe='+JSON.stringify(marker)})).result,marker)
  const pids={host:process.ppid,launcher:process.pid,daemon:info.pid}
  await writeFile('probe.json',JSON.stringify({marker,instance:info.session,pids}))
  if(process.platform==='win32'){
    const command='(Get-CimInstance Win32_Process -Filter "ParentProcessId='+info.pid+' AND Name=\'chrome.exe\'").ProcessId'
    try {
      pids.browser=Number(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],
        {windowsHide:true,encoding:'utf8',timeout:8000,stdio:['ignore','pipe','ignore']}).trim()) || null
    } catch { pids.browser=null }
  }
  await writeFile('probe.json',JSON.stringify({marker,instance:info.session,pids}))
  console.log(JSON.stringify(pids))
}else{
  const {marker,instance}=JSON.parse(await readFile('probe.json','utf8'))
  assert.equal((await state()).session,instance)
  if(phase==='stop'){
    assert.ok((await call('close',{force:true})).closed)
  }else{
    assert.equal(phase,'check')
    assert.equal((await call('status')).session,instance)
    assert.ok((await call('snap')).ok)
    assert.equal((await call('eval',{js:'window.probe'})).result,marker)
    const url=new URL((await call('show')).studio)
    const viewer=randomUUID()
    const studio=async cmd=>(await fetch(url.origin+'/api',{method:'POST',
      headers:{authorization:'Bearer '+url.hash.slice(1),'content-type':'application/json'},
      body:JSON.stringify({cmd,viewer})})).json()
    assert.ok((await studio('pause')).ok)
    try { assert.ok((await studio('status')).owned) }
    finally { assert.ok((await studio('resume')).ok) }
    console.log('Original instance, page state and Studio takeover verified')
  }
}
