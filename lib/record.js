import { frameName } from './perception.js'
import diagnostics from './trace/diagnostics.cjs'

// Capture selector structure, never the input value, text content, URL or command arguments.
function locator(el, privateSelector) {
  const root = el.getRootNode()
  const stable = v => v && v.length < 96 && !/^(?:\d|rc-|react-|ext-gen|:r)|\d{6,}|[a-f0-9]{12,}/i.test(v)
  const tag = el.localName
  const kind = el.getAttribute('role') || tag
  if (el.closest(privateSelector) || el.matches('input[type=password],[autocomplete=one-time-code]'))
    return {kind,redacted:true}
  const candidates = new Map()
  const attrs = ['data-testid','data-test','data-qa','data-ai-id','id','name']
  function selectors(node) {
    const result=[]
    for (const attr of attrs) {
      const v=node.getAttribute(attr)
      if (stable(v)) result.push(attr==='id' ? '#'+CSS.escape(v) : node.localName+'['+attr+'="'+CSS.escape(v)+'"]')
    }
    return result
  }
  function check(css,source) {
    if (candidates.has(css)) return
    const matches=[...root.querySelectorAll(css)]
    if (!matches.includes(el)) return
    const visible=matches.filter(n=>n.checkVisibility({opacityProperty:true,visibilityProperty:true})&&n.getClientRects().length)
    candidates.set(css,{locator:css,source,matchCount:matches.length,unique:matches.length===1,
      visibleCount:visible.length,visibleUnique:visible.length===1 && visible[0]===el,positional:css.includes(':nth-of-type(')})
  }
  const direct=selectors(el)
  for (const css of direct) check(css,'attribute')
  if (![...candidates.values()].some(c=>c.unique)) {
    let parent=el.parentElement
    for (let i=0;parent && i<5;i++,parent=parent.parentElement) {
      const anchor=selectors(parent)[0]
      if (!anchor) continue
      for (const css of direct.length?direct:[tag]) check(anchor+' '+css,'ancestor')
      if ([...candidates.values()].some(c=>c.unique)) break
    }
  }
  const path=[]
  for(let current=el;current && path.length<6;current=current.parentElement) {
    if (current!==el && stable(current.id)) {path.unshift('#'+CSS.escape(current.id));break}
    const siblings = [...(current.parentElement?.children||[])].filter(n=>n.localName===current.localName)
    path.unshift(current.localName+(siblings.length>1?':nth-of-type('+(siblings.indexOf(current)+1)+')':''))
  }
  check(path.join(' > '),'path')
  return {kind,shadow:root!==document,candidates:[...candidates.values()]}
}

function choose(target) {
  if (target.redacted) return target
  // Prefer a verified identity over a selector that only works while clones are hidden.
  const score=c=>(c.unique?0:c.visibleUnique?10:20)+(c.positional?4:0)+
    ({plugin:0,attribute:1,ancestor:2,path:3}[c.source])
  const ranked=target.candidates.sort((a,b)=>score(a)-score(b))
  return {...target,...ranked[0]}
}

export async function describeTarget(node,plugin,frame,active=[]) {
  const hidden = ['[data-private]',...plugin.privateSelectors].join(',')
  const target = await node.evaluate(locator,hidden)
  const box = await node.boundingBox()
  const owner = frame || await node.ownerFrame()
  if (!target.redacted) for (const spec of active) {
    if (!spec.buildLocator) continue
    try {
      const css = await spec.buildLocator({node,frame:owner})
      if (typeof css!=='string' || !css.trim()) continue
      const visible = await node.evaluate((el,s) => {
        const matches=el.getRootNode().querySelectorAll(s)
        if (matches.length!==1 || matches[0]!==el) return null
        return !!(el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.getClientRects().length)
      },css)
      if (visible===null) continue
      target.candidates=target.candidates.filter(c=>c.locator!==css)
      target.candidates.unshift({locator:css,source:'plugin',matchCount:1,unique:true,
        visibleCount:Number(visible),visibleUnique:visible,positional:/:nth-|:first-|:last-/.test(css)})
      break
    } catch { target.pluginLocatorFailed=true }
  }
  const framePath=[]
  for(let f=owner;f;f=f.parentFrame()) {
    const part={name:frameName(f)}
    if(f.parentFrame()){
      const iframe=await f.frameElement()
      try {
        const {locator:css,unique,visibleUnique,positional}=choose(await iframe.evaluate(locator,hidden))
        Object.assign(part,{locator:css,unique,visibleUnique,positional})
      }
      finally { await iframe.dispose() }
    }
    framePath.unshift(part)
  }
  return {...choose(target),framePath,frameName:frameName(owner),box}
}

export function diagnose(error) {
  const code = /^[A-Z_]+$/.test(error.message) ? error.message : error.name==='TimeoutError'?'ACTION_TIMEOUT':'COMMAND_FAILED'
  if(code==='DOUBLE_CLICK_UNCERTAIN')return {error:code,category:'uncertain',executed:null,
    hint:'A click may have taken effect. Verify the record and page state before any further action. Do not replay.'}
  if(code==='WAIT_TIMEOUT' && error.newTabs?.length)return {error:code,category:'timeout',newTabs:error.newTabs,
    hint:'New tabs appeared. Check tab-list and select the intended tab before repeating the action.'}
  const hints = {
    OCCLUDED:['click-blocked','Inspect the overlay and active dialog before clicking again'],
    READ_ONLY:['read-only','Enable editing before filling this field'],
    NOT_EDITABLE:['not-editable','Select an input, textarea or editable element'],
    OFFSCREEN:['offscreen','Scroll the target and its containing frame into view'],
    TARGET_MOVED:['unstable','The target moved during hover. Take a new snapshot before acting.'],
    INVALID_INPUT_STRATEGY:['arguments','Choose playwright or cdp for a supported mouse or keyboard command'],
    FOCUS_LOST:['focus','Inspect the focused field before retrying'],
    UNSUPPORTED_KEY:['keyboard','Use Playwright for this key combination'],
    PAGE_CRASHED:['crash','Page replaced with a blank tab. Open the desired URL and inspect before retrying.'],
    STALE_REF:['stale','snap --diff'], AMBIGUOUS_TARGET:['ambiguous','Specify --frame or a unique selector'],
    DISABLED:['disabled','Inspect the control and its prerequisites'], TARGET_NOT_FOUND:['not-found','wait-for or snap'],
    TARGET_HIDDEN:['hidden','Check frame visibility'], FRAME_NOT_FOUND:['frame','snap'],
    FRAME_DETACHED:['frame','Frame was removed. Inspect the new frame tree with snap.'],
    FRAME_NAVIGATED:['frame','Document changed. Wait for navigation and take a new snapshot.'],
    AMBIGUOUS_FRAME:['frame','Use a unique frame name'], FRAME_MISMATCH:['frame','Check the frame of this ref'],
    FRAME_NOT_FOCUSED:['frame','Focus the field first'], PAUSED:['handoff','Wait for resume'],
    WAIT_TIMEOUT:['timeout','Inspect the loading state'], FILL_MISMATCH:['readback','Inspect the field before retrying'],
    NAVIGATION_TIMEOUT:['timeout','Check network reachability, proxy settings, or page load speed before retrying'],
    ACTION_TIMEOUT:['timeout','Check overlays and visibility before retrying']
  }
  if (/intercepts pointer events/i.test(error.message))return {error:'OCCLUDED',category:'click-blocked',hint:'Check overlays with snap'}
  const [category,hint] = hints[code] || [diagnostics.classifyError(error.message)]
  return {error:code,category,hint,...(error.blocker && {blocker:error.blocker})}
}

export function stepMetadata(command,event) {
  const mode = event.source==='studio'?'viewer':event.target?diagnostics.detectInputMode(command.ref):undefined
  const params={...event.params}
  if(command.input) params.input=command.input
  if (command.cmd==='wait') params.ms=Number(command.ms??2000)
  if (command.cmd.startsWith('tab-') && command.index!=null) params.tabIndex=Number(command.index)
  if (command.cmd==='upload') params.fileCount=command.files?.length
  if (command.cmd==='drag') params.steps=Number(command.steps??22)
  if (command.cmd==='press' && /^(Enter|Tab|Escape|Backspace|Arrow\w+)$/.test(command.key)) params.key=command.key
  if (mode) event.inputMode=mode
  if (Object.keys(params).length) event.params=params
  const warnings=new Set(event.warnings)
  for (const target of [event.target,event.to]) {
    if (!target || target.redacted) continue
    if (target.pluginLocatorFailed) warnings.add('plugin-locator-failed')
    if (target.positional) warnings.add('positional-locator')
    if (!target.unique) warnings.add(target.visibleUnique?'visible-only-locator':'ambiguous-locator')
    if (target.framePath?.slice(1).some(f=>!f.unique || f.positional)) warnings.add('unstable-frame-locator')
  }
  if (warnings.size) event.warnings=[...warnings]
}

export function documentFor(history,sessionId) {
  const steps=[],events=[]
  for (const e of history) {
    const {before,after,at,cmd,...rest} = e
    const base={...rest,ts:at,screenshots:{before,after}}
    if (!e.ok) events.push({...base,type:'error',cmd,message:e.error,screenshot:after})
    else if (cmd==='eval'||cmd==='dialog') events.push({...base,type:cmd,cmd,screenshot:after})
    else steps.push({...base,action:cmd})
  }
  return {version:1,sessionId,steps,events}
}
