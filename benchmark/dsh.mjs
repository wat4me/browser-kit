import {spawn} from 'node:child_process'
import {copyFile} from 'node:fs/promises'
import {createInterface} from 'node:readline'

const win=process.platform==='win32'
const forbiddenTerms=()=> (process.env.BENCH_FORBID_PROVIDER||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean)
// Fixed arguments only. Send the prompt through stdin. Never forward a key
// in the prompt, record raw JSON events, or change the user's global profile.
function child(cwd,check){
  const args=['headless','--patch','./deepseek.patch.yml',...(check?['--dump-config']:['--json','--approval-policy','never','-'])]
  const env={...process.env}
  const blocked=forbiddenTerms()
  if(blocked.length)for(const key of Object.keys(env))if(blocked.some(t=>key.toLowerCase().includes(t)))delete env[key]
  return spawn(win?'cmd.exe':'dsh',win?['/d','/c','dsh.cmd',...args]:args,{cwd,env,windowsHide:true,stdio:['pipe','pipe','ignore']})
}

export function checkRoute(text){
  const plugin=id=>text.split(/(?=^- id: )/m).find(part=>part.startsWith('- id: '+id+'\n'))||''
  const selected=plugin('agent-default-model')
  const lower=text.toLowerCase()
  const blocked=forbiddenTerms()
  if(/^[ \t]*provider:(?![ \t]+deepseek-official[ \t]*$)/m.test(text) ||
     blocked.some(t=>lower.includes(t)) ||
     !/^    provider: deepseek-official$/m.test(selected) ||
     !/^    model: deepseek-flash$/m.test(selected) ||
     !plugin('llm-deepseek').includes('dsh-llm-deepseek-api-key') ||
     !['llm-pi-ai','llm-deepseek-account'].every(id=>/^  disabled: true$/m.test(plugin(id)))){
    throw Error('Unverified dsh routing. No model request sent.')
  }
}

export async function preflight(cwd){
  await copyFile(new URL('./deepseek.patch.yml',import.meta.url),cwd+'/deepseek.patch.yml')
  const p=child(cwd,true)
  const done=new Promise((ok,fail)=>p.once('error',fail).once('close',ok))
  let text=''
  p.stdout.setEncoding('utf8').on('data',chunk=>text+=chunk)
  p.stdin.end()
  if(await done!==0)throw Error('dsh --dump-config failed')
  checkRoute(text.replaceAll('\r',''))
}

export async function runDsh(cwd,prompt){
  await preflight(cwd)
  const p=child(cwd,false)
  const done=new Promise((ok,fail)=>p.once('error',fail).once('close',ok))
  const kinds=new Set(),usage=[]
  const start=Date.now()
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;p.kill()},180000)
  p.stdin.on('error',()=>{})
  p.stdin.end(prompt+'\n')
  const lines=createInterface({input:p.stdout})
  lines.on('line',line=>{
    let event
    try{event=JSON.parse(line)}catch{return}
    const type=event.type||event.kind
    if(typeof type==='string' && /^[a-z_.:-]{1,60}$/i.test(type))kinds.add(type)
    function collect(obj,depth){
      if(!obj || typeof obj!=='object' || depth>7)return
      for(const [key,val] of Object.entries(obj)){
        if(/^(usage|tokenUsage|token_usage)$/i.test(key) && val && typeof val==='object'){
          const counts=Object.fromEntries(Object.entries(val).filter(([k,v])=>/^(input|output|cache|total|prompt|completion|reasoning)[a-z_]*$/i.test(k) && Number.isSafeInteger(v) && v>=0))
          if(Object.keys(counts).length)usage.push(counts)
        }else collect(val,depth+1)
      }
    }
    collect(event,0)
  })
  try{
    const exit=await done
    return {provider:'deepseek-official',model:'deepseek-flash',exit,timedOut,
      durationMs:Date.now()-start,eventTypes:[...kinds],usageEvents:usage}
  }finally{clearTimeout(timer)}
}
