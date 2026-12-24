import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { resolve,dirname } from 'node:path'
import runs from './runs.cjs'
import api from './run-api.cjs'
import miner from './mine.cjs'
import { mineControls, controlsMarkdown, pruneControls } from './mine-controls.js'
import { singleCenter } from './center.js'
import { projectFor } from './projects.js'

const mineStateFile=()=>resolve('.browser-kit','.mine-state.json')
async function readMineState(){
  try { return JSON.parse(await readFile(mineStateFile(),'utf8'))||{} }
  catch { return {} }
}

export async function historyCommand([cmd,...args]) {
  const flag=(key,def)=>args.find(a=>a.startsWith('--'+key+'='))?.slice(key.length+3)??def
  const [action,id,file]=args.filter(a=>!a.startsWith('--'))
  if(cmd==='show'){
    const app=await singleCenter(Number(flag('port',0)))
    if(!app.reused){
      const shutdown=()=>app.close().catch(()=>{})
      process.once('SIGINT',shutdown)
      process.once('SIGTERM',shutdown)
    }
    const query=flag('run')?'?'+new URLSearchParams({run:flag('run'),project:(await projectFor()).projectId}):''
    return {center:app.url+query,reused:app.reused}
  }
  if(cmd==='mine'){
    const minSessions=Number(flag('min-sessions',2))
    if(!Number.isSafeInteger(minSessions)||minSessions<1)throw Error('INVALID_MIN_SESSIONS')
    const controls=args.includes('--controls')
    const prune=flag('prune')
    if(prune!==undefined){
      if(!controls)throw Error('INVALID_ARGUMENTS')
      return pruneControls({dir:flag('dir',action),olderThan:prune})
    }
    const rawSince=flag('since')
    const stateKey=controls?'controls':'traces'
    const state=rawSince==='last'||args.includes('--mark')?await readMineState():null
    const since=rawSince==='last'?state[stateKey]:rawSince
    const unresolved=args.includes('--unresolved')
    const report=controls ? await mineControls({dir:flag('dir',action),minSessions,since,unresolved}) :
      miner.mineTraces({dir:flag('dir',action||runs.root),minSessions,since})
    if(args.includes('--mark')){
      const markedAt=new Date().toISOString()
      const file=mineStateFile()
      await mkdir(dirname(file),{recursive:true,mode:0o700})
      await writeFile(file,JSON.stringify({...state,[stateKey]:markedAt},null,2),{mode:0o600})
      report.markedAt=markedAt
    }
    const format=controls?controlsMarkdown:miner.formatMineMarkdown
    const md=args.includes('--md')
    const output=flag('out')
    if(output){
      await writeFile(output,md?format(report):JSON.stringify(report,null,2),{flag:'wx',mode:0o600})
      return {path:output}
    }
    return md?format(report):report
  }
  switch(action){
    case 'list': return runs.list()
    case 'storage': return runs.storage()
    case 'detail': return runs.detail(id)
    case 'shots': return runs.detail(id).sessions.flatMap(s=>[...s.trace.steps,...s.trace.events].flatMap(t=>
      ['before','after'].flatMap(side=>{
        const img=t.screenshots?.[side]
        return s.images.includes(img)?[{sid:s.sid,seq:t.seq,side,action:t.action||t.cmd,path:runs.imagePath(id,s.sid,img)}]:[]
      })))
    case 'evidence': return {count:runs.saveEvidence(id,JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,'')))}
    case 'finish':
      runs.change({action,id,result:flag('result','unknown'),value:flag('summary',''),source:'CLI'})
      return runs.summary(id)
    case 'favorite':
      runs.change({action,id,value:file!=='off'})
      return runs.summary(id)
    case 'merge':return {id:runs.change({action,ids:args.slice(1)})}
    case 'export':{
      const run=runs.detail(id)
      const path=file||id+'.html'
      await pipeline(api.report(run),createWriteStream(path,{flags:'wx',mode:0o600}))
      return {path}
    }
    default:throw Error('UNKNOWN_RUN_COMMAND')
  }
}
