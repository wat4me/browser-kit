import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { readFile,writeFile } from 'node:fs/promises'
import runs from './runs.cjs'
import api from './run-api.cjs'
import miner from './mine.cjs'
import { center } from './center.js'

export async function historyCommand([cmd,...args]) {
  const flag=(key,def)=>args.find(a=>a.startsWith('--'+key+'='))?.slice(key.length+3)??def
  const [action,id,file]=args.filter(a=>!a.startsWith('--'))
  if(cmd==='show')return {center:(await center(Number(flag('port',0)))).url+(flag('run')?'?run='+encodeURIComponent(flag('run')):'')}
  if(cmd==='mine'){
    const minSessions=Number(flag('min-sessions',2))
    if(!Number.isSafeInteger(minSessions)||minSessions<1)throw Error('INVALID_MIN_SESSIONS')
    const report=miner.mineTraces({dir:flag('dir',action||runs.root),minSessions})
    const md=args.includes('--md')
    const output=flag('out')
    if(output){
      await writeFile(output,md?miner.formatMineMarkdown(report):JSON.stringify(report,null,2),{flag:'wx',mode:0o600})
      return {path:output}
    }
    return md?miner.formatMineMarkdown(report):report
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
