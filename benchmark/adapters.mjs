import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'

const here=fileURLToPath(new URL('.',import.meta.url))
const packages={
  'browser-kit':['..','cli.js'],
  'playwright-cli':['node_modules/@playwright/cli','playwright-cli.js'],
  'playwright-mcp':['node_modules/@playwright/mcp','cli.js'],
  'agent-browser':['node_modules/agent-browser','bin/agent-browser.js']
}
export const tools=Object.keys(packages)

// Each MCP request is a single line. Only the tool's visible text is measured.
const playwrightArgs=['--headless','--isolated','--browser=chrome','--viewport-size=1280x720','--timeout-action=2500']
export function mcpClient(script,options,args=playwrightArgs) {
  const child=spawn(process.execPath,[script,...args],{...options,stdio:['pipe','pipe','ignore']})
  const closed=new Promise(resolve=>child.once('close',resolve))
  let id=0,disconnected=false
  const pending=new Map()
  const fail=()=>{
    disconnected=true
    for(const done of pending.values())done({error:{message:'MCP disconnected'}})
  }
  child.on('error',fail).on('exit',fail)
  child.stdin.on('error',fail)
  createInterface({input:child.stdout}).on('line',line=>{
    try{const msg=JSON.parse(line);pending.get(msg.id)?.(msg)}catch{}
  })
  const send=data=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
  const rpc=(method,params)=>new Promise((accept,reject)=>{
    if(disconnected)return reject(Error('MCP disconnected'))
    const key=++id
    const timer=setTimeout(()=>done({error:{message:'MCP timeout'}}),30000)
    function done({error,result}){
      pending.delete(key)
      clearTimeout(timer)
      if(error)reject(Error(error.message))
      else accept(result)
    }
    pending.set(key,done)
    send({id:key,method,params})
  })
  async function call(name,args={}){
    const res=await rpc('tools/call',{name,arguments:args})
    const text=res.content.map(c=>c.text).join('\n')
    if(res.isError || text.startsWith('### Error'))throw Object.assign(Error(text.slice(0,300)),{stdout:text})
    return text
  }
  return {
    call,
    async list(){
      const tools=[]
      let cursor
      do{
        const page=await rpc('tools/list',{cursor})
        tools.push(...page.tools)
        cursor=page.nextCursor
      }while(cursor)
      return tools
    },
    async start(){
      const hello=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'bk-bench',version:'1'}})
      send({method:'notifications/initialized'})
      return hello
    },
    async end(){
      child.stdin.end()
      const timer=setTimeout(()=>child.kill(),20000)
      try{if(await closed!==0)throw Error('MCP server ended abnormally')}finally{clearTimeout(timer)}
    }
  }
}

function mcp(script,options){
  const client=mcpClient(script,options)
  const {call}=client
  return {
    start:client.start,
    open:url=>call('browser_navigate',{url}),
    snapshot:()=>call('browser_snapshot'),
    fill:(target,text)=>call('browser_type',{target,text}),
    press:key=>call('browser_press_key',{key}),
    tabs:()=>call('browser_tabs',{action:'list'}),
    select:index=>call('browser_tabs',{action:'select',index:Number(index)}),
    click:(ref,doubleClick)=>call('browser_click',{target:ref,doubleClick,element:'Approval button'}),
    async close(){
      try{await call('browser_close')}finally{await client.end()}
    }
  }
}

export function adapter(name,cwd){
  const [pkg,entry]=packages[name]
  const dir=resolve(here,pkg),script=join(dir,entry)
  const version=JSON.parse(readFileSync(join(dir,'package.json'),'utf8')).version
  const id='bk'+randomUUID().slice(0,8)
  const env={...process.env,BROWSER_KIT_HOME:join(cwd,'home'),NO_COLOR:'1',AGENT_BROWSER_TELEMETRY:'0'}
  const opts={cwd,env,windowsHide:true}
  const run=async(...args)=>{
    const {stdout}=await promisify(execFile)(process.execPath,[script,...args],{...opts,timeout:35000,maxBuffer:16*1024*1024})
    if(stdout.includes('### Error'))throw Error(stdout.slice(0,300))
    return stdout.trimEnd()
  }
  const session='-s='+id
  const tool={version,name,start:async()=>{}}
  if(name==='playwright-mcp')return {...tool,...mcp(script,opts)}
  if(name==='browser-kit'){
    const cmd=(...args)=>run(session,...args)
    return {...tool,
      start:()=>cmd('open','about:blank','--no-auto-shot','--no-learning'),
      open:url=>cmd('open',url),
      snapshot:(...args)=>cmd('snap',...args),
      fill:(ref,value)=>cmd('fill',ref,value),
      press:key=>cmd('press',key),
      tabs:()=>cmd('tab-list','--timeout=4000'),
      select:index=>cmd('tab-select',index),
      upload:ref=>cmd('upload',ref,'sample.txt'),
      scroll:()=>cmd('scroll','bottom'),
      nativeDouble:ref=>cmd('dblclick',ref),
      click:(ref,double)=>cmd(double?'dblclick':'click',ref,...(double?['--input=cdp']:[])),
      close:()=>cmd('close','--force')
    }
  }
  if(name==='playwright-cli'){
    const cmd=(...args)=>run(session,...args)
    return {...tool,
      start:async()=>{await cmd('open','about:blank','--browser=chrome');await cmd('resize','1280','720')},
      open:url=>cmd('goto',url),
      snapshot:()=>cmd('snapshot'),
      fill:(ref,value)=>cmd('fill',ref,value),
      press:key=>cmd('press',key),
      tabs:()=>cmd('tab-list'),
      select:index=>cmd('tab-select',index),
      scroll:()=>cmd('mousewheel','0','50000'),
      click:(ref,double)=>cmd(double?'dblclick':'click',ref),
      close:()=>cmd('close')
    }
  }
  const chrome=[env.BENCH_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/google-chrome-stable'].find(p=>p && existsSync(p))
  if(!chrome)throw Error('Set BENCH_CHROME to your Chrome executable')
  env.AGENT_BROWSER_EXECUTABLE_PATH=chrome
  const cmd=(...args)=>run('--session',id,'--namespace',id,...args)
  return {...tool,
    start:async()=>{await cmd('open','about:blank');await cmd('set','viewport','1280','720')},
    open:url=>cmd('open',url),
    snapshot:(...args)=>cmd('snapshot',...args),
    diff:()=>cmd('diff','snapshot'),
    fill:(ref,value)=>cmd('fill','@'+ref,value),
    press:key=>cmd('press',key),
    tabs:()=>cmd('tab','list'),
    select:index=>cmd('tab',index),
    upload:ref=>cmd('upload','@'+ref,join(cwd,'sample.txt')),
    scroll:()=>cmd('scroll','down','50000'),
    click:(ref,double)=>cmd(double?'dblclick':'click','@'+ref),
    close:()=>cmd('close')
  }
}
