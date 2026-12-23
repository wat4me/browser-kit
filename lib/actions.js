import { describeTarget } from './record.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, frameName } from './perception.js'

export const writes = new Set(['click','dblclick','rightclick','hover','fill','type','press','upload','drag','scroll'])
export const commands = new Set([...writes,'open','reload','snap','tab-new','tab-select','tab-list','tab-close',
  'wait','wait-loading','wait-for','inspect','text','eval','screenshot','pause','resume','close','trace'])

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
  const scope = frames(page, c.frame)
  if (/^e\d+$/.test(target)) {
    const node = await controls.target(target, action, c.frame ? scope[0] : undefined)
    if (!action && !await node.isVisible()) throw Error('TARGET_NOT_FOUND')
    return node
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
    return waitUntil(async () => {
      try {
        await resolve(page,controls,ref,c,null,true)
        return c.state !== 'hidden'
      } catch (e) {
        if (!['TARGET_NOT_FOUND','FRAME_NOT_FOUND','STALE_REF'].includes(e.message)) throw e
        return c.state === 'hidden'
      }
    }, c.timeout)
  }
  if (cmd === 'inspect') {
    const node = await target(ref)
    const {binding,visible,box,...info} = await node.evaluate(describe,controls.config)
    return {element:info,box:await node.boundingBox()}
  }
  if (cmd === 'text') {
    const read = el => c.html ? el.innerHTML(opts) : el.innerText(opts)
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
    await scope[0].evaluate(([x,y]) => window.scrollBy({left:x,top:y,behavior:'instant'}),delta)
    return
  }
  if (cmd === 'press' || cmd === 'type') {
    if (frame && !await scope[0].evaluate(() => document.hasFocus() && document.activeElement?.tagName !== 'IFRAME')) throw Error('FRAME_NOT_FOCUSED')
    if (cmd === 'press') await page.keyboard.press(c.key ?? 'Enter')
    else await page.keyboard.insertText(value)
    return
  }
  if (!writes.has(cmd)) throw Error('UNKNOWN_COMMAND')
  const node = await target(ref,cmd)
  if (record) {
    if (cmd!=='upload' && node.elementHandle) await node.scrollIntoViewIfNeeded(opts)
    if (c.captureTarget) await c.captureTarget()
    const handle = node.elementHandle ? await node.elementHandle(opts) : node
    try {
      record.target = await describeTarget(handle,plugin)
      if (record.target.redacted) delete record.target.locator
    } catch { record.warnings=['locator-unavailable'] }
    finally { if (handle !== node) await handle.dispose() }
    if (/^e\d+$/.test(ref)) await controls.target(ref,cmd,frame ? scope[0] : undefined)
  }
  switch(cmd) {
    case 'click': return node.click(opts)
    case 'rightclick': return node.click({...opts,button:'right'})
    case 'dblclick': return node.dblclick(opts)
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
      const to = await center(dest), from = await center(node)
      await page.mouse.move(...from)
      await page.mouse.down()
      try { await page.mouse.move(...to,{steps}) } finally { await page.mouse.up() }
    }
  }
}
