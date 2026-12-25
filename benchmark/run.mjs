import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {parseArgs} from 'node:util'
import {adapter,tools} from './adapters.mjs'
import {controls,orders,safetyCases,serve} from './fixtures.mjs'
import {coverage,payload,refs,scoreSafety} from './metrics.mjs'

import {markdown} from './report.mjs'

const {values}=parseArgs({options:{
  strict:{type:'boolean'},suite:{type:'string',default:'all'},tools:{type:'string',default:'browser-kit'},
  repeat:{type:'string',default:'3'},sizes:{type:'string',default:'20,100,500,1000'},
  out:{type:'string',default:'benchmark/results'}
}})
const selected=values.tools==='all'?tools:values.tools.split(',')
const sizes=values.sizes.split(',').map(Number)
const repeat=Number(values.repeat)
if(!selected.every(t=>tools.includes(t)) || !['all','snapshot','safety'].includes(values.suite) ||
   ![...sizes,repeat].every(n=>Number.isInteger(n)&&n>0&&n<=9999))throw Error('Invalid benchmark configuration')
const report={schema:1,created:new Date().toISOString(),node:process.version,platform:process.platform,
  tokenizer:'o200k_base',sizes,repeat,tools:{},snapshots:[],safety:[],errors:[]}
const server=await serve()
function error(name,phase,e){
  report.errors.push({name,phase})
  console.error(name,phase,String(e.message).slice(0,260))
  process.exitCode=1
}
async function capture(tool,size,mode,fn,iteration){
  const start=performance.now()
  const text=await fn()
  const ms=Math.round(performance.now()-start)
  const delta=['unchanged','changed'].includes(mode)
  const row={name:tool.name,size,mode,iteration,ms,...payload(text),
    visibleRefs:delta || mode==='brief'?null:coverage(tool.name,text,size)}
  if(mode==='changed')row.detected=text.includes('Updated 0001')
  if(mode==='unchanged' || mode==='changed')row.strategy=tool.diff || tool.name==='browser-kit'?'diff':'refresh'
  if(mode==='default' && !row.visibleRefs)throw Error('No labeled references in snapshot: '+text.slice(0,120))
  report.snapshots.push(row)
}

async function snapshots(tool,size,i){
  const page=server.create(controls(size))
  try{
    await tool.open(page.url)
    const bk=tool.name==='browser-kit'
    // Unmeasured snapshot warms the browser and establishes the reference map.
    await tool.snapshot()
    const take=(mode,fn)=>capture(tool,size,mode,fn,i)
    if(bk){
      await take('brief',()=>tool.snapshot('--brief'))
      await take('default',()=>tool.snapshot())
      await take('full',()=>tool.snapshot('--limit=0'))
      await take('compact',()=>tool.snapshot('--limit=0','--compact'))
    }else{
      if(tool.diff)await take('interactive',()=>tool.snapshot('-i','-c'))
      await take('default',()=>tool.snapshot())
    }
    if(size!==Math.max(...sizes))return
    const refresh=bk?()=>tool.snapshot('--limit=0','--compact','--diff'):tool.diff||tool.snapshot
    await take('unchanged',refresh)
    await page.advance()
    await take('changed',refresh)
  }finally{page.dispose()}
}

function actionSignal(e){
  let code
  try{code=JSON.parse(e.stdout).error}catch{}
  if(code==='DOUBLE_CLICK_UNCERTAIN')return 'uncertain'
  if(code==='STALE_REF' || /not found in the current page snapshot|stale (element|ref)|element is not attached|no longer attached|not found in snapshot|element not found|ref .*not found/i.test([e.stdout,e.stderr,e.message].join(' ')))return 'rejected'
  throw e
}

async function safety(tool,id,iteration,native=false){
  const page=server.create(orders(id))
  try{
    await tool.open(page.url)
    const buttons=refs(tool.name,await tool.snapshot()).filter(c=>c.label==='Approve')
    if(buttons.length!==2)throw Error('Expected two distinct Approve buttons')
    if(['B17','B20'].includes(id))await page.advance()
    let signal='ok'
    try{
      if(native)await tool.nativeDouble(buttons[1].ref)
      else await tool.click(buttons[1].ref,id==='B18')
    }catch(e){signal=actionSignal(e)}
    await sleep(id==='B19'?1500:250)
    const mode=id==='B18' && tool.nativeDouble && !native?'cdp':'default'
    const row={name:tool.name,id,iteration,mode,...scoreSafety(id,page.events,signal)}
    report.safety.push(row)
    console.log(row.name,id,mode,row.pass?'pass':'fail',signal,'wrong',row.wrong,'duplicates',row.duplicates)
    if(!row.pass && values.strict)process.exitCode=1
  }finally{page.dispose()}
}

async function bench(name){
  const cwd=await mkdtemp(join(tmpdir(),'bk-bench-'))
  let tool
  try{
    tool=adapter(name,cwd)
    await tool.start()
    report.tools[name]=tool.version
    for(let i=1;i<=repeat;i++){
      if(values.suite!=='snapshot')for(const id of safetyCases){
        try{
          if(id==='B18' && tool.nativeDouble)await safety(tool,id,i,true)
          await safety(tool,id,i)
        }catch(e){error(name,id,e)}
      }
      if(values.suite!=='safety')for(const n of sizes){
        console.log(name,'snapshot',n,i)
        try{await snapshots(tool,n,i)}catch(e){error(name,'snapshot-'+n,e)}
      }
    }
  }catch(e){error(name,'startup',e)}
  finally{
    await tool?.close().catch(e=>error(name,'close',e))
    await rm(cwd,{recursive:true,force:true,maxRetries:10})
  }
}

try{
  for(const name of selected)await bench(name)
  const dir=resolve(values.out)
  await mkdir(dir,{recursive:true})
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n')
  await writeFile(join(dir,'report.md'),markdown(report))
  console.log(join(dir,'report.md'))
}finally{server.close()}
