import {fixture} from './harness.mjs'
import {controls,serve} from '../benchmark/fixtures.mjs'
import assert from 'node:assert/strict'
const server=await serve()
const f=await fixture()
const median=values=>+values.sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(1)
const rows=[]
try{
  for(const n of [20,100,1000]){
    const page=server.create(controls(n))
    const args=['snap','--limit=0','--compact']
    const open=await f.run(true,['open',page.url,...(n===20?['--no-auto-shot','--no-learning']:[])])
    assert.equal(open.code,0,open.stdout)
    const samples=[[],[]]
    for(let i=0;i<=5;i++){
      let baseline
      for(const k of i%2?[1,0]:[0,1]){
        const result=await f.run(!!k,args)
        assert.equal(result.code,0)
        const {lines}=JSON.parse(result.stdout)
        assert.equal(lines.length,n)
        if(baseline)assert.deepEqual(lines,baseline)
        baseline=lines
        if(i)samples[k].push(result.ms)
      }
    }
    for(const k of [0,1]){
      const stages=[]
      for(let i=0;i<3;i++){
        const result=await f.run(!!k,args,{profile:true})
        assert.equal(result.code,0)
        assert.ok(result.stderr,'Expected direct transport profile, got fallback')
        stages.push(JSON.parse(result.stderr.split('\n').at(-1)))
      }
      const ms=key=>median(stages.map(s=>s[key]/1000))
      rows.push({controls:n,client:k?'Rust':'Node',wallMs:median(samples[k]),
        startupAndLookupMs:ms('lookupUs'),identityMs:ms('identityUs'),commandMs:ms('commandUs')})
    }
    page.dispose()
  }
  console.table(rows)
}finally{
  server.close()
  await f.close()
}
