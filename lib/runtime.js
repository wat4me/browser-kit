import { setTimeout as sleep } from 'node:timers/promises'
import { frameName } from './perception.js'

export async function visibleFrames(page) {
  const visible = new Set([page.mainFrame()])
  for (const frame of page.frames()) {
    if (!visible.has(frame.parentFrame())) continue
    const el = await frame.frameElement().catch(() => null)
    if (!el) continue
    try {
      if (await el.evaluate(e => {
        const r = e.getBoundingClientRect()
        return e.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
          !e.closest('[aria-hidden=true]') && r.width>0 && r.height>0 &&
          r.bottom>0 && r.right>0 && r.left<innerWidth && r.top<innerHeight
      })) visible.add(frame)
    } finally { await el.dispose() }
  }
  return [...visible]
}

// Compare Page identity, never an index or URL. A late/background tab must not steal focus.
export async function listTabs(context,current,baseline,timeout) {
  const ms=Number(timeout ?? 0)
  if(timeout!=null && (!Number.isInteger(ms) || ms<1 || ms>30000))throw Error('INVALID_NUMBER')
  const before=baseline ?? new WeakSet(context.pages())
  const added=p=>!before.has(p)
  if(ms && !context.pages().some(added)){
    try { await context.waitForEvent('page',{predicate:added,timeout:ms}) }
    catch(error){ if(error.name!=='TimeoutError')throw error }
  }
  const pages=context.pages()
  const tabs=await Promise.all(pages.map(async(p,index)=>({
    index,active:p===current,added:added(p),title:await p.title().catch(()=>''),url:p.url()
  })))
  return {tabs,...(ms && !tabs.some(t=>t.added) ? {timedOut:true} : {})}
}

// Observe late masks and popups in the same interval. Never retry the action.
export async function settle(page, selector, {popup, probe=300, timeout=10000}={}) {
  const start = Date.now()
  let clearSince, mask
  for (;;) {
    const next = popup?.()
    if (next && !next.isClosed() && next !== page) {
      page = next
      clearSince = undefined
    }
    try {
      mask = false
      for (const f of await visibleFrames(page)) {
        if (await f.locator(selector).filter({visible:true}).count()) { mask=true; break }
      }
      if (mask || await page.evaluate(()=>document.readyState==='loading')) clearSince=undefined
      else clearSince ??= Date.now()
    } catch (error) {
      if (page.isClosed() && !popup) throw error
      clearSince=undefined
    }
    const now=Date.now()
    if (clearSince!=null && now-start>=probe && now-clearSince>=80) return {page}
    if (now-start>=timeout) return {page, warning:mask?'LOADING_TIMEOUT':'PAGE_NOT_READY'}
    // Keep the full observation window, without rounding its end up to a
    // polling interval. A new mask resets the clear interval as before.
    const remaining=clearSince==null ? 50 : Math.max(start+probe,clearSince+80)-now
    await sleep(Math.min(50,remaining))
  }
}

// Pick one scroll surface with room in the requested direction.
export async function scroll(page, frame, delta) {
  const frames = frame ? [frame] : (await visibleFrames(page)).reverse()
  for (const f of frames) {
    const moved = await f.evaluate(([x,y]) => {
      const root = document.scrollingElement
      const horizontal = !!x
      const candidates = []
      for (const el of document.querySelectorAll('*')) {
        if (el===root || el.closest('[aria-hidden=true]')) continue
        if (horizontal ? el.scrollWidth<=el.clientWidth : el.scrollHeight<=el.clientHeight) continue
        const style=getComputedStyle(el)
        if (!/^(auto|scroll|overlay)$/.test(horizontal?style.overflowX:style.overflowY)) continue
        const r=el.getBoundingClientRect()
        const w=Math.min(innerWidth,r.right)-Math.max(0,r.left)
        const h=Math.min(innerHeight,r.bottom)-Math.max(0,r.top)
        if (w>0 && h>0 && el.checkVisibility({opacityProperty:true,visibilityProperty:true}))
          candidates.push({el,area:w*h})
      }
      const targets=candidates.sort((a,b)=>b.area-a.area).map(c=>c.el)
      if (root) targets.push(root)
      for (const el of targets) {
        const before=horizontal?el.scrollLeft:el.scrollTop
        el.scrollBy({left:x,top:y,behavior:'instant'})
        const after=horizontal?el.scrollLeft:el.scrollTop
        if (before!==after) return {
          surface:el===root?'document':'container',before,after,
          extent:horizontal?el.scrollWidth-el.clientWidth:el.scrollHeight-el.clientHeight
        }
      }
      return false
    },delta)
    if (moved) return {moved:true,frameName:frameName(f),axis:delta[0]?'x':'y',...moved}
  }
  return {moved:false,frameName:frame?frameName(frame):undefined,axis:delta[0]?'x':'y'}
}
