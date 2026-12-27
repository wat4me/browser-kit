import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, diagnose } from '../index.js'
import { parseCommand } from '../lib/parse.js'
import { TypingGroup } from '../lib/studio.js'

test('CDP mouse, drag and keyboard operate on the intended frame',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const send=(...args)=>b.send(parseCommand([...args,'--input=cdp']))
  await b.page.setContent(`<iframe style="margin:60px" srcdoc="<input value='old'><button>Go</button>"></iframe>
    <button id="a">A</button><button id="b">B</button>`)
  const f=b.page.frames()[1]
  await f.evaluate(()=>{
    window.events=[]
    for(const type of ['click','dblclick','contextmenu','keydown','mouseover'])
      document.addEventListener(type,e=>{events.push(e.key||type);if(type==='contextmenu')e.preventDefault()})
  })
  const snap=await b.send({cmd:'snap'})
  const field=snap.controls.find(c=>c.role==='textbox').ref
  await send('fill',field,'测试')
  await send('type','!')
  await send('press','ArrowLeft')
  assert.equal(await f.locator('input').inputValue(),'测试!')
  assert.equal(await f.locator('input').evaluate(el=>el.selectionStart),2)
  await send('hover','Go')
  await send('dblclick','Go')
  await send('rightclick','Go')
  const events=await f.evaluate(()=>window.events)
  for(const e of ['dblclick','contextmenu','mouseover','ArrowLeft'])assert.ok(events.includes(e),e)
  await b.page.evaluate(()=>document.addEventListener('mouseup',e=>window.drop=e.target.id))
  await send('drag','A','B','5')
  assert.equal(await b.page.evaluate(()=>window.drop),'b')
  assert.equal((await b.send({cmd:'trace'})).trace.at(-1).params.input,'cdp')
  assert.throws(()=>parseCommand(['click','A','--input=other']))
})

test('both input strategies stop double clicks on recycled rows and report uncertainty',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  for(const input of [undefined,'playwright','cdp'])for(const target of ['ref','css:button','Save']){
    await b.page.setContent(`<div data-row-key="first"><button onclick="
      window.hits.push(this.parentNode.dataset.rowKey)
      this.parentNode.dataset.rowKey='second'">Save</button></div>`)
    await b.page.evaluate(()=>window.hits=[])
    const ref=(await b.send({cmd:'snap'})).controls[0].ref
    await assert.rejects(b.send({cmd:'dblclick',input,ref:target==='ref'?ref:target}),error=>{
      assert.equal(error.message,'DOUBLE_CLICK_UNCERTAIN')
      assert.equal(diagnose(error).executed,null)
      return true
    })
    assert.deepEqual(await b.page.evaluate(()=>window.hits),['first'])
  }
})

test('Playwright double click preserves event counts and stops on replacement or movement',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  for(const change of ['none','replace','move']){
    await b.page.setContent('<button>Save</button>')
    await b.page.evaluate(change=>{
      window.hits=[]
      document.onclick=e=>{
        hits.push(e.detail)
        if(change==='replace')e.target.replaceWith(e.target.cloneNode(true))
        if(change==='move')e.target.style.marginLeft='100px'
      }
      document.ondblclick=()=>hits.push('double')
    },change)
    const task=b.send({cmd:'dblclick',ref:'css:button'})
    if(change==='none')await task
    else await assert.rejects(task,/DOUBLE_CLICK_UNCERTAIN/)
    assert.deepEqual(await b.page.evaluate(()=>hits),change==='none'?[1,2,'double']:[1])
  }
})

test('CDP rechecks the record binding after mouse movement',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent(`<div data-row-key="first"><button
    onmouseenter="this.parentNode.dataset.rowKey='second'"
    onclick="window.submitted=true">Submit</button></div>`)
  const {controls:[button]}=await b.send({cmd:'snap'})
  await assert.rejects(b.send({cmd:'click',input:'cdp',ref:button.ref}),/STALE_REF/)
  assert.equal(await b.page.evaluate(()=>window.submitted),undefined)
})

test('target checks and inspector reject stale, blocked, read-only and unowned actions',async t=>{
  const b=await launch({studio:true})
  t.after(()=>b.close())
  await b.page.setContent(`<div data-row-key="1"><button onclick="window.hit=true">Pay</button></div>
    <input readonly><input id="field"><div id="shield" style="position:fixed;inset:0"></div>`)
  await assert.rejects(b.send({cmd:'click',ref:'Pay',input:'cdp'}),e=>diagnose(e).category==='click-blocked')
  await b.page.locator('#shield').evaluate(el=>el.remove())
  await assert.rejects(b.send({cmd:'fill',ref:'css:[readonly]',value:'a'}),/READ_ONLY/)
  await assert.rejects(b.inspectorAction({id:'v1',action:'click'},{}),/TAKEOVER_REQUIRED/)
  await b.send({cmd:'pause'})
  const [pay,,field]=(await b.preview()).controls
  await b.page.locator('div').evaluate(el=>el.dataset.rowKey='2')
  await assert.rejects(b.inspectorAction({id:pay.temporary,action:'click'},{}),/STALE_REF/)
  assert.equal(await b.page.evaluate(()=>window.hit),undefined)
  const record={}
  await b.inspectorAction({id:field.temporary,action:'fill',value:'hello'},record)
  assert.equal(record.target.locator,'#field')
  assert.equal(await b.page.locator('#field').inputValue(),'hello')
  await b.send({cmd:'resume'})
  await assert.rejects(b.inspectorAction({id:field.temporary,action:'click'},{}),/TAKEOVER_REQUIRED/)
})

test('only adjacent inserts from the same viewer and focused element can merge',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<input><input>')
  const group=new TypingGroup(),event={}
  await b.page.locator('input').first().focus()
  assert.equal(await group.start(b.page,'a'),null)
  group.finish(event)
  assert.equal(await group.start(b.page,'a',event),event)
  group.finish(event)
  await b.page.locator('input').last().focus()
  assert.equal(await group.start(b.page,'a',event),null)
  group.finish(event)
  assert.equal(await group.start(b.page,'b',event),null)
})
