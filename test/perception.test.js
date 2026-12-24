import test from 'node:test'
import assert from 'node:assert/strict'
import {launch} from '../index.js'

test('tables, dialog scope, live messages and non-mutating Studio inspection',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const url=new URL('../examples/workspace.html',import.meta.url).href
  const page=await b.send({cmd:'open',url})
  const rows=page.controls.filter(c=>c.label==='查看详情')
  assert.deepEqual(rows.map(c=>c.row),['PO-1042','PO-1041','PO-1040','PO-1039'])
  assert.equal(page.context[0].tables[0].rows,4)
  assert.equal(page.context[0].tables[0].columns.length,6)
  const preview=await b.preview()
  assert.ok(preview.controls.find(c=>c.ref===rows[0].ref).box.width>0)
  const dialog=await b.send({cmd:'click',ref:rows[0].ref})
  assert.match(dialog.context[0].dialogs[0],/PO-1042/)
  const approve=dialog.added.find(c=>c.label==='确认审批')
  assert.ok(approve.inDialog)
  const done=await b.send({cmd:'click',ref:approve.ref})
  assert.match(done.context[0].alerts[0],/审批完成/)
  assert.equal(done.context[0].tables[0].rows,3)
  await assert.rejects(b.send({cmd:'click',ref:rows[0].ref}),/STALE_REF/)
  await b.page.evaluate(()=>document.querySelector('[role=switch]').ariaChecked='true')
  const viewer=await b.preview()
  const brief=await b.send({cmd:'snap',brief:true})
  assert.equal(brief.context[0].tables[0].rows,3)
  assert.equal(brief.controls,undefined)
  await assert.rejects(b.send({cmd:'snap',brief:true,diff:true}),/INVALID_ARGUMENTS/)
  const change=await b.send({cmd:'snap',diff:true})
  assert.deepEqual(change.changed.map(c=>c.ref),[viewer.controls.find(c=>c.role==='switch').ref])
  assert.equal(change.changed[0].checked,true)
})

test('native, ARIA and class-based widgets, hidden controls and private content',async t=>{
  const b=await launch({plugins:[{name:'secret',privateSelectors:['.confidential']}]})
  t.after(()=>b.close())
  await b.page.setContent(`
    <h1>Team <span class="confidential">SECRET</span></h1>
    <div role="tree"><div role="treeitem" aria-expanded="false">Branch<div role="group"><div role="treeitem">Leaf</div></div></div></div>
    <div role="alert">Invalid <span data-private>SECRET</span></div>
    <div role="checkbox" aria-checked="mixed">Group</div>
    <div class="el-select__wrapper" aria-label="Scope"></div>
    <div class="ant-select-item-option ant-select-item-option-selected">Option</div>
    <div class="el-loading-mask">Busy</div>
    <button style="opacity:0">Invisible</button><div aria-hidden="true"><button>Ghost</button></div>
    <label id="label">Company</label><span id="hint">Required</span>
    <input aria-labelledby="label" aria-describedby="hint" required aria-invalid="true" value="SECRET">
    <input type=password value="SECRET"><button class="confidential">SECRET</button>
    <button style="position:absolute;top:300px;left:10px">Blocked</button>
    <div style="position:absolute;top:300px;left:0;width:200px;height:50px"></div>
    <button style="position:absolute;top:2000px">Far</button>
    <style>.el-select__wrapper{height:25px}</style>`)
  const snap=await b.send({cmd:'snap'})
  assert.doesNotMatch(JSON.stringify(snap),/SECRET|Invisible|Ghost/)
  const byLabel=label=>snap.controls.find(c=>c.label===label)
  assert.equal(byLabel('Branch').expanded,false)
  assert.equal(byLabel('Leaf').role,'treeitem')
  assert.equal(byLabel('Group').checked,'mixed')
  assert.equal(byLabel('Scope').role,'combobox')
  assert.equal(byLabel('Option').selected,true)
  assert.equal(byLabel('Company').description,'Required')
  assert.ok(byLabel('Company').invalid && byLabel('Company').required)
  assert.ok(byLabel('Blocked').obscured)
  assert.ok(byLabel('Far').offscreen)
  assert.deepEqual(snap.signals,['mask','alert'])
  assert.equal(snap.controls.filter(c=>c.sensitive).length,2)
  await b.page.evaluate(()=>document.querySelector('[role=treeitem]').ariaExpanded='true')
  assert.equal((await b.send({cmd:'snap',diff:true})).changed[0].expanded,true)
})

test('compact output keeps frame identity and switch changes without layout noise',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<iframe srcdoc="<button>One</button>"></iframe><iframe srcdoc="<button>Two</button>"></iframe>')
  const first=await b.send({cmd:'snap'})
  const frame=first.controls[1].frame
  assert.notEqual(first.controls[0].frame,frame)
  await b.page.locator('iframe').first().evaluate(el=>el.hidden=true)
  const {lines}=await b.send({cmd:'snap',compact:true,frame})
  assert.equal(lines.length,1)
  assert.match(lines[0],/Two/)
  await b.page.frames()[2].locator('button').evaluate(el=>el.disabled=true)
  const changed=await b.send({cmd:'snap',compact:true,frame,diff:true})
  assert.match(changed.lines[0],/^~ .*disabled/)
})
