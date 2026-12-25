import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, diagnose } from '../index.js'
import { parseCommand } from '../lib/parse.js'

test('Enter opens a late background tab without changing focus or repeating the search',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const original=b.page
  await original.setContent(`<input onkeydown="if(event.key==='Enter'){
    window.submits=(window.submits||0)+1
    setTimeout(()=>window.open('about:blank','_blank','noopener'),1100)
  }">`)
  await original.focus('input')
  await b.send({cmd:'press',key:'Enter'})
  const result=await b.send(parseCommand(['tab-list','--timeout=4000']))
  assert.deepEqual(result.tabs.map(p=>[p.active,p.added]),[[true,false],[false,true]])
  assert.equal(b.page,original)
  assert.equal(await original.evaluate(()=>window.submits),1)
  assert.deepEqual((await b.send({cmd:'snap'})).newTabs,[1])
  await assert.rejects(b.send({cmd:'wait-for',ref:'Result',timeout:100}),e=>{
    assert.deepEqual(diagnose(e).newTabs,[1])
    assert.match(diagnose(e).hint,/tab-list/)
    return true
  })
  await b.send({cmd:'tab-select',index:1})
  assert.equal((await b.send({cmd:'snap'})).newTabs,undefined)
})

test('a separate background page is listed without activating it',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const source=b.page
  await source.setContent('<button>Submit</button>')
  await b.send({cmd:'click',ref:'Submit'})
  const other=await source.context().newPage()
  const list=await b.send({cmd:'tab-list'})
  assert.deepEqual(list.tabs.map(p=>[p.active,p.added]),[[true,false],[false,true]])
  assert.equal(b.page,source)
  await other.close()
  assert.equal((await b.send({cmd:'snap'})).newTabs,undefined)
})

test('immediate popup stays discoverable, same-page navigation is not a new tab',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const original=b.page
  await original.setContent(`<button onclick="window.open()">New</button><a href="#there">Jump</a>`)
  const result=await b.send({cmd:'click',ref:'New'})
  assert.deepEqual(result.newTabs,[1])
  assert.notEqual(b.page,original)
  await b.send({cmd:'tab-select',index:0})
  await b.send({cmd:'click',ref:'Jump'})
  const list=await b.send({cmd:'tab-list',timeout:100})
  assert.equal(list.timedOut,true)
  assert.equal(list.tabs.some(p=>p.added),false)
  assert.equal(b.page,original)
  assert.match(original.url(),/#there$/)
})
