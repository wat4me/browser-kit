import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,readdir,readFile,writeFile,utimes,mkdir } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { launch,definePlugin } from '../index.js'
import { mineControls, parseSince, pruneControls, controlsMarkdown } from '../lib/mine-controls.js'
import { named } from '../lib/client.js'

const cli=fileURLToPath(new URL('../cli.js',import.meta.url))
const run=async(cwd,...args)=>(await promisify(execFile)(process.execPath,[cli,...args],{cwd,windowsHide:true})).stdout
const fixture=(n)=>`<button id="first"><span>Keep</span></button><button id="second">Other</button>
  <div id="dynamic-${n}" class="custom-select item-${n} ${n===1?'is-active':'selected'}" style="cursor:pointer">
    <span class="value">CUSTOMER-${n}</span><i class="arrow"></i>
  </div><div data-private class="private-block">hidden</div><input type=password>
  <div class="widget">Hi</div><button id="bad" disabled>Bad</button>`

test('coverage separates omitted, recognized, private, disabled and missed controls',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-learning-'))
  const b=await launch({learning:{dir},plugins:[definePlugin({name:'widgets',selectors:['.widget']})]})
  t.after(async()=>{await b.close();await rm(dir,{recursive:true,force:true})})
  await b.page.setContent(fixture(1))
  await b.send({cmd:'snap',limit:1})
  const click=ref=>b.send({cmd:'click',ref:'css:'+ref})
  await click('#second')
  await click('#first span')
  await click('.widget')
  await click('.custom-select')
  await click('.custom-select')
  await click('.private-block')
  await b.send({cmd:'fill',ref:'css:input',value:'SECRET-VALUE'})
  await assert.rejects(click('#bad'),/DISABLED/)
  const report=await mineControls({dir})
  assert.equal(report.overview.reasons.omitted,1)
  assert.equal(report.overview.recognized,3)
  assert.equal(report.overview.missed,2)
  assert.equal(report.overview.failed,1)
  assert.equal(report.overview.reasons.disabled,1)
  assert.equal(report.candidates.length,0)
  const raw=await readFile(join(dir,(await readdir(dir))[0]),'utf8')
  assert.doesNotMatch(raw,/CUSTOMER|private-block|SECRET-VALUE|dynamic-1|password|Keep/)
  const trace=(await b.send({cmd:'trace'})).trace
  assert.equal(trace[1].recognition[0].reason,'omitted')
  await writeFile(join(dir,'copy.jsonl'),raw+'{broken')
  const again=await mineControls({dir,minSessions:1})
  assert.equal(again.candidates.length,1)
  assert.equal(again.overview.skipped,1)
  assert.equal(again.overview.duplicates,6)
})

test('new nodes, unlabeled controls, changed selector coverage and nonfatal sample failures',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-learning-state-'))
  const b=await launch({learning:{dir}})
  t.after(async()=>{await b.close();await rm(dir,{recursive:true,force:true})})
  await b.page.setContent('<button id="old">Old</button><input id="blank"><button id="d" disabled>Disabled</button>')
  const snap=await b.send({cmd:'snap'})
  await assert.rejects(b.send({cmd:'click',ref:snap.controls[2].ref}),/DISABLED/)
  await b.send({cmd:'fill',ref:snap.controls[1].ref,value:'custom-data'})
  await b.page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<button id="new">New</button>'))
  await b.send({cmd:'click',ref:'css:#new'})
  await b.page.evaluate(()=>{
    const old=document.querySelector('#old')
    old.remove()
    window.detached=old
  })
  await b.send({cmd:'snap'})
  await b.page.evaluate(()=>document.body.append(window.detached))
  await b.send({cmd:'click',ref:'css:#old'})
  const report=await mineControls({dir,minSessions:1})
  assert.equal(report.overview.reasons['not-observed'],2)
  assert.equal(report.overview.reasons.unlabeled,1)
  assert.equal(report.overview.reasons.disabled,1)
  assert.equal(report.candidates.length,0)
  await rm(dir,{recursive:true})
  await writeFile(dir,'not a directory')
  assert.equal((await b.send({cmd:'click',ref:'css:#new'})).executed,true)
  assert.ok((await b.send({cmd:'trace'})).trace.at(-1).warnings.includes('LEARNING_WRITE_FAILED'))
})

test('mine --controls combines independent named sessions with Studio clicks and normalized DOM',async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-control-cli-'))
  process.chdir(dir)
  t.after(async()=>{
    for(const name of ['a','b'])await named(name,{cmd:'close'}).catch(()=>{})
    process.chdir(cwd)
    await rm(dir,{recursive:true,force:true,maxRetries:15})
  })
  assert.equal(JSON.parse(await run(dir,'mine','--controls')).overview.samples,0)
  const disabled='data:text/html,'+encodeURIComponent(fixture(3))
  await run(dir,'-s=a','open',disabled,'--no-learning')
  await run(dir,'-s=a','click','css:.custom-select')
  await run(dir,'-s=a','close')
  assert.equal(JSON.parse(await run(dir,'mine','--controls')).overview.samples,0)
  for(const [name,n] of [['a',1],['b',2]]){
    await named(name,{cmd:'open',url:'data:text/html,'+encodeURIComponent(fixture(n))})
    if(name==='a'){
      const result=await named(name,{cmd:'click',ref:'css:.custom-select'})
      assert.equal(result.ok,true)
      assert.equal((await named(name,{cmd:'status'})).history.at(-1).recognition[0].reason,'not-discovered')
    }else{
      const studio=new URL((await named(name,{cmd:'show'})).studio)
      const api=async(cmd,params={})=>{
        const res=await fetch(studio.origin+'/api',{method:'POST',headers:{authorization:'Bearer '+studio.hash.slice(1)},
          body:JSON.stringify({viewer:'test',cmd,...params})})
        const data=await res.json()
        assert.equal(data.ok,true,JSON.stringify(data))
        return data
      }
      await api('pause')
      await api('perception')
      await api('pointer',{x:15,y:36})
      await api('resume')
    }
    await named(name,{cmd:'close'})
  }
  const report=JSON.parse(await run(dir,'mine','--controls'))
  assert.equal(report.overview.sessions,2,JSON.stringify(report))
  assert.equal(report.candidates.length,1,JSON.stringify(report))
  const c=report.candidates[0]
  assert.equal(c.missedSessions,2)
  assert.deepEqual(c.sources,{cli:1,studio:1})
  assert.equal(c.modes.pointer,1)
  assert.equal(c.modes.css,1)
  assert.equal(c.shape.children.length,2)
  assert.doesNotMatch(JSON.stringify(c),/CUSTOMER|dynamic-1|selected|is-active/)
  await run(dir,'mine','--controls','--md','--out=controls.md')
  assert.match(await readFile('controls.md','utf8'),/custom-select/)
  assert.equal(JSON.parse(await run(dir,'mine')).overview.traceCount,3)
})

test('incremental mining: parseSince, mtime/row window, resolvedLater, watermark and prune',async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-mine-inc-'))
  t.after(async()=>{
    process.chdir(cwd)
    await rm(dir,{recursive:true,force:true,maxRetries:15})
  })
  const now=Date.parse('2026-12-24T12:00:00.000Z')
  assert.equal(parseSince('7d',now),now-7*86400000)
  assert.equal(parseSince('24h',now),now-24*3600000)
  assert.equal(parseSince('30m',now),now-30*60000)
  assert.equal(parseSince('2026-12-20T00:00:00.000Z',now),Date.parse('2026-12-20T00:00:00.000Z'))
  assert.equal(parseSince(12345,now),12345)
  for(const bad of ['', '0d', '-1d', '7x', 'not-a-date', NaN])assert.throws(()=>parseSince(bad,now),/INVALID_SINCE/)

  const samplesDir=join(dir,'.browser-kit','.learning','samples')
  const tracesDir=join(dir,'.browser-kit','.history','R-1','S-1')
  const tracesDir2=join(dir,'.browser-kit','.history','R-2','S-2')
  await mkdir(samplesDir,{recursive:true})
  await mkdir(tracesDir,{recursive:true})
  await mkdir(tracesDir2,{recursive:true})
  const hashA='a'.repeat(24),hashB='b'.repeat(24)
  const makeRow=(session,seq,at,reason,extra={})=>JSON.stringify({
    version:1,session,seq,at,source:'cli',action:'click',ok:true,side:'target',mode:'css',reason,
    matched:reason==='recognized',structureHash:hashA,semanticHash:hashB,
    shape:{tag:'div',classes:['custom-btn']},semantic:{role:'',type:'',pointer:true,focusable:false,aria:[]},...extra
  })
  const oldTs='2026-11-01T00:00:00.000Z'
  const recentMissTs=new Date(Date.now()-2*3600000).toISOString()
  const newestRecTs=new Date(Date.now()-1800000).toISOString()

  // Old file skipped by mtime
  const oldFile=join(samplesDir,'old.jsonl')
  await writeFile(oldFile,makeRow('s-old',1,oldTs,'not-discovered')+'\n')
  const oldDate=new Date(Date.parse(oldTs))
  await utimes(oldFile,oldDate,oldDate)

  // Recent file with old row + recent missed row + newest recognized row
  await writeFile(join(samplesDir,'recent.jsonl'),[
    makeRow('s-mixed',1,oldTs,'not-discovered'),
    makeRow('s-recent',1,recentMissTs,'not-discovered'),
    makeRow('s-recent',2,newestRecTs,'recognized')
  ].join('\n')+'\n')

  const windowed=await mineControls({dir:samplesDir,minSessions:1,since:'1d'})
  assert.equal(windowed.overview.skippedFiles,1)
  assert.equal(windowed.overview.sessions,1)
  assert.equal(windowed.overview.missed,1)
  assert.equal(windowed.overview.recognized,1)
  assert.equal(windowed.candidates.length,1)
  assert.equal(windowed.candidates[0].resolvedLater,true)
  assert.match(controlsMarkdown(windowed),/较新样本中已识别/)

  const onlyUnresolved=await mineControls({dir:samplesDir,minSessions:1,since:'1d',unresolved:true})
  assert.equal(onlyUnresolved.candidates.length,0)

  // CLI watermark --mark & --since=last for controls
  process.chdir(dir)
  const firstControls=JSON.parse(await run(dir,'mine','--controls','--min-sessions=1','--mark'))
  assert.ok(firstControls.markedAt)
  const afterMarkControls=JSON.parse(await run(dir,'mine','--controls','--min-sessions=1','--since=last'))
  assert.equal(afterMarkControls.overview.samples,0)
  assert.equal(afterMarkControls.overview.skippedFiles,2)

  // Traces --since & --mark / --since=last
  const oldTrace=join(tracesDir,'session.trace.json')
  await writeFile(oldTrace,JSON.stringify({version:1,sessionId:'t-old',steps:[{action:'click',ts:oldTs,target:{locator:'#a'}}],events:[]}))
  await utimes(oldTrace,oldDate,oldDate)
  await writeFile(join(tracesDir2,'session.trace.json'),JSON.stringify({version:1,sessionId:'t-new',steps:[{action:'click',ts:recentMissTs,target:{locator:'#a'}}],events:[]}))
  const firstMine=JSON.parse(await run(dir,'mine','--min-sessions=1','--since=1d','--mark'))
  assert.equal(firstMine.overview.traceCount,1)
  assert.equal(firstMine.overview.skippedFiles,1)
  const afterMarkMine=JSON.parse(await run(dir,'mine','--min-sessions=1','--since=last'))
  assert.equal(afterMarkMine.overview.traceCount,0)

  // Prune deletes only old.jsonl
  const pruned=await pruneControls({dir:samplesDir,olderThan:'7d'})
  assert.equal(pruned.pruned,1)
  assert.equal(pruned.kept,1)
  assert.ok(pruned.bytesFreed>0)
  assert.deepEqual(await readdir(samplesDir),['recent.jsonl'])

  // Verify ruleStamp is written by ControlLearning
  const stampDir=await mkdtemp(join(tmpdir(),'kit-stamp-'))
  const b=await launch({learning:{dir:stampDir}})
  try {
    await b.page.setContent('<button id="x">X</button>')
    await b.send({cmd:'snap'})
    await b.send({cmd:'click',ref:'e1'})
    const saved=JSON.parse((await readFile(join(stampDir,(await readdir(stampDir))[0]),'utf8')).trim())
    assert.match(saved.ruleStamp,/^[0-9a-f]{24}$/)
  } finally {
    await b.close()
    await rm(stampDir,{recursive:true,force:true})
  }
})
