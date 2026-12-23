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
  const candidates = []
  for (const attr of ['data-testid','data-test','data-qa','id','name']) {
    const v = el.getAttribute(attr)
    if (stable(v)) candidates.push(attr==='id' ? '#'+CSS.escape(v) : tag+'['+attr+'="'+CSS.escape(v)+'"]')
  }
  const path=[]
  for(let current=el;current && path.length<6;current=current.parentElement) {
    if (current!==el && stable(current.id)) {path.unshift('#'+CSS.escape(current.id));break}
    const siblings = [...(current.parentElement?.children||[])].filter(n=>n.localName===current.localName)
    path.unshift(current.localName+(siblings.length>1?':nth-of-type('+(siblings.indexOf(current)+1)+')':''))
  }
  candidates.push(path.join(' > '))
  for(const selector of candidates) {
    const matches = [...root.querySelectorAll(selector)]
    const visible = matches.filter(n=>n.checkVisibility({opacityProperty:true,visibilityProperty:true})&&n.getClientRects().length)
    if(matches.length===1 || (visible.length===1 && visible[0]===el) || selector===candidates.at(-1))
      return {kind,locator:selector,unique:matches.length===1,visibleCount:visible.length,visibleUnique:visible.length===1,
        positional:selector.includes(':nth-of-type('),shadow:root!==document}
  }
}

export async function describeTarget(node,plugin,frame) {
  const hidden = ['[data-private]',...plugin.privateSelectors].join(',')
  const target = await node.evaluate(locator,hidden)
  const box = await node.boundingBox()
  const owner = frame || await node.ownerFrame()
  const framePath=[]
  for(let f=owner;f;f=f.parentFrame()) {
    const part={name:frameName(f)}
    if(f.parentFrame()){
      const iframe=await f.frameElement()
      try { part.locator=(await iframe.evaluate(locator,hidden)).locator }
      finally { await iframe.dispose() }
    }
    framePath.unshift(part)
  }
  return {...target,framePath,frameName:frameName(owner),box}
}

export function diagnose(error) {
  const code = /^[A-Z_]+$/.test(error.message) ? error.message : error.name==='TimeoutError'?'ACTION_TIMEOUT':'COMMAND_FAILED'
  const hints = {
    STALE_REF:['stale','snap --diff'], AMBIGUOUS_TARGET:['ambiguous','Specify --frame or a unique selector'],
    DISABLED:['disabled','Inspect the control and its prerequisites'], TARGET_NOT_FOUND:['not-found','wait-for or snap'],
    TARGET_HIDDEN:['hidden','Check frame visibility'], FRAME_NOT_FOUND:['frame','snap'],
    AMBIGUOUS_FRAME:['frame','Use a unique frame name'], FRAME_MISMATCH:['frame','Check the frame of this ref'],
    FRAME_NOT_FOCUSED:['frame','Focus the field first'], PAUSED:['handoff','Wait for resume'],
    WAIT_TIMEOUT:['timeout','Inspect the loading state'], FILL_MISMATCH:['readback','Inspect the field before retrying'],
    ACTION_TIMEOUT:['timeout','Check overlays and visibility before retrying']
  }
  if (/intercepts pointer events/i.test(error.message))return {error:'OCCLUDED',category:'click-blocked',hint:'Check overlays with snap'}
  const [category,hint] = hints[code] || [diagnostics.classifyError(error.message)]
  return {error:code,category,hint}
}

export function stepMetadata(command,event) {
  const mode = event.source==='studio'?'viewer':event.target?diagnostics.detectInputMode(command.ref):undefined
  const params={}
  if (command.cmd==='wait') params.ms=Number(command.ms??2000)
  if (command.cmd.startsWith('tab-') && command.index!=null) params.tabIndex=Number(command.index)
  if (command.cmd==='upload') params.fileCount=command.files?.length
  if (command.cmd==='drag') params.steps=Number(command.steps??22)
  if (command.cmd==='press' && /^(Enter|Tab|Escape|Backspace|Arrow\w+)$/.test(command.key)) params.key=command.key
  if (mode) event.inputMode=mode
  if (Object.keys(params).length) event.params=params
  if (event.target?.positional) event.warnings=['positional-locator']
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
