import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { readFile,writeFile } from 'node:fs/promises'
import runs from './runs.cjs'
import api from './run-api.cjs'
import miner from './mine.cjs'
import { mineControls, controlsMarkdown } from './mine-controls.js'
import { singleCenter } from './center.js'
import { projectFor } from './projects.js'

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
    const report=controls ? await mineControls({dir:flag('dir',action),minSessions}) :
      miner.mineTraces({dir:flag('dir',action||runs.root),minSessions})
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
