import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../index.js'
import { navigateAndSettle, settle } from '../lib/runtime.js'
import { parseCommand } from '../lib/parse.js'
import { Lease, deleteStep } from '../lib/studio.js'
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('lease expires without transferring ownership or accepting stale input',()=>{
  let now=0
  const lease=new Lease(()=>now)
  lease.renew('one',true)
  now=70000
  lease.renew('one')
  now+=74000
  assert.throws(()=>lease.renew('two',true),/TAKEN_OVER/)
  now+=1000
  assert.throws(()=>lease.renew('one'),/TAKEOVER_REQUIRED/)
  lease.renew('two',true)
  lease.release()
  assert.equal(lease.owner,undefined)
})

test('failed deletion restores exact exported bytes and leaves memory unchanged',t=>{
  const dir=mkdtempSync(join(tmpdir(),'kit-edit-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const traceFile=join(dir,'extra.json')
  writeFileSync(traceFile,'{ "old":true }')
  const history=[{seq:1,at:'t',source:'cli',ok:true,cmd:'click'}]
  const archive={persist(){throw Error('archive failure')}}
  assert.throws(()=>deleteStep({history,archive,traceFile},1,'t'),/archive failure/)
  assert.equal(readFileSync(traceFile,'utf8'),'{ "old":true }')
  assert.equal(history.length,1)
})

test('quiet navigation can finish early while activity preserves the mask probe',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const page=b.page
  const listeners=page.listenerCount('request')
  await page.setContent('<button>Ready</button>')
  const start=performance.now()
  await settle(page,'[aria-busy=true]',{probe:3000,canFinishEarly:()=>true})
  assert.ok(performance.now()-start<2500,'idle page waited for the long fallback')
  await page.route('https://fixture.test/**',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/data')return route.fulfill({body:'ok'})
    const activity=path==='/request' ? 'fetch("/data")' :
      'setTimeout(()=>document.body.className="changing",60)'
    return route.fulfill({contentType:'text/html',body:`<button>Pending</button>
      <script>${activity};
      setTimeout(()=>document.body.ariaBusy='true',220)
      setTimeout(()=>{document.body.ariaBusy='false';document.querySelector('button').textContent='Done'},420)
      </script>`})
  })
  for(const path of ['request','mutation']){
    const result=await b.send({cmd:'open',url:'https://fixture.test/'+path})
    assert.equal(result.controls[0].label,'Done')
    assert.equal(page.listenerCount('request'),listeners)
  }
  await assert.rejects(navigateAndSettle(page,'body',async()=>{throw Error('failed')},true),/failed/)
  assert.equal(page.listenerCount('request'),listeners)
})

test('delayed loading and popup, nested scroll, crash recovery without replay',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const page=b.page
  await page.setContent(`<button onclick="setTimeout(()=>document.body.ariaBusy='true',70);
    setTimeout(()=>{document.body.ariaBusy='false';this.textContent='Done'},480)">Start</button>
    <button onclick="setTimeout(()=>window.open(),150)">New</button>
    <iframe srcdoc="<div style='height:65px;overflow:auto'><div style='height:1200px'></div></div>"></iframe>`)
  await b.send({cmd:'snap'})
  const result=await b.send({cmd:'click',ref:'Start'})
  assert.ok(result.added.some(c=>c.label==='Done'))
  await b.send({cmd:'scroll'})
  assert.ok(await page.frames()[1].evaluate(()=>document.querySelector('div').scrollTop>0))
  await b.send({cmd:'click',ref:'New'})
  assert.notEqual(b.page,page)
  b.page.emit('crash',b.page)
  await assert.rejects(b.send({cmd:'click',ref:'New'}),/PAGE_CRASHED/)
  assert.equal(b.page.url(),'about:blank')
  assert.equal((await b.send({cmd:'snap'})).controls.length,0)
})

test('ranked projection tracks entering and leaving refs and resets across scopes',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<button>A</button><button>B</button><iframe name="sub" srcdoc="<button>C</button>"></iframe><div role="dialog"><button>D</button></div>')
  const snap=(...args)=>b.send(parseCommand(['snap','--diff',...args]))
  const first=await snap('--limit=1')
  assert.equal(first.controls[0].label,'D')
  assert.equal(first.omitted,3)
  await b.preview()
  await b.page.locator('div').evaluate(el=>el.removeAttribute('role'))
  const diff=await snap('--limit=1')
  assert.deepEqual(diff.removed,[first.controls[0].ref])
  assert.equal(diff.added[0].label,'A')
  assert.equal((await snap('--limit=0')).controls.length,4)
  assert.equal((await snap('--frame=sub')).controls.length,1)
  assert.equal((await snap()).controls.length,4)
  await b.page.reload()
  assert.deepEqual((await snap()).controls,[])
})

test('plugin initializes pages, annotates controls, resolves actions and supplies verified locator',async t=>{
  const calls=[]
  const plugin={
    name:'demo',
    setupContext:()=>{calls.push('context')},
    setupPage:()=>{calls.push('page')},
    describeControl:()=>({description:'custom'}),
    resolveLabel:({control})=>control.label==='Save'?'Submit':null,
    resolveRole:()=> 'command',
    rankControl:({control})=>control.label==='Submit'?300:0,
    summarizeFrame:({frame})=>frame.name()||'root',
    resolveTarget:({target})=>target==='@save'?'[data-job]':null,
    buildLocator:()=> '[data-job]',
    waitForReady:({cmd})=>{calls.push(cmd)}
  }
  const b=await launch({plugins:[plugin]})
  t.after(()=>b.close())
  await b.page.setContent('<button>Other</button><button data-job>Save</button><input type=password>')
  const snap=await b.send({cmd:'snap'})
  assert.equal(snap.context[0].plugins.demo,'root')
  const [first,,secret]=snap.controls
  assert.deepEqual([first.label,first.description,first.role],['Submit','custom','command'])
  assert.equal(secret.description,undefined)
  await b.send({cmd:'click',ref:'@save'})
  assert.equal((await b.send({cmd:'trace'})).trace.at(-1).target.locator,'[data-job]')
  await b.send({cmd:'tab-new'})
  assert.deepEqual(calls,['context','page','click','page','tab-new'])
})
