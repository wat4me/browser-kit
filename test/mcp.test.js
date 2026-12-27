import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {fixture} from '../native/harness.mjs'
import {serve} from '../benchmark/fixtures.mjs'
import {toolArgs,mcpTools} from '../lib/mcp-tools.js'

function start(f,...args){
  const cli=fileURLToPath(new URL('../cli.js',import.meta.url))
  const child=spawn(process.execPath,[cli,'mcp',...args],{cwd:f.cwd,env:f.env,windowsHide:true,stdio:['pipe','pipe','inherit']})
  const done=once(child,'close')
  const reader=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]()
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
  async function receive(){
    const line=await reader.next()
    assert.equal(line.done,false)
    const message=JSON.parse(line.value)
    assert.equal(message.jsonrpc,'2.0')
    return message
  }
  let seq=0
  async function rpc(method,params){
    const id=++seq
    send(method,params,id)
    const msg=await receive()
    assert.equal(msg.id,id)
    return msg
  }
  return {rpc,send,receive,
    async init(){
      const r=await rpc('initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'test',version:'1'},capabilities:{}})
      assert.equal(r.result.protocolVersion,'2025-06-18')
      send('notifications/initialized')
    },
    async call(name,args={}){
      const response=await rpc('tools/call',{name:'browser_'+name,arguments:args})
      assert.ok(response.result,JSON.stringify(response.error))
      const item=response.result.content[0]
      if(item.type==='image')return item
      const value=JSON.parse(item.text)
      assert.equal(response.result.isError,!value.ok)
      return value
    },
    async stop(){
      if(!child.stdin.writableEnded)child.stdin.end()
      assert.equal((await done)[0],0)
    }
  }
}

test('MCP uses strict schemas, literal arguments and a bounded tool surface',()=>{
  assert.equal(mcpTools.length,new Set(mcpTools.map(t=>t.name)).size)
  for(const t of mcpTools)assert.equal(t.inputSchema.additionalProperties,false)
  assert.deepEqual(toolArgs('browser_fill',{target:'e1',value:'--keep-open'}),['fill','--','e1','--keep-open'])
  for(const [tool,args] of [
    ['eval',{}],['upload',{}],['open',{url:'file:///secret'}],['open',{url:'javascript:alert(1)'}],
    ['click',{target:'e1',force:true}],['snapshot',{limit:-1}],['snapshot',{brief:true,diff:true}],
    ['fill',{target:'e1'}],['tab_new',{url:'data:text/plain,unsafe'}],['screenshot',{path:'secret'}]
  ])assert.throws(()=>toolArgs('browser_'+tool,args))
})

test('MCP stdio lifecycle, ordering, cancellation, masked text and archived screenshot',{timeout:90000},async t=>{
  const f=await fixture()
  const pages=await serve()
  const page=pages.create('<div data-private>hidden-value</div><input aria-label="Name"><button onclick="this.textContent=123">Go</button>')
  const client=start(f,'--no-learning','--no-auto-shot')
  t.after(async()=>{pages.close();await client.stop();await f.close()})
  assert.equal((await client.rpc('tools/list')).error.code,-32002)
  await client.init()
  assert.equal((await client.rpc('tools/list')).result.tools.length,mcpTools.length)
  assert.equal((await client.rpc('tools/call',{name:'browser_eval'})).error.code,-32602)
  assert.equal((await client.call('status')).error,'SESSION_NOT_RUNNING')
  const opened=await client.call('open',{url:page.url})
  assert.equal(opened.ok,true,JSON.stringify(opened))
  const [field,button]=opened.controls
  assert.equal((await client.call('fill',{target:field.ref,value:'--literal'})).ok,true)
  assert.equal((await client.call('text')).text,'Go')
  const shot=await client.call('screenshot')
  assert.equal(shot.mimeType,'image/jpeg')
  assert.equal(Buffer.from(shot.data,'base64').readUInt16BE(),0xffd8)
  client.send('tools/call',{name:'browser_wait_for',arguments:{target:'Never',timeout:500}},'slow')
  client.send('tools/call',{name:'browser_click',arguments:{target:button.ref}},'skip')
  client.send('notifications/cancelled',{requestId:'skip'})
  assert.equal((await client.receive()).id,'slow')
  assert.equal((await client.call('text')).text,'Go')
  assert.equal((await client.call('click',{target:button.ref})).ok,true)
  assert.match(JSON.stringify((await client.call('snapshot')).lines),/123/)
  const status=await client.call('status')
  assert.equal(status.shots,false)
  assert.ok(!('history' in status))
  assert.equal((await client.call('click',{target:'e99999'})).ok,false)
  assert.deepEqual((await client.rpc('ping')).result,{})
  await client.stop()
  assert.deepEqual(JSON.parse((await f.run(false,['sessions'],{global:true})).stdout).sessions,[])
})

test('MCP attachment leaves external sessions alive and cannot follow a replacement',{timeout:90000},async t=>{
  const f=await fixture()
  t.after(()=>f.close())
  const open=async()=>assert.equal((await f.run(false,['open','about:blank','--no-auto-shot','--no-learning'])).code,0)
  await open()
  const client=start(f,'-s='+f.name)
  try{
    await client.init()
    assert.equal((await client.call('status')).name,f.name)
    assert.equal((await f.run(false,['close','--force'])).code,0)
    await open()
    assert.equal((await client.call('snapshot')).error,'SESSION_UNAVAILABLE')
  }finally{await client.stop()}
  const next=start(f,'-s='+f.name)
  try{await next.init();assert.equal((await next.call('status')).ok,true)}
  finally{await next.stop()}
  assert.equal((await f.run(false,['status'])).code,0)
})
