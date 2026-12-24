import persistence from './trace/persistence.cjs'
import { documentFor } from './record.js'
import { parseCommand } from './parse.js'

const reads=new Set(['snap','text','inspect','tab-list','wait','wait-for','wait-loading'])
const actions=new Set(['click','dblclick','rightclick','hover','drag','fill','type','press','scroll',
  'open','reload','tab-new','tab-select','tab-close'])

// Parse arguments only. No shell expansion or filesystem commands in the viewer.
export function quickCommand(line){
  if(typeof line!=='string' || line.length>8192)throw Error('INVALID_COMMAND')
  const words=[]
  let quote='',word='',started=false
  for(let i=0;i<line.length;i++){
    const ch=line[i]
    if(ch==='\\' && (line[i+1]===quote || line[i+1]==='\\' ||
      (!quote && /[\s'"]/.test(line[i+1])))){
      word+=line[++i]
    } else if(quote){
      if(ch===quote)quote=''
      else word+=ch
    } else if(ch==='"' || ch==="'")quote=ch
    else if(/\s/.test(ch)){
      if(started)words.push(word)
      word='';started=false;continue
    } else word+=ch
    started=true
  }
  if(quote)throw Error('UNCLOSED_QUOTE')
  if(started)words.push(word)
  const c=parseCommand(words,{named:false})
  if(!reads.has(c.cmd) && !actions.has(c.cmd))throw Error('UNSUPPORTED_STUDIO_COMMAND')
  if(['open','tab-new'].includes(c.cmd) && c.url && !/^https?:\/\/|^about:blank$/i.test(c.url))throw Error('INVALID_URL')
  return {command:c,write:actions.has(c.cmd)}
}

// Cursors describe a contiguous suffix. Edits or deletions invalidate its offsets.
export function timelinePage(history,revision,limit,cursor,older=false){
  const end=history.length
  const offsets=Number.isSafeInteger(cursor?.start) && Number.isSafeInteger(cursor.end) &&
    cursor.start>=0 && cursor.start<=cursor.end
  const valid=offsets && cursor.revision===revision && cursor.end<=end
  const size=offsets ? Math.max(limit,cursor.end-cursor.start) : limit
  const start=Math.max(0,(valid ? cursor.start : end-size)-(older?limit:0))
  return {
    cursor:{start,end,revision},delta:valid,
    earlier:valid && older ? history.slice(start,cursor.start) : [],
    history:history.slice(valid?cursor.end:start)
  }
}

// Keep only the focused node, never its text. Intervening events break the group.
export class TypingGroup {
  async start(page,viewer,previous) {
    const last=this.last
    this.last=null
    let frame=page.mainFrame()
    for(const f of page.frames()) {
      if(await f.evaluate(()=>document.hasFocus() && document.activeElement?.tagName!=='IFRAME').catch(()=>false)){
        frame=f
        break
      }
    }
    const handle=await frame.evaluateHandle(()=>{
      let el=document.activeElement
      while(el?.shadowRoot?.activeElement) el=el.shadowRoot.activeElement
      return el
    }).catch(()=>null)
    try {
      const same=handle && last?.handle && last.frame===frame && last.viewer===viewer &&
        last.event===previous && Date.now()-last.time<=5000 &&
        await frame.evaluate(([a,b])=>!!a && a===b && a.isConnected,[handle,last.handle]).catch(()=>false)
      this.last={frame,viewer,handle}
      return same?previous:null
    } finally { await last?.handle?.dispose().catch(()=>{}) }
  }
  finish(event) {
    if(this.last)Object.assign(this.last,{event,time:Date.now()})
  }
}

export class Lease {
  #owner
  #until=0
  constructor(now=Date.now) { this.now=now }
  get owner() {
    if (this.now()>=this.#until) this.#owner=undefined
    return this.#owner
  }
  check(id, claim=false) {
    if (typeof id!=='string' || !id || id.length>100) throw Error('VIEWER_REQUIRED')
    if (this.owner && this.owner!==id) throw Error('TAKEN_OVER')
    if (!claim && !this.owner) throw Error('TAKEOVER_REQUIRED')
  }
  renew(id, claim=false) {
    this.check(id,claim)
    this.#owner=id
    this.#until=this.now()+75000
  }
  release() { this.#owner=undefined }
}

export function deleteStep({history,session,archive,traceFile},seq,at) {
  const index=history.findIndex(e=>e.seq===seq && e.at===at)
  const entry=history[index]
  if (!entry?.ok || !['cli','studio'].includes(entry.source) || entry.cmd==='eval')
    throw Error('STEP_NOT_FOUND')
  const doc=documentFor(history.toSpliced(index,1),session)
  persistence.withRollback(traceFile?[traceFile]:[],()=>{
    if (traceFile) persistence.writeTrace(traceFile,doc,true)
    archive.persist(doc,{deletedSeq:seq})
  })
  history.splice(index,1)
}
