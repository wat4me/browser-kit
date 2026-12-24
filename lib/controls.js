import { describe, frameName, perception, selector, summarize } from './perception.js'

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
  #scan=0
  active = []

  constructor(recordKeys = [], plugin) {
    this.keys = [...new Set([...defaults, ...recordKeys, ...plugin.recordKeys])]
    this.selector = [selector, ...plugin.selectors].join(',')
    this.config = {...perception(plugin),keys:this.keys}
  }

  async clear() {
    this.#baseline=undefined
    const old = this.#entries
    this.#entries = new Map()
    await Promise.all([...old.values()].map(e => e.node.dispose().catch(() => {})))
  }

  async scan(page, {diff=false,scope,preview=false,boxes=false,brief=false,compact=false,limit=scope ? 200 : 85,active=this.active}={}) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw Error('INVALID_LIMIT')
    const documents=[]
    const baseline=this.#baseline
    const context = []
    const old = this.#entries
    const entries = new Map()
    const allocated = []
    const added = [], changed = []
    const signals = new Set()
    const scanned=new Set()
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
        documents.push({frame,url:frame.url(),origin,text})
        let tracker=this.#tracking.get(frame)
        if(!preview && tracker?.origin!==origin){
          await tracker?.map.dispose().catch(()=>{})
          tracker={origin,map:await frame.evaluateHandle(()=>new WeakMap())}
          this.#tracking.set(frame,tracker)
        }
        const nodes = await frame.locator(this.selector).elementHandles()
        allocated.push(...nodes)
        // Compare in a single browser round trip per frame. Navigation makes
        // old handles unusable; in that case issue entirely fresh references.
        const previous = [...old].filter(([, entry]) => entry.frame === frame)
        const matches = previous.length ? await frame.evaluate(([before, after]) => {
          const indices = new Map(before.map((node, i) => [node, i]))
          return after.map(node => indices.get(node) ?? -1)
        }, [previous.map(([, entry]) => entry.node), nodes]).catch(() => []) : []
        const scan=this.learning && !preview ? ++this.#scan : undefined
        const details = await frame.evaluate(describe,[nodes,this.config,preview?null:tracker.map,origin,scan])
        const refs=[]
        for (const [i, node] of nodes.entries()) {
          const {binding,visible,box,version,waitSelector,...info} = details[i]
          if (!visible) continue
          // Match the actual node, even when multiple rows have identical labels.
          const candidate = previous[matches[i]]
          const ref = candidate?.[1].binding === binding ? candidate[0] : null
          const id = ref || (preview ? 'new'+entries.size : 'e' + this.#next++)
          if(scan)refs[i]=id
          const view = {ref:preview ? ref : id,frame:name,...info}
          const priority=active.length ? await enhance(active,{page,frame,node,control:view}) : 0
          const score=priority+(view.inDialog?100:0)-(view.offscreen?10:view.obscured?5:0)
          if (preview || boxes) view.box = frame.parentFrame() ? await node.boundingBox() : box
          entries.set(id, { frame, node, binding, view, score, version, waitSelector, origin })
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
        for (const [id, entry] of old) {
          if (!scanned.has(entry.frame) && !entry.frame.isDetached()) continue
          await entry.node.dispose().catch(() => {})
          old.delete(id)
        }
        this.#entries = new Map([...old, ...entries])
      } else {
        await this.clear()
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
    } finally {
      const retained = new Set([...this.#entries.values()].map(e => e.node))
      await Promise.all(allocated.filter(n => !retained.has(n)).map(n => n.dispose().catch(() => {})))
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
    const { node, binding } = entry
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
