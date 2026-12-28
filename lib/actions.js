import { scroll } from './runtime.js'
import { checkTarget, dispatchInput } from './input.js'
import { describeTarget } from './record.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, frameName } from './perception.js'
import { frameFailure, frameVisible } from './controls.js'

import { writes } from './commands.js'
export { writes, commands } from './commands.js'

export function frames(page, name) {
  if (!name) return page.frames()
  if (name === 'MAIN' || name === 'main') return [page.mainFrame()]
  const all = page.frames()
  const named = all.filter(f => frameName(f) === name)
  const matches = named.length ? named : all.filter(f => f.url().includes(name))
  if (matches.length !== 1) throw Error(matches.length ? 'AMBIGUOUS_FRAME' : 'FRAME_NOT_FOUND')
  return matches
}

export function masks(page, plugin) {
  const selector = ['[data-private]', 'input[type=password]', '[autocomplete=one-time-code]', ...plugin.privateSelectors].join(',')
  return page.frames().map(frame => frame.locator(selector))
}

function number(n,min,max) {
  n = Number(n)
  if (!Number.isInteger(n) || n < min || n > max) throw Error('INVALID_NUMBER')
  return n
}

async function resolve(page, controls, target, c, action, any = false) {
  if (!target || typeof target !== 'string') throw Error('TARGET_REQUIRED')
  const scope = any ? c.waitFrames : frames(page, c.frame)
  if (/^e\d+$/.test(target)) {
    const node = await controls.target(target, action, c.frame ? scope[0] : undefined)
    if (!action && !await node.isVisible()) throw Error('TARGET_NOT_FOUND')
    return node
  }
  for (const spec of controls.active) {
    const css = await spec.resolveTarget?.({page,frames:scope,target,cmd:c.cmd})
    if (css == null) continue
    if (typeof css !== 'string' || !css.trim()) throw Error('INVALID_PLUGIN_TARGET')
    target='css:'+css
    break
  }
  const options = { exact: !!c.exact }
  const found = []
  const css = target.startsWith('css:')
  if (css && action === 'upload') {
    const files = []
    for (const frame of scope) {
      const matches = frame.locator(target.slice(4)).and(frame.locator('input[type=file]'))
      files.push(...await matches.all())
    }
    if (files.length > 1) throw Error('AMBIGUOUS_TARGET')
    if (files.length) return files[0]
  }
  for (const frame of scope) {
    const locator = css ? frame.locator(target.slice(4))
      : target.startsWith('label:') ? frame.getByLabel(target.slice(6), options)
      : frame.getByText(target,options)
    const visible = locator.filter({visible:true})
    const count = await visible.count()
    if (count && any) return visible.first()
    if (count > 1 || (count && found.length)) throw Error('AMBIGUOUS_TARGET')
    if (count) found.push(visible)
  }
  if (!found.length) throw Error('TARGET_NOT_FOUND')
  return found[0]
}

async function waitUntil(test, timeout) {
  const end = Date.now() + number(timeout ?? 15000,1,30000)
  do {
    if (await test()) return
    await sleep(80)
  } while (Date.now() < end)
  throw Error('WAIT_TIMEOUT')
}

async function center(node) {
  await node.scrollIntoViewIfNeeded({timeout:2500})
  const box = await node.boundingBox()
  if (!box) throw Error('TARGET_NOT_FOUND')
  return [box.x + box.width/2, box.y + box.height/2]
}

export async function act(page, controls, plugin, c, record) {
  const {cmd, ref, value, frame, sel} = c
  const scope = cmd === 'wait-for' ? [] : frames(page, frame)
  const target = (name,action) => resolve(page,controls,name,c,action)
  const opts = {timeout:3000}
  async function describeNode(node) {
    const handle=node.elementHandle ? await node.elementHandle(opts) : node
    try { return await describeTarget(handle,plugin,undefined,controls.active) }
    finally { if (handle!==node) await handle.dispose() }
  }
  async function remember(key,node) {
    if (!record) return
    try { record[key]=await describeNode(node) }
    catch { (record.warnings ||= []).push('locator-unavailable') }
  }
  if (cmd === 'wait') return sleep(number(c.ms ?? 2000,0,30000))
  if (cmd === 'wait-loading') {
    const selector = controls.config.mask
    return waitUntil(async () => {
      for (const f of frames(page,frame)) if (await f.locator(selector).filter({visible:true}).count()) return false
      return true
    }, c.timeout)
  }
  if (cmd === 'wait-for') {
    if (!['visible','hidden',undefined].includes(c.state)) throw Error('INVALID_STATE')
    const original=/^e\d+$/.test(ref) ? controls.observation(ref) : null
    const originalNode=original ? await controls.handle(ref).catch(()=>null) : null
    let selector=original?.waitSelector
    if(original && originalNode && !selector && !original.frame.isDetached() && !original.view.sensitive){
      // Ancestor and plugin selectors are more expensive. Verify on demand only.
      const candidate=await describeTarget(originalNode,plugin,original.frame,controls.active).catch(()=>null)
      if(candidate?.unique && !candidate.positional && !candidate.shadow && candidate.source!=='path')
        selector=candidate.locator
    }
    return waitUntil(async () => {
      try {
        const candidates=frame ? frames(page,frame) : original ? [original.frame] : page.frames()
        if(original && original.frame.isDetached())throw Error('FRAME_DETACHED')
        if(original && !candidates.includes(original.frame))throw Error('FRAME_MISMATCH')
        const waitFrames=[]
        for(const f of candidates)if(await frameVisible(f))waitFrames.push(f)
        if(!waitFrames.length)return false
        if(original){
          const f=original.frame
          if(!waitFrames.includes(f))return false
          if(await f.evaluate(()=>performance.timeOrigin)!==original.origin)throw Error('FRAME_NAVIGATED')
          if(selector){
            const found=await f.locator(selector).filter({visible:true}).count()
            if(await f.evaluate(()=>performance.timeOrigin)!==original.origin)throw Error('FRAME_NAVIGATED')
            if(!found && originalNode && await originalNode.isVisible())throw Error('STALE_REF')
            return c.state==='hidden' ? found===0 : found>0
          }
        }
        await resolve(page,controls,ref,{...c,waitFrames},null,true)
        return c.state!=='hidden'
      } catch (e) {
        if(e.message==='FRAME_NOT_FOUND')return false
        if(e.message==='TARGET_NOT_FOUND')return c.state==='hidden'
        const failure=frameFailure(original?.frame,e)
        if(!original && ['FRAME_NAVIGATED','FRAME_DETACHED'].includes(failure.message))return false
        throw failure
      }
    }, c.timeout)
  }
  if (cmd === 'inspect') {
    const node = await target(ref)
    const {binding,visible,box,...info} = await node.evaluate(describe,controls.config)
    const targetInfo=await describeNode(node)
    return {element:info,box:targetInfo.box,target:targetInfo}
  }
  if (cmd === 'text') {
    const read = el => {
      if(!c.maskText)return c.html ? el.innerHTML(opts) : el.innerText(opts)
      return el.evaluate((root,secret)=>{
        const omit=secret+',script,style,noscript,input,textarea,select,[contenteditable],[role=textbox],[role=searchbox],[autocomplete=one-time-code],[aria-hidden=true]'
        for(let node=root;node;node=node.getRootNode().host)if(node.closest(omit))return ''
        const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
        const parts=[]
        while(walk.nextNode()){
          const parent=walk.currentNode.parentElement
          if(parent.closest(omit) || !parent.getClientRects().length ||
            !parent.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
          const text=walk.currentNode.data.trim()
          if(text)parts.push(text)
        }
        return parts.join('\n')
      },controls.config.private)
    }
    if (sel || ref) return {text:await read(await target(sel || ref))}
    const parts = []
    for (const f of scope) {
      const body = f.locator('body')
      if (await body.count()) parts.push(await read(body))
    }
    return {text:parts.join('\n')}
  }
  if (cmd === 'eval') {
    if (!c.js?.trim()) throw Error('EXPRESSION_REQUIRED')
    const expression = c.js.trim().replace(/;+$/, '')
    const raw = await scope[0].evaluate(
      '(async () => { const fn = (' + expression + '); return typeof fn === "function" ? fn(s=>document.querySelector(s),' +
      JSON.stringify(c.args ?? {}) + ') : fn })()')
    return {result:raw}
  }
  if (cmd === 'screenshot') {
    if ([!!sel,!!c.clip,!!c.fullPage].filter(Boolean).length>1) throw Error('INVALID_CLIP')
    let clip
    if (sel) {
      const el = await target(sel)
      await el.scrollIntoViewIfNeeded(opts)
      clip = await el.boundingBox()
      if (!clip) throw Error('TARGET_NOT_FOUND')
    } else if (c.clip) {
      const [x,y,width,height] = String(c.clip).split(',').map(Number)
      clip = {x,y,width,height}
    }
    if (clip) {
      const pad = number(c.padding ?? 0,0,4096)
      const {width,height} = page.viewportSize() || await page.evaluate(() => ({width:innerWidth,height:innerHeight}))
      const x = Math.max(0,clip.x-pad), y = Math.max(0,clip.y-pad)
      clip = {x,y,width:Math.min(width,clip.x+clip.width+pad)-x,height:Math.min(height,clip.y+clip.height+pad)-y}
      if (!(clip.width>0 && clip.height>0)) throw Error('INVALID_CLIP')
    }
    const path = c.path || 'screenshot-'+Date.now()+'.png'
    if (!/\.(png|jpe?g)$/i.test(path)) throw Error('INVALID_IMAGE_PATH')
    await page.screenshot({path,clip,fullPage:!!c.fullPage,mask:masks(page,plugin),timeout:10000})
    return {path}
  }
  if (cmd === 'scroll') {
    const direction = c.direction ?? 'down'
    const move = {up:[0,-550],down:[0,550],left:[-550,0],right:[550,0],top:[0,-1e8],bottom:[0,1e8]}
    const delta = Object.hasOwn(move,direction) ? move[direction] : [0,number(direction,-10000000,10000000)]
    const result=await scroll(page,frame && scope[0],delta)
    if (record) record.params={direction:Object.hasOwn(move,direction)?direction:delta[1],...result}
    return
  }
  if (cmd === 'press' || cmd === 'type') {
    if (frame && !await scope[0].evaluate(() => document.hasFocus() && document.activeElement?.tagName !== 'IFRAME')) throw Error('FRAME_NOT_FOCUSED')
    await controls.learning?.hit(controls,record,page)
    if (c.input==='cdp') { await dispatchInput(page,c); return }
    if (cmd === 'press') await page.keyboard.press(c.key ?? 'Enter')
    else await page.keyboard.insertText(value)
    return
  }
  if (!writes.has(cmd)) throw Error('UNKNOWN_COMMAND')
  let node
  try { node=await target(ref,cmd) }
  catch(error){
    if(controls.learning && /^e\d+$/.test(ref) && ['DISABLED','TARGET_HIDDEN'].includes(error.message)){
      const errNode=await controls.handle(ref).catch(()=>null)
      if(errNode)await controls.learning.observe(controls,record,errNode,ref)
    }
    throw error
  }
  const byRef=/^e\d+$/.test(ref)
  // A resolved ref is already in view. Read its learning sample alongside
  // the other read-only checks, and finish both before dispatch.
  const observation=controls.learning?.observe(controls,record,node,ref)
  if(!byRef || cmd==='upload') await observation
  if(cmd!=='upload'){
    // Ref resolution already scrolled and revalidated this exact handle.
    if (!byRef) await node.scrollIntoViewIfNeeded(opts)
    try { await checkTarget(node,cmd,controls.config) }
    finally { if(byRef) await observation }
  }
  if (record) {
    if (cmd!=='upload' && node.elementHandle) await node.scrollIntoViewIfNeeded(opts)
    const details=remember('target',node)
    if (c.captureTarget) await c.captureTarget(details.then(()=>record.target))
    else await details
    if (/^e\d+$/.test(ref)) await controls.target(ref,cmd,frame ? scope[0] : undefined)
  }
  if (cmd==='dblclick' || (c.input==='cdp' && cmd!=='drag')) {
    await dispatchInput(page,c,node,null,controls)
    return
  }
  switch(cmd) {
    case 'click': return node.click(opts)
    case 'rightclick': return node.click({...opts,button:'right'})
    case 'hover': return node.hover(opts)
    case 'fill': {
      if (typeof value !== 'string') throw Error('VALUE_REQUIRED')
      await node.fill(value,opts)
      if (!await node.evaluate((el,v) => el.isContentEditable || el.value === v,value)) throw Error('FILL_MISMATCH')
      return
    }
    case 'upload': {
      if (!c.files?.length) throw Error('FILES_REQUIRED')
      if (await node.evaluate(el => el.matches('input[type=file]'))) return node.setInputFiles(c.files,opts)
      const [chooser] = await Promise.all([page.waitForEvent('filechooser',opts),node.click(opts)])
      return chooser.setFiles(c.files,opts)
    }
    case 'drag': {
      const steps = number(c.steps ?? 22,2,200)
      const dest = await target(c.to,'drag')
      await controls.learning?.observe(controls,record,dest,c.to,'to')
      await dest.scrollIntoViewIfNeeded(opts)
      await checkTarget(dest,cmd,controls.config)
      await remember('to',dest)
      for (const id of [ref,c.to]) if (/^e\d+$/.test(id)) await controls.target(id,cmd,frame ? scope[0] : undefined)
      if(c.input==='cdp'){
        await dispatchInput(page,{...c,steps},node,dest,controls)
        return
      }
      const to = await center(dest), from = await center(node)
      await page.mouse.move(...from)
      await page.mouse.down()
      try { await page.mouse.move(...to,{steps}) } finally { await page.mouse.up() }
    }
  }
}
