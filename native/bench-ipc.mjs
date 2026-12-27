import assert from 'node:assert/strict'
import {fixture} from './harness.mjs'
import {controls,serve} from '../benchmark/fixtures.mjs'

const server=await serve()
const f=await fixture()
const rows=[]
let pipe
try{
  for(const n of [0,20,1000]){
    const page=server.create(controls(n||1))
    const opened=await f.run(true,['open',page.url,...(n?[]:['--no-auto-shot','--no-learning'])])
    assert.equal(opened.code,0,opened.stdout)
    const args=n?['snap','--compact','--limit=0']:['status','--limit=1']
    const once=async(http,profile=false)=>{
      const result=await f.run(true,args,{http,profile})
      assert.equal(result.code,0,result.stdout)
      if(profile)assert.equal(JSON.parse(result.stderr).transport,http?'http':'ipc')
      return JSON.parse(result.stdout)
    }
    const reference=await once(true,true)
    await once(false,true)
    if(!pipe){
      const start=performance.now()
      pipe=f.pipe()
      assert.equal((await pipe.send(args)).session,reference.session)
      console.log('First persistent status including process launch (ms)',(performance.now()-start).toFixed(1))
    }
    const modes=['HTTP','IPC','pipe']
    const times={HTTP:[],IPC:[],pipe:[]}
    for(let i=0;i<=9;i++){
      for(const mode of modes){
        const start=performance.now()
        const result=mode==='pipe'?await pipe.send(args):await once(mode==='HTTP')
        const ms=performance.now()-start
        assert.equal(result.ok,true)
        if(n){
          assert.equal(result.lines.length,n)
          assert.deepEqual(result.lines,reference.lines)
        }else assert.equal(result.session,reference.session)
        if(i)times[mode].push(ms)
      }
      modes.push(modes.shift())
    }
    for(const [mode,samples] of Object.entries(times)){
      samples.sort((a,b)=>a-b)
      rows.push({task:n?'snap '+n:'status',mode,n:samples.length,p50Ms:+samples[4].toFixed(2),p90Ms:+samples[8].toFixed(2)})
    }
    page.dispose()
  }
  console.table(rows)
}finally{
  server.close()
  try{if(pipe)assert.equal(await pipe.close(),0)}finally{await f.close()}
}
