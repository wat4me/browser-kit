import { describe, frameName, perception, scanFrame, selector, summarize } from './perception.js'

function resetRegistry(r) {
  r.cache?.observer.disconnect()
  r.cache = null
  r.byRef.clear()
  r.byNode = new WeakMap()
}

function difference(lines,other) {
  const counts=new Map()
  for(const line of other)counts.set(line,(counts.get(line)||0)+1)
  const result=[]
  for(const line of lines){
    if(counts.get(line))counts.set(line,counts.get(line)-1)
    else if(result.length<12)result.push(line.slice(0,160))
  }
  return result
}

export function frameFailure(frame,error){
  if(frame?.isDetached() || /frame (?:was |has been )?detached/i.test(error.message))return Error('FRAME_DETACHED')
  if(/FRAME_NAVIGATED|execution context was destroyed|different context|cannot find context|most likely because of a navigation/i.test(error.message))return Error('FRAME_NAVIGATED')
  return error
}

export async function frameVisible(frame){
  for(let f=frame;f.parentFrame();f=f.parentFrame()){
    const owner=await f.frameElement()
    try {
      if(!await owner.evaluate(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
        !el.closest('[aria-hidden=true]') && el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0))return false
    } finally { await owner.dispose().catch(()=>{}) }
  }
  return true
}

function ranked(entries, limit, focused) {
  const sorted = [...entries.values()].sort((a,b)=>b.score-a.score)
  const selected = new Map()
  let sub = 0
  const mainCount = sorted.filter(entry=>!entry.frame.parentFrame()).length
  const subLimit=!focused && limit===85 ? limit-Math.min(25,mainCount) : limit
  for (const entry of sorted) {
    if (selected.size === limit) break
    if (entry.frame.parentFrame() && sub++>=subLimit && entry.score<=0) continue
    selected.set(entry.view.ref,entry.view)
  }
  return selected
}

async function enhance(active, input) {
  const {control} = input
  let priority=0
  for (const p of active) {
    if (!control.sensitive) {
      const args={...input,control:Object.freeze({...control})}
      const patch = await p.describeControl?.(args)
      const label = await p.resolveLabel?.(args) ?? patch?.label
      const role = await p.resolveRole?.(args) ?? patch?.role
      for (const [key,value] of Object.entries({label,role,description:patch?.description}))
        if (typeof value==='string') control[key]=value.slice(0,120)
    }
    const score = await p.rankControl?.({...input,control:Object.freeze({...control})})
    if (Number.isFinite(score)) priority+=score
  }
  return priority
}
const defaults = ['data-row-key','data-record-id','data-id','data-key','data-row-id','data-record-key','aria-rowindex','data-index']

export class Controls {
  #entries = new Map()
  #next = 1
  #baseline
  #tracking=new WeakMap()
  #registry=new WeakMap()
  #scan=0
  active = []

  constructor(recordKeys = [], plugin) {
    this.keys = [...new Set([...defaults, ...recordKeys, ...plugin.recordKeys])]
    this.selector = [selector, ...plugin.selectors].join(',')
    // Custom selectors can depend on arbitrary DOM or pseudo-class state.
    this.cacheable = !plugin.selectors.length && !plugin.privateSelectors.length && !plugin.modalSelectors.length
    this.config = {...perception(plugin),keys:this.keys}
  }

  async #frameOffset(frame) {
    let x=0,y=0
    for(let f=frame;f.parentFrame();f=f.parentFrame()){
      const owner=await f.frameElement()
      try {
        const off=await owner.evaluate(el=>{
          const r=el.getBoundingClientRect()
          return {x:r.left+el.clientLeft,y:r.top+el.clientTop}
        })
        x+=off.x;y+=off.y
      } finally { await owner.dispose().catch(()=>{}) }
    }
    return {x,y}
  }

  async clear() {
    this.#baseline=undefined
    const old = this.#entries
    this.#entries = new Map()
    const frames = new Set()
    const disposals = []
    for (const e of old.values()) {
      frames.add(e.frame)
      if (e.node) disposals.push(e.node.dispose().catch(() => {}))
    }
    for (const frame of frames) {
      const reg = this.#registry.get(frame)
      if (reg) disposals.push(reg.handle.evaluate(resetRegistry).catch(() => {}))
    }
    await Promise.all(disposals)
  }

  async handle(ref) {
    const entry = this.#entries.get(ref)
    if (!entry) throw Error('STALE_REF')
    if (entry.node) return entry.node
    if (entry.frame.isDetached()) throw Error('FRAME_DETACHED')
    const reg = this.#registry.get(entry.frame)
    if (!reg || reg.origin !== entry.origin) throw Error('STALE_REF')
    const js = await reg.handle.evaluateHandle((r, id) => r.byRef.get(id) ?? null, ref).catch(async error => {
      if (entry.frame.isDetached()) throw Error('FRAME_DETACHED')
      if (await entry.frame.evaluate(() => performance.timeOrigin).catch(() => null) !== entry.origin) throw Error('FRAME_NAVIGATED')
      const failure = frameFailure(entry.frame, error)
      throw failure === error ? Error('STALE_REF') : failure
    })
    const el = js.asElement()
    if (!el) {
      await js.dispose().catch(() => {})
      throw Error('STALE_REF')
    }
    entry.node = el
    return el
  }

  async scan(page, {diff=false,scope,preview=false,boxes=false,brief=false,compact=false,limit=scope ? 200 : 85,active=this.active}={}) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw Error('INVALID_LIMIT')
    const documents=[]
    const baseline=this.#baseline
    const context = []
    const old = this.#entries
    const entries = new Map()
    const added = [], changed = []
    const signals = new Set()
    const scanned=new Set()
    const refreshed=new Set()
    const hasControlHooks=active.some(p=>p.describeControl || p.resolveLabel || p.resolveRole || p.rankControl)
    let current
    try {
      for (const frame of page.frames()) {
        if(scope){
          let parent=frame
          while(parent && parent!==scope)parent=parent.parentFrame()
          if(!parent)continue
        }
        current=frame
        scanned.add(frame)
        if(!await frameVisible(frame))continue
        const name = frameName(frame)
        const {text,origin,...summary} = await frame.evaluate(summarize,{...this.config,collectText:!preview&&!brief})
        if (summary.dialogs.length) signals.add('modal')
        if (summary.loading) signals.add('mask')
        if (summary.alerts.length) signals.add('alert')
        const fields = Object.entries(summary).filter(([,v]) => v === true || v.length)
        const extra=Object.create(null)
        for (const p of active) {
          const value=await p.summarizeFrame?.({page,frame})
          if (value!=null) extra[p.name]=value
        }
        if (Object.keys(extra).length) fields.push(['plugins',extra])
        if (fields.length || brief) context.push({frame:name,...Object.fromEntries(fields)})
        if (brief) continue
        documents.push({frame,url:frame.url(),origin,text:typeof text==='string'?JSON.parse(text):text})
        let tracker=this.#tracking.get(frame)
        if(!preview && tracker?.origin!==origin){
          await tracker?.map.dispose().catch(()=>{})
          tracker={origin,map:await frame.evaluateHandle(()=>new WeakMap())}
          this.#tracking.set(frame,tracker)
        }
        let reg=this.#registry.get(frame)
        if(!preview && reg?.origin!==origin){
          await reg?.handle.dispose().catch(()=>{})
          reg={origin,handle:await frame.evaluateHandle(()=>({byRef:new Map(),byNode:new WeakMap()}))}
          this.#registry.set(frame,reg)
        }
        const scan=this.learning && !preview ? ++this.#scan : undefined
        // A full response still needs all live states, but can reuse verified
        // descriptions exactly like a diff. Projection happens after merging.
        const result = await frame.evaluate(scanFrame,[this.selector,this.config,preview?null:tracker.map,
          reg?.origin===origin?reg.handle:null,origin,scan,preview,this.#next,!!reg?.items,this.cacheable])
        let {items,nextId}=result
        if(result.packed){
          items=JSON.parse(items)
          // JSON omits unset optional states. Keep the SDK object shape stable.
          for(const item of items){
            for(const key of ['checked','expanded','selected','pressed'])
              if(!(key in item)) item[key]=undefined
          }
        }
        if(!preview){
          // Replay the old-to-new index mapping before applying changed items.
          const slots = result.order ? result.order.map((oldIndex,index)=>{
            const item=reg.items[oldIndex]
            return item && item.index!==index ? {...item,index} : item
          }) : result.incremental ? reg.items : []
          for (const index of result.removed) delete slots[index]
          for (const item of items) slots[item.index]=item
          reg.items=slots
          if(result.incremental) items=slots.filter(Boolean)
          this.#next=nextId
          refreshed.add(frame)
        }
        const offset=(preview || boxes) && frame.parentFrame() ? await this.#frameOffset(frame) : null
        const refs=[]
        for (const item of items) {
          const {index,id,ref,binding,visible,box,version,waitSelector,...info} = item
          if(scan)refs[index]=id
          const view = {ref,frame:name,...info}
          let priority=0
          if(hasControlHooks){
            let node=null
            if(!preview && reg?.origin===origin){
              const js=await reg.handle.evaluateHandle((r,key)=>r.byRef.get(key)??null,id).catch(()=>null)
              node=js?.asElement()??null
              if(!node)await js?.dispose().catch(()=>{})
            } else {
              const js=await frame.evaluateHandle(([s,idx])=>document.querySelectorAll(s)[idx]??null,[this.selector,index]).catch(()=>null)
              node=js?.asElement()??null
              if(!node)await js?.dispose().catch(()=>{})
            }
            try { priority=await enhance(active,{page,frame,node,control:view}) }
            finally { if(node)await node.dispose().catch(()=>{}) }
          }
          const score=priority+(view.inDialog?100:0)-(view.offscreen?10:view.obscured?5:0)
          if (preview || boxes) view.box = offset ? {x:offset.x+box.x,y:offset.y+box.y,width:box.width,height:box.height} : box
          entries.set(id, { frame, node: null, binding, view, score, version, waitSelector, origin })
        }
        if(scan)Object.assign(tracker,{refs,scan})
      }
      if (brief) return {brief:true,context,signals:[...signals]}
      if (preview) return {controls:[...entries.values()].map(e=>e.view),context,signals:[...signals],viewport:page.viewportSize()}
      const shown=ranked(entries,limit || Infinity,scope)
      for(const [id,entry] of entries)entry.shown=shown.has(id)
      let full = !diff || baseline?.page!==page || baseline.scope!==scope ||
        baseline.limit!==limit || documents.length!==baseline.documents.length ||
        documents.some(({frame,url,origin},i)=>{
          const prev=baseline.documents[i]
          return frame!==prev.frame || url!==prev.url || origin!==prev.origin
        })
      const removed=[],textChanges=[]
      if (!full) {
        for (const [ref,view] of shown) {
          if (!baseline.shown.has(ref)) added.push(view)
          else if (entries.get(ref).version!==old.get(ref)?.version) changed.push({...view,valueChanged:true})
          else if (JSON.stringify(baseline.shown.get(ref))!==JSON.stringify(view)) changed.push(view)
        }
        for (const ref of baseline.shown.keys()) if (!shown.has(ref)) removed.push(ref)
        const total=added.length+changed.length+removed.length
        full=total>60 || (total>15 && total>shown.size*0.6)
        documents.forEach(({frame,text},i)=>{
          const before=baseline.documents[i].text
          const added=difference(text,before),removed=difference(before,text)
          if(added.length || removed.length)textChanges.push({frame:frameName(frame),added,removed})
        })
      }
      if (scope) {
        const staleFrames = new Set()
        for (const [id, entry] of old) {
          if (!scanned.has(entry.frame) && !entry.frame.isDetached()) continue
          await entry.node?.dispose().catch(() => {})
          if (!refreshed.has(entry.frame)) staleFrames.add(entry.frame)
          old.delete(id)
        }
        for (const f of staleFrames) {
          const reg = this.#registry.get(f)
          if (reg) await reg.handle.evaluate(resetRegistry).catch(() => {})
        }
        this.#entries = new Map([...old, ...entries])
      } else {
        const disposals = []
        const staleFrames = new Set()
        for (const entry of old.values()) {
          if (entry.node) disposals.push(entry.node.dispose().catch(() => {}))
          if (!refreshed.has(entry.frame)) staleFrames.add(entry.frame)
        }
        for (const f of staleFrames) {
          const reg = this.#registry.get(f)
          if (reg) disposals.push(reg.handle.evaluate(resetRegistry).catch(() => {}))
        }
        await Promise.all(disposals)
        this.#entries = entries
      }
      this.#baseline={page,scope,limit,documents,shown}
      const result = full ? { controls: [...shown.values()] } : { added, changed, removed }
      if(textChanges.length)result.textChanges=textChanges
      if (shown.size<entries.size) result.omitted=entries.size-shown.size
      if (context.length) result.context = context
      if (signals.size) result.signals = [...signals]
      if(this.dump && (result.omitted || !full || compact)){
        try {
          result.snapshotFile=await this.dump({controls:[...ranked(entries,Infinity,scope).values()],context,signals:[...signals]})
        } catch { result.warnings=['SNAPSHOT_WRITE_FAILED'] }
      }
      return result
    } catch(error) {
      throw frameFailure(current,error)
    }
  }

  coverage(frame) {
    const tracker=this.#tracking.get(frame)
    return {tracking:tracker?.map,scan:tracker?.scan,lookup:index=>{
      const entry=this.#entries.get(tracker?.refs?.[index])
      if(entry?.frame===frame)return {shown:entry.shown,labeled:!!entry.view.label}
    }}
  }

  observation(ref) {
    const entry=this.#entries.get(ref)
    if(!entry)throw Error('STALE_REF')
    return entry
  }

  async target(ref, cmd, scope) {
    const entry = this.#entries.get(ref)
    const stale = () => { throw new Error('STALE_REF') }
    if (!entry) stale()
    if (scope && entry.frame !== scope) throw Error('FRAME_MISMATCH')
    const { binding } = entry
    const node = await this.handle(ref)
    const check = async () => {
      if(entry.frame.isDetached())throw Error('FRAME_DETACHED')
      const live = await node.evaluate(describe, this.config).catch(async error=>{
        if(entry.frame.isDetached())throw Error('FRAME_DETACHED')
        if(await entry.frame.evaluate(()=>performance.timeOrigin).catch(()=>null)!==entry.origin)throw Error('FRAME_NAVIGATED')
        const failure=frameFailure(entry.frame,error)
        throw failure===error ? Error('STALE_REF') : failure
      })
      if (live.binding !== binding || !await node.evaluate(el => el.isConnected).catch(stale)) stale()
      if (cmd && !live.visible) throw Error('TARGET_HIDDEN')
      if (cmd && live.disabled) throw new Error('DISABLED')
    }
    await check()
    if (!cmd) return node
    await node.scrollIntoViewIfNeeded({ timeout: 2000 })
    if (['click','rightclick','dblclick'].includes(cmd)) await node.click({ trial: true, timeout: 2000 })
    await check()
    return node
  }
}
