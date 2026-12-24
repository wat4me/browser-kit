// Run separately from the correctness suite. Timings include Playwright round trips.
import { launch } from '../index.js'
import { createStream } from '../lib/stream.js'
import { timelinePage } from '../lib/studio.js'

async function measure(name,run) {
  await run()
  const samples=[]
  for(let i=0;i<10;i++){
    const start=performance.now()
    await run()
    samples.push(performance.now()-start)
  }
  samples.sort((a,b)=>a-b)
  console.log(JSON.stringify({name,unit:'ms',median:+((samples[4]+samples[5])/2).toFixed(2),p90:+samples[8].toFixed(2)}))
}

const b=await launch()
const stream=createStream(()=>b.page,{privateSelectors:[]})
try {
  await b.page.setContent('<button id="act" onclick="this.classList.toggle(\'on\')">Run</button>'+
    Array.from({length:200},(_,i)=>'<button id="b'+i+'">Action '+i+'</button>').join(''))
  await measure('snapshot-201',()=>b.send({cmd:'snap',limit:0}))
  await measure('unchanged-diff',()=>b.send({cmd:'snap',diff:true,limit:0}))
  await measure('click-with-snapshot',()=>b.send({cmd:'click',ref:'css:#act'}))
  stream.record(true)
  await measure('fresh-jpeg',()=>stream.capture())
  await measure('recent-before-jpeg',()=>stream.capture(true))
  const events=Array.from({length:10000},(_,seq)=>({seq,cmd:'click',at:new Date().toISOString()}))
  const page=timelinePage(events,0,150)
  const delta=timelinePage(events,0,150,page.cursor)
  console.log(JSON.stringify({name:'timeline-10000',initialBytes:Buffer.byteLength(JSON.stringify(page)),
    unchangedBytes:Buffer.byteLength(JSON.stringify(delta))}))
} finally {
  await stream.close()
  await b.close()
}
