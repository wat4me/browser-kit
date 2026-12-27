// Benchmark-only preload. Never print request headers, URLs or bodies.
const fetch=globalThis.fetch
let lookup,identity,command
globalThis.fetch=async (...args)=>{
  const start=performance.now()
  const res=await fetch(...args)
  if(lookup==null){
    lookup=start
    identity=performance.now()-start
  }else command=performance.now()-start
  return res
}
process.on('exit',()=>{
  if(command!=null)console.error(JSON.stringify({lookupUs:lookup*1000,identityUs:identity*1000,commandUs:command*1000}))
})
