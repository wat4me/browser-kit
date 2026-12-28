import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from '../index.js'
import { timelinePage } from '../lib/studio.js'
import { createStream } from '../lib/stream.js'
import { EventEmitter } from 'node:events'

test('only a current masked stream capture can be reused as before evidence',async t=>{
  const page=new EventEmitter(), channel=new EventEmitter(), viewer=new EventEmitter()
  let n=0
  Object.assign(channel,{send:async()=>{},detach:async()=>{}})
  Object.assign(page,{
    isClosed:()=>false,url:()=>'/test',context:()=>({newCDPSession:async()=>channel}),
    frames:()=>[{locator:()=>({count:async()=>1})}],evaluate:async()=>true,
    screenshot:async options=>{
      assert.equal(options.mask.length,1)
      return Buffer.from('safe'+(++n))
    }
  })
  Object.assign(viewer,{writeHead(){},flushHeaders(){},write(){viewer.emit('sent')},end(){}})
  const stream=createStream(()=>page,{privateSelectors:[]})
  t.after(()=>stream.close())
  const sent=new Promise(resolve=>viewer.once('sent',resolve))
  stream.subscribe(viewer)
  await sent
  assert.equal(String(await stream.capture(true)),'safe1')
  channel.emit('Page.screencastFrame',{data:'raw',sessionId:1})
  assert.equal(String(await stream.capture(true)),'safe2')
  page.emit('framenavigated')
  assert.equal(String(await stream.capture(true)),'safe3')
  assert.equal(String(await stream.capture()),'safe4')
})

test('record-only repaint signals invalidate shots and never reach a Studio viewer',{timeout:5000},async t=>{
  const page=new EventEmitter(), viewer=new EventEmitter()
  const producers=[],starts=[]
  const sent=Promise.withResolvers()
  let captures=0
  Object.assign(page,{
    isClosed:()=>false,url:()=>'/test',
    context:()=>({newCDPSession:async()=>{
      const producer=new EventEmitter()
      producers.push(producer)
      producer.detach=async()=>{}
      producer.send=async (cmd,options)=>{
        if(cmd!=='Page.startScreencast')return
        starts.push(options)
        producer.emit('Page.screencastFrame',{sessionId:1,data:options.maxWidth?'tiny':'full'})
      }
      return producer
    }}),
    frames:()=>[{locator:()=>({count:async()=>0})}],evaluate:async()=>true,
    screenshot:async()=>Buffer.from('masked'+(++captures))
  })
  const stream=createStream(()=>page,{privateSelectors:[]})
  t.after(()=>stream.close())
  stream.record(true)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(starts[0].everyNthFrame,1)
  assert.equal(starts[0].maxWidth,64)
  assert.equal(String(await stream.capture()),'masked1')
  producers[0].emit('Page.screencastFrame',{sessionId:2,data:'tiny'})
  assert.equal(String(await stream.capture(true)),'masked2')
  Object.assign(viewer,{writeHead(){},flushHeaders(){},write(data){sent.resolve(JSON.parse(data))},end(){}})
  stream.subscribe(viewer)
  assert.deepEqual(await sent.promise,{data:'full',mode:'cdp'})
  assert.equal(starts[1].maxWidth,undefined)
})

test('Studio shares masked evidence in flight, but fresh evidence never reuses a viewer frame',{timeout:5000},async t=>{
  const page=new EventEmitter(),channel=new EventEmitter(),viewer=new EventEmitter()
  const started=Promise.withResolvers(),shared=Promise.withResolvers(),sent=Promise.withResolvers()
  let captures=0
  Object.assign(channel,{send:async()=>{},detach:async()=>{}})
  Object.assign(page,{
    isClosed:()=>false,url:()=>'/masked',context:()=>({newCDPSession:async()=>channel}),
    frames:()=>[{locator:()=>({count:async()=>{started.resolve();return 1}})}],
    screenshot:async options=>{
      assert.equal(options.mask.length,1)
      if(++captures===1)return shared.promise
      return Buffer.from('new')
    }
  })
  Object.assign(viewer,{writeHead(){},flushHeaders(){},write(data){sent.resolve(JSON.parse(data))},end(){}})
  const stream=createStream(()=>page,{privateSelectors:[]})
  t.after(()=>stream.close())
  stream.subscribe(viewer)
  await started.promise
  const capture=stream.capture()
  await new Promise(resolve=>setImmediate(resolve))
  shared.resolve(Buffer.from('safe'))
  assert.equal(String(await capture),'safe')
  assert.equal(Buffer.from((await sent.promise).data,'base64').toString(),'safe')
  assert.equal(captures,1)
  assert.equal(String(await stream.capture()),'new')
  assert.equal(captures,2)
})

test('navigation of an existing frame invalidates both actions and waits',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<iframe name="child" srcdoc="<button id=go>Save</button>"></iframe>')
  const ref=(await b.send({cmd:'snap'})).controls[0].ref
  await b.page.frame({name:'child'}).goto('about:blank')
  await assert.rejects(b.send({cmd:'wait-for',ref,state:'hidden',timeout:300}),/FRAME_NAVIGATED/)
  await assert.rejects(b.send({cmd:'click',ref}),/FRAME_NAVIGATED/)
})

test('timeline cursors combine older pages and new events, resetting on edits',()=>{
  const history=[1,2,3,4,5]
  const first=timelinePage(history,0,2)
  assert.deepEqual(first.history,[4,5])
  assert.deepEqual(timelinePage(history,0,2,first.cursor).history,[])
  history.push(6)
  const delta=timelinePage(history,0,2,first.cursor,true)
  assert.deepEqual(delta.earlier,[2,3])
  assert.deepEqual(delta.history,[6])
  assert.deepEqual(timelinePage(history,0,2,delta.cursor,true).earlier,[1])
  history.pop()
  assert.equal(timelinePage(history,1,2,delta.cursor).delta,false)
})

test('wait observes a unique replacement without rebinding actions or skipping a delayed frame',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<button id="go">Submit</button>')
  const ref=(await b.send({cmd:'snap'})).controls[0].ref
  await b.page.evaluate(()=>document.querySelector('button').outerHTML='<button id="go">Submit</button>')
  await assert.rejects(b.send({cmd:'wait-for',ref,state:'hidden',timeout:300}),/WAIT_TIMEOUT/)
  await assert.rejects(b.send({cmd:'click',ref}),/STALE_REF/)
  await b.page.evaluate(()=>document.querySelector('button').remove())
  await b.send({cmd:'wait-for',ref,state:'hidden',timeout:500})
  await b.page.evaluate(()=>setTimeout(()=>{
    const f=document.createElement('iframe')
    f.name='lazy'
    f.srcdoc='<iframe name=nested srcdoc="<button>Inner</button>"></iframe>'
    document.body.append(f)
  },200))
  await b.send({cmd:'wait-for',ref:'Busy',frame:'lazy',state:'hidden',timeout:3000})
  await b.page.frameLocator('[name=lazy]').frameLocator('[name=nested]').locator('button').waitFor()
  const local=await b.send({cmd:'snap',frame:'lazy'})
  assert.equal(local.controls[0].frame,'nested')
  await b.page.evaluate(()=>document.querySelector('iframe').remove())
  await assert.rejects(b.send({cmd:'click',ref:local.controls[0].ref}),/FRAME_DETACHED/)
})

test('text, value and bulk changes, with no input values in snapshots',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  await b.page.setContent('<p>Pending</p><input><div data-private>hidden</div>')
  const snap=()=>b.send({cmd:'snap',diff:true})
  await snap()
  await b.page.evaluate(()=>{
    document.querySelector('p').textContent='Approved'
    document.querySelector('input').value='secret-value'
    document.querySelector('div').textContent='private-change'
  })
  const delta=await snap()
  assert.deepEqual(delta.textChanges[0].added,['Approved'])
  assert.equal(delta.changed[0].valueChanged,true)
  assert.doesNotMatch(JSON.stringify(delta),/secret-value|private-change/)
  assert.deepEqual((await snap()).changed,[])
  await b.page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<button>New</button>'.repeat(30)))
  assert.equal((await snap()).controls.length,31)
})
