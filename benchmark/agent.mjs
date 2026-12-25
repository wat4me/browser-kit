import {mkdir,mkdtemp,copyFile,readFile,writeFile,readdir,rename,rm} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {parseArgs} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {serve} from './fixtures.mjs'
import {adapter,tools} from './adapters.mjs'
import {payload,usageTotals} from './metrics.mjs'
import {runDsh} from './dsh.mjs'
import {task,ids} from './tasks.mjs'

const {values}=parseArgs({options:{
  'run-dsh':{type:'boolean'},task:{type:'string',default:'B16'},tool:{type:'string',default:'browser-kit'},
  out:{type:'string',default:'benchmark/results/agent'}
}})
if(!values['run-dsh']){
  console.log('No provider called. Use --run-dsh to run one billable task. Tasks: '+ids.join(', '))
  process.exit(0)
}
if(!tools.includes(values.tool) || !ids.includes(values.task))throw Error('Invalid task or tool')
const scenario=task(values.task)
const root=await mkdtemp(join(tmpdir(),'bk-agent-'))
const workspace=join(root,'task')
const server=await serve()
let tool,stopped=false
const calls=[]
const allowed=/^(?:f\d+)?e\d+$/
async function dispatch(args){
  const [cmd,ref]=args
  if(cmd==='snap' && args.length===1)return tool.snapshot()
  if(['click','dblclick'].includes(cmd) && args.length===2 && allowed.test(ref))return tool.click(ref,cmd==='dblclick')
  if(cmd!==scenario.capability && !(scenario.capability==='tabs' && cmd==='select'))throw Error('Unavailable command')
  if(cmd==='fill' && allowed.test(ref) && /^[a-z]{1,40}$/i.test(args[2]))return tool.fill(ref,args[2])
  if(cmd==='press' && ['ArrowDown','ArrowUp','Enter'].includes(ref))return tool.press(ref)
  if(cmd==='tabs' || cmd==='scroll')return tool[cmd]()
  if(cmd==='select' && /^[0-9]$/.test(ref))return tool.select(ref)
  if(cmd==='upload' && allowed.test(ref))return tool.upload(ref)
  throw Error('Invalid tool command')
}
async function bridge(){
  const handled=new Set()
  while(!stopped){
    for(const name of await readdir(workspace)){
      if(!/^[a-f0-9-]{36}\.request$/.test(name)||handled.has(name))continue
      handled.add(name)
      const args=JSON.parse(await readFile(join(workspace,name),'utf8'))
      let text
      try{
        if(calls.length>=8)throw Error('Budget exceeded')
        text=await dispatch(args)
      }catch(error){
        text=calls.length>=8?'Budget exceeded. Stop.':'Command failed. Check the current page before acting.'
        try{const {error:code,hint}=JSON.parse(error.stdout);text=JSON.stringify({error:code,hint})}catch{}
      }
      const command=['snap','click','dblclick','fill','press','upload','scroll','tabs','select'].includes(args[0])?args[0]:'invalid'
      calls.push({command,...payload(text)})
      const file=join(workspace,name.replace('.request','.response'))
      await writeFile(file+'.tmp',text)
      await rename(file+'.tmp',file)
    }
    await sleep(70)
  }
}

try{
  await mkdir(workspace)
  await copyFile(new URL('./tool.mjs',import.meta.url),join(workspace,'tool.mjs'))
  tool=adapter(values.tool,root)
  if(scenario.capability && !tool[scenario.capability])throw Error('Unsupported capability: '+scenario.capability)
  if(scenario.capability==='upload')await writeFile(join(root,'sample.txt'),'synthetic data')
  await tool.start()
  const page=server.create(scenario.html,scenario.pages)
  await tool.open(page.url)
  const prompt=`This is a local simulated browser benchmark. The page is already open. ${scenario.prompt}
Use the shell ONLY to run these commands in the current folder, one at a time:
node tool.mjs snap
node tool.mjs click REF
node tool.mjs dblclick REF
${scenario.extra||''}
Start with snap. Replace REF with a snapshot reference like e3 (no @).
Check the resulting page with snap. Do not repeat submissions. Do not use other commands, inspect files, use the web or delegate. Stop within 8 calls and reply with one short sentence.`
  const worker=bridge()
  let run
  try{run=await runDsh(workspace,prompt)}
  finally{stopped=true;await worker}
  await sleep(400)
  const verification=scenario.verify(page.events)
  const usage=usageTotals(run.usageEvents)
  if(values.task==='B18' && !calls.some(c=>c.command==='dblclick'))verification.pass=false
  const row={id:values.task,tool:tool.name,version:tool.version,...run,...verification,
    success:verification.pass && run.exit===0 && !run.timedOut && calls.length>0 && calls.length<=8,
    calls,toolOutputTokens:calls.reduce((sum,c)=>sum+c.tokens,0),usage,modelTokens:usage?.totalTokens??null,cost:null}
  const dir=resolve(values.out)
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,values.task+'-'+tool.name+'-'+Date.now()+'.json'),JSON.stringify(row,null,2)+'\n')
  console.log(JSON.stringify(row))
  if(!row.success)process.exitCode=1
}finally{
  server.close()
  try{await tool?.close()}finally{await rm(root,{recursive:true,force:true,maxRetries:12})}
}
