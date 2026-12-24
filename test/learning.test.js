import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,readdir,readFile,writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { launch,definePlugin } from '../index.js'
import { mineControls } from '../lib/mine-controls.js'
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
