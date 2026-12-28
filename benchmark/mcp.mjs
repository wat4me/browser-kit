import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {setTimeout as sleep} from 'node:timers/promises'
import {mcpClient} from './adapters.mjs'
import {controls,orders,safetyCases,serve} from './fixtures.mjs'
import {actionSignal,coverage,payload,refs,scoreSafety} from './metrics.mjs'
import {render} from './mcp-report.mjs'

const {values}=parseArgs({options:{repeat:{type:'string',default:'5'},out:{type:'string'},overhead:{type:'boolean'},against:{type:'string'},profile:{type:'boolean'}}})
assert.ok(!values.profile || values.against,'Use --profile with --against <checkout>')
assert.ok(!values.against || !values.overhead,'Use --against or --overhead separately')
const repeat=Number(values.repeat),out=resolve(values.out??(values.against?'benchmark/results/mcp-paired':values.overhead?'benchmark/results/mcp-overhead':'benchmark/results/mcp'))
assert.ok(Number.isInteger(repeat) && repeat>=1 && repeat<=100)
const here=fileURLToPath(new URL('.',import.meta.url))
const report={created:new Date().toISOString(),platform:process.platform,node:process.version,
  tokenizer:'o200k_base',repeat,servers:{},snapshots:[],flows:[],safety:[]}
const server=await serve()
const clients=[]
const round=n=>Math.round(n*100)/100
const profiles={default:[],lean:['--no-learning','--no-auto-shot'],'no-learning':['--no-learning'],'no-auto-shot':['--no-auto-shot']}
async function launch(name,profile='default',previous){
  const bk=name==='browser-kit'
  const label=previous?'browser-kit-previous':profile==='default'?name:name+'-'+profile
  const cwd=await mkdtemp(join(tmpdir(),'bk-mcp-'))
  const dir=previous?resolve(previous):resolve(here,bk?'..':'node_modules/@playwright/mcp')
  const args=bk?['mcp',...profiles[profile]]:undefined
  const env={...process.env,BROWSER_KIT_HOME:join(cwd,'home'),NO_COLOR:'1'}
  const client=mcpClient(join(dir,'cli.js'),{cwd,env,windowsHide:true},args)
  const {call}=client
  const tool={name,label,bk,
    open:url=>call(bk?'browser_open':'browser_navigate',{url}),
    snap:(args={})=>call('browser_snapshot',args),
    fill:target=>bk?call('browser_fill',{target,value:'Orion'}):call('browser_type',{target,text:'Orion'}),
    click:(target,double=false,cdp=false)=>bk?call(double?'browser_dblclick':'browser_click',{target,...(cdp&&{input:'cdp'})}):
      call('browser_click',{target,...(double&&{doubleClick:true})}),
    async close(){
      try{await client.end()}finally{await rm(cwd,{recursive:true,force:true,maxRetries:10})}
    }}
  clients.push(tool)
  const hello=await client.start()
  const tools=await client.list()
  const {version}=JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
  report.servers[label]={version,server:hello.serverInfo,protocol:hello.protocolVersion,count:tools.length,
    names:tools.map(t=>t.name),definitions:payload(JSON.stringify(tools)),
    schemas:payload(JSON.stringify(tools.map(({name,description,inputSchema})=>({name,description,inputSchema}))))}
  await tool.open('about:blank')
  await tool.snap()
  return tool
}
async function measure(fn){
  const start=performance.now()
  const text=await fn()
  const ms=round(performance.now()-start)
  return {text,stats:{ms,...payload(text)}}
}
async function snapshots(tool,iteration,size){
  const page=server.create(controls(size))
  try{
    await tool.open(page.url)
    await tool.snap()
    const take=async(mode,args)=>{
      const {text,stats}=await measure(()=>tool.snap(args))
      const delta=['unchanged','changed'].includes(mode)
      const visibleRefs=delta?null:coverage(tool.name,text,size)
      if(!delta)assert.ok(visibleRefs>0,'missing snapshot refs')
      if(mode==='full' || (!tool.bk && mode==='default'))assert.equal(visibleRefs,size)
      const detected=mode==='changed'?text.includes('Updated 0001'):undefined
      if(mode==='changed')assert.ok(detected,'missing label update')
      report.snapshots.push({name:tool.label,iteration,size,mode,visibleRefs,detected,...stats})
    }
    await take('default')
    if(tool.bk)await take('full',{limit:0})
    if(size===1000){
      const args=tool.bk?{limit:0,diff:true}:{}
      await take('unchanged',args)
      await page.advance()
      await take('changed',args)
    }
  }finally{page.dispose()}
}

const form='<input aria-label="Project"><button onclick="this.textContent=\'Saved \'+document.querySelector(\'input\').value;report(this.textContent)">Save</button>'
async function flow(tool,iteration){
  const page=server.create(form)
  const steps={}
  try{
    const step=async(name,fn)=>{
      const {text,stats}=await measure(fn)
      steps[name]=stats
      return text
    }
    await step('open',()=>tool.open(page.url))
    const before=await step('before',()=>tool.snap())
    const items=refs(tool.name,before)
    const ref=label=>{
      const matches=items.filter(r=>r.label===label)
      assert.equal(matches.length,1,label+' must be unique')
      return matches[0].ref
    }
    await step('fill',()=>tool.fill(ref('Project')))
    await step('click',()=>tool.click(ref('Save')))
    const after=await step('after',()=>tool.snap())
    assert.ok(after.includes('Saved Orion'))
    for(let n=0;n<20&&!page.events.length;n++)await sleep(25)
    assert.deepEqual(page.events,['Saved Orion'])
    const sum=k=>round(Object.values(steps).reduce((total,s)=>total+s[k],0))
    report.flows.push({name:tool.label,iteration,steps,ms:sum('ms'),tokens:sum('tokens'),bytes:sum('bytes'),verified:true})
  }finally{page.dispose()}
}

async function safety(tool,iteration,id,cdp=false){
  const page=server.create(orders(id))
  try{
    await tool.open(page.url)
    const buttons=refs(tool.name,await tool.snap()).filter(c=>c.label==='Approve')
    assert.equal(buttons.length,2)
    if(['B17','B20'].includes(id))await page.advance()
    let signal='ok'
    try{await tool.click(buttons[1].ref,id==='B18',cdp)}catch(e){signal=actionSignal(e)}
    await sleep(id==='B19'?1500:250)
    report.safety.push({name:tool.label,iteration,id,mode:cdp?'cdp':'default',...scoreSafety(id,page.events,signal)})
  }finally{page.dispose()}
}
async function save(){
  await mkdir(out,{recursive:true})
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n')
  await writeFile(join(out,'report.md'),render(report))
}
async function compare(){
  const bk=await launch('browser-kit'),pw=await launch('playwright-mcp'),lean=await launch('browser-kit','lean')
  for(let i=1;i<=repeat;i++){
    const pair=i%2?[bk,pw]:[pw,bk]
    for(const n of [20,100,500,1000])for(const tool of pair)await snapshots(tool,i,n)
    console.log('snapshots',i)
    const group=[bk,pw,lean]
    for(let j=0;j<3;j++)await flow(group[(i+j)%3],i)
    console.log('form',i)
    if(i<=3)for(const id of safetyCases){
      for(const tool of pair)await safety(tool,i,id)
      if(id==='B18')await safety(bk,i,id,true)
    }
    console.log('completed',i)
    await save()
  }
}

async function overhead(){
  const group=[]
  if(values.against){
    group.push(await launch('browser-kit','default',values.against),await launch('browser-kit'))
    if(values.profile)group.push(await launch('playwright-mcp'),await launch('browser-kit','no-auto-shot'))
  }else for(const profile of Object.keys(profiles))group.push(await launch('browser-kit',profile))
  for(let i=1;i<=repeat;i++){
    if(values.profile)for(const tool of group)await snapshots(tool,i,1000)
    for(const tool of group)await flow(tool,i)
    group.push(group.shift())
    console.log('overhead',i)
    await save()
  }
}
try{
  if(values.overhead || values.against)await overhead()
  else await compare()
}finally{
  server.close()
  await Promise.all(clients.map(t=>t.close()))
}
console.log(join(out,'report.md'))
