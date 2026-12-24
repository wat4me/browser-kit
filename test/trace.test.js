import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from '../index.js'
import miner from '../lib/mine.cjs'
import { timeline } from '../studio/center-timeline.mjs'
import { documentFor } from '../lib/record.js'
import { markdown } from '../lib/trace.js'

test('inspect verifies candidates, prefers unique matches and tolerates invalid plugin CSS',async t=>{
  const b=await launch({plugins:[{name:'broken',buildLocator:()=> '['}]})
  t.after(()=>b.close())
  await b.page.setContent(`<button data-testid="save" hidden>Clone</button>
    <button data-testid="save" id="save">Save</button>
    <section id="editor"><button name="edit" id="react-123456">Edit</button></section>
    <button name="edit">Elsewhere</button><input type="password" id="private-id">`)
  const inspect=async ref=>(await b.send({cmd:'inspect',ref})).target
  const save=await inspect('Save')
  assert.equal(save.locator,'#save')
  assert.equal(save.pluginLocatorFailed,true)
  const copy=save.candidates.find(c=>c.locator.includes('data-testid'))
  assert.deepEqual([copy.matchCount,copy.visibleCount,copy.unique,copy.visibleUnique],[2,1,false,true])
  const scoped=await inspect('css:#editor button')
  assert.equal(scoped.source,'ancestor')
  assert.equal(scoped.locator,'#editor button[name="edit"]')
  assert.doesNotMatch(JSON.stringify(scoped),/react-123456/)
  const privateField=await inspect('css:input')
  assert.equal(privateField.redacted,true)
  assert.equal(privateField.candidates,undefined)
  await b.send({cmd:'click',ref:'Save'})
  const event=(await b.send({cmd:'trace'})).trace.at(-1)
  assert.equal(event.target.locator,'#save')
  assert.ok(event.warnings.includes('plugin-locator-failed'))
})

test('drag endpoints and actual scrolling survive export and execution center rendering',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent(`<button id="card">Card</button>
    <iframe id="board" name="board" srcdoc="<button id='bin'>Bin</button>"></iframe>
    <div style="height:75px;overflow:auto"><div style="height:375px"></div></div>`)
  const view=await b.send({cmd:'snap'})
  const ref=name=>view.controls.find(c=>c.label===name).ref
  await b.send({cmd:'drag',ref:ref('Card'),to:ref('Bin'),steps:5})
  const first=await b.send({cmd:'scroll',direction:'bottom'})
  assert.equal(first.scroll.surface,'container')
  assert.deepEqual([first.scroll.before,first.scroll.after],[0,300])
  assert.equal((await b.send({cmd:'scroll',direction:'bottom'})).scroll.moved,false)
  const {trace}=await b.send({cmd:'trace'})
  const drag=trace.find(e=>e.cmd==='drag')
  assert.equal(drag.target.locator,'#card')
  assert.equal(drag.to.locator,'#bin')
  assert.equal(drag.to.framePath[1].locator,'#board')
  assert.equal(drag.to.framePath[1].unique,true)
  const report=markdown(trace)
  assert.match(report,/From .*#card/)
  assert.match(report,/To .*#bin.*main > board/)
  assert.match(report,/0 → 300 px/)
  assert.match(report,/no movement/)
  const rows=timeline({sessions:[{sid:'s',name:'User',images:[],trace:documentFor(trace,'example')}]})
  assert.ok(rows.some(r=>r.name.includes('#card → #bin')))
  assert.ok(rows.some(r=>r.name.includes('未移动')))
})

test('mining distinguishes different drop destinations and reads previous traces',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-mine-drag-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const target=locator=>({locator,unique:true})
  for(const [i,id] of ['#left','#right'].entries()){
    const steps=[{action:'drag',[i?'from':'target']:target('#card'),to:target(id)},
      {action:'click',target:target('#save')}]
    await writeFile(join(dir,i+'.trace.json'),JSON.stringify({steps}))
  }
  const report=miner.mineTraces({dir,minSessions:1})
  assert.equal(report.strongEdges.length,2)
  assert.ok(report.strongEdges.every(e=>e.count===1))
  assert.match(markdown([{cmd:'click',at:'then',ok:true,target:target('#legacy')}]),/#legacy/)
})
