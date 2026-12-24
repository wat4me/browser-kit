import { createHash,randomUUID } from 'node:crypto'
import { appendFile,mkdir } from 'node:fs/promises'
import { resolve,dirname } from 'node:path'
import diagnostics from './trace/diagnostics.cjs'

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24)

// Runs in the target frame. Return a bounded structural description only.
function probe(el,{privateSelector,selector,tracking,scan,point}){
  const parent=n=>n.parentElement||n.getRootNode().host
  const secret=privateSelector+',input[type=password],[autocomplete=one-time-code]'
  let match,interactive
  for(let n=el;n;n=parent(n)){
    if(n.matches(secret))return null
    if(!match && n.matches(selector))match=n
    if(!interactive && (n.tabIndex>=0 || n.hasAttribute('role') ||
      (getComputedStyle(n).cursor==='pointer' && (!parent(n) || getComputedStyle(parent(n)).cursor!=='pointer'))))interactive=n
  }
  const target=match || interactive || el
  if(!target.isConnected || target.matches('body,html,iframe,frame'))return null
  const state=/^(?:(?:is|has)[-_])?(active|hover|focus|focused|disabled|enabled|checked|selected|open|closed|expanded|collapsed|loading|hidden|visible|invalid|valid|error|success|current)$/i
  function classes(n){
    const names=new Set()
    for(const raw of [...n.classList].slice(0,48)){
      if(raw.length>80 || !/^[a-zA-Z_][\w-]*$/.test(raw) || state.test(raw))continue
      const name=raw.replace(/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/gi,'N')
        .replace(/(?:^|[-_])(?:css|jsx|sc)-[\w-]+$/i,'')
        .replace(/__[a-zA-Z0-9]{6,}_[a-zA-Z0-9]+$/,'')
        .replace(/(?:--|__|[-_])(?:active|hover|focus(?:ed)?|disabled|checked|selected|open|expanded|collapsed|loading|hidden|current)$/i,'')
        .replace(/(?:^|[-_])[a-f\d]{6,}$/i,'-N').replace(/\d+/g,'N')
      if(name && !state.test(name))names.add(name)
    }
    return [...names].sort().slice(0,8)
  }
  const shape=(n,depth)=>{
    const value={tag:n.localName,classes:classes(n)}
    if(depth){
      const children=[]
      for(let i=0;i<Math.min(24,n.children.length);i++){
        const child=n.children[i]
        if(child.matches(secret+',script,style,template'))continue
        children.push(shape(child,depth-1))
        if(children.length===6)break
      }
      if(children.length)value.children=children
    }
    return value
  }
  const role=target.getAttribute('role')||''
  const semantic={
    role:/^[a-z-]{1,32}$/.test(role)?role:'',
    type:target.matches('input,button,select')?target.type:'',
    pointer:getComputedStyle(target).cursor==='pointer',
    focusable:target.tabIndex>=0,
    aria:['expanded','checked','selected','pressed','haspopup','controls','label','labelledby']
      .filter(k=>target.hasAttribute('aria-'+k))
  }
  const rect=target.getBoundingClientRect()
  const visible=target.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
    rect.width>0 && rect.height>0 && !target.closest('[aria-hidden=true]')
  const offscreen=rect.bottom<=0 || rect.right<=0 || rect.left>=innerWidth || rect.top>=innerHeight
  const hit=point?el:target.getRootNode().elementFromPoint?.(
    (Math.max(0,rect.left)+Math.min(rect.right,innerWidth))/2,
    (Math.max(0,rect.top)+Math.min(rect.bottom,innerHeight))/2)
  const blocked=!visible?'hidden':offscreen?'offscreen':
    target.matches(':disabled') || target.closest('[aria-disabled=true],[inert]')?'disabled':
    hit && !target.contains(hit) && !hit.contains(target) && !point?'obscured':null
  const previous=tracking?.get(target)
  return {shape:shape(target,2),semantic,blocked,matched:!!match,index:previous?.scan===scan?previous?.index:undefined}
}

async function withTarget(page,point,callback){
  let frame=page.mainFrame()
  let x=point?.x,y=point?.y
  while(frame){
    const handle=await frame.evaluateHandle(({x,y})=>{
      const find=root=>x==null?root.activeElement:root.elementFromPoint(x,y)
      let node=find(document)
      while(node?.shadowRoot){
        const child=find(node.shadowRoot)
        if(!child || child===node)break
        node=child
      }
      return node
    },{x,y})
    try {
      const node=handle.asElement()
      if(!node)return
      const inner=await node.contentFrame()
      if(!inner)return await callback(node)
      if(point){
        const pos=await node.evaluate((n,{x,y})=>{
          const r=n.getBoundingClientRect()
          return {x:(x-r.left)*n.offsetWidth/r.width-n.clientLeft,y:(y-r.top)*n.offsetHeight/r.height-n.clientTop}
        },{x,y})
        x=pos.x;y=pos.y
      }
      frame=inner
    } finally {await handle.dispose().catch(()=>{})}
  }
}

export class ControlLearning {
  #pending=new WeakMap()
  #file
  #session
  #source
  #lastSelector
  #lastRuleStamp
  constructor({dir='.browser-kit/.learning/samples',session=randomUUID(),source='sdk'}={}){
    this.#session=session
    this.#source=source
    this.#file=resolve(dir,session+'.jsonl')
  }
  async observe(controls,event,node,ref,side='target',mode){
    if(!event || !node)return
    let handle
    try {
      handle=node.elementHandle ? await node.elementHandle({timeout:400}) : node
      const frame=await handle.ownerFrame()
      if(!frame || frame.isDetached())return
      const {tracking,scan,lookup}=controls.coverage(frame)
      const props={privateSelector:controls.config.private,selector:controls.selector,tracking,scan,point:mode==='pointer'}
      const result=await handle.evaluate(probe,props)
      if(!result)return
      const {shape,semantic,blocked,matched,index}=result
      const known=matched && lookup(index)
      const reason=blocked || (known ? !known.shown?'omitted':known.labeled?'recognized':'unlabeled':
        matched?'not-observed':'not-discovered')
      if(controls.selector!==this.#lastSelector){
        this.#lastSelector=controls.selector
        this.#lastRuleStamp=hash(controls.selector)
      }
      const evidence={side,mode:mode||diagnostics.detectInputMode(ref)||'unknown',reason,matched:!!known,
        structureHash:hash(shape),semanticHash:hash(semantic),ruleStamp:this.#lastRuleStamp,shape,semantic}
      const pending=this.#pending.get(event)||[]
      pending.push(evidence)
      this.#pending.set(event,pending)
    } catch { /* A detached node is not evidence of a missed control. */ }
    finally {if(handle && handle!==node)await handle.dispose().catch(()=>{})}
  }
  async hit(controls,event,page,point){
    try {
      await withTarget(page,point,node=>this.observe(controls,event,node,null,'target',point?'pointer':'focus'))
    } catch { /* Observation must not interrupt input. */ }
  }
  async finish(event,source=this.#source){
    const samples=this.#pending.get(event)
    if(!samples)return
    this.#pending.delete(event)
    event.recognition=samples.map(({shape,semantic,...summary})=>summary)
    const rows=samples.map(sample=>JSON.stringify({version:1,session:this.#session,seq:event.seq,at:event.at,
      source,action:event.cmd,ok:event.ok,...sample}))
    try {
      await mkdir(dirname(this.#file),{recursive:true,mode:0o700})
      await appendFile(this.#file,rows.join('\n')+'\n',{mode:0o600})
    } catch {
      (event.warnings ||= []).push('LEARNING_WRITE_FAILED')
    }
  }
}
