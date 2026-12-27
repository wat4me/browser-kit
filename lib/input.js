import { describe } from './perception.js'

const keys={Backspace:8,Tab:9,Enter:13,Escape:27,Space:32,PageUp:33,PageDown:34,End:35,Home:36,
  ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Delete:46}
const mods={Alt:1,Control:2,Meta:4,Shift:8}

async function press(send,chord) {
  const parts=chord.split('+')
  const key=parts.pop()
  let modifiers=0
  for (const name of parts) {
    if (!Object.hasOwn(mods,name)) throw Error('UNSUPPORTED_KEY')
    modifiers|=mods[name]
  }
  const letter=/^[a-z]$/i.test(key), digit=/^\d$/.test(key)
  if (!letter && !digit && !Object.hasOwn(keys,key)) throw Error('UNSUPPORTED_KEY')
  const code=letter?'Key'+key.toUpperCase():digit?'Digit'+key:key
  const windowsVirtualKeyCode=letter||digit?key.toUpperCase().charCodeAt(0):keys[key]
  const value=key==='Space'?' ':letter && (modifiers&8)?key.toUpperCase():key
  const text=modifiers&7?'':key==='Enter'?'\r':value.length===1?value:''
  const data={key:value,code,windowsVirtualKeyCode,modifiers}
  try { await send('dispatchKeyEvent',{...data,type:text?'keyDown':'rawKeyDown',text}) }
  finally { await send('dispatchKeyEvent',{...data,type:'keyUp'}).catch(()=>{}) }
}

export async function checkTarget(node,cmd,config) {
  const issue=await node.evaluate((el,{cmd,privateSelector})=>{
    if (!el.isConnected) return {code:'STALE_REF'}
    if (el.matches(':disabled,.is-disabled,.ant-btn-disabled') || el.closest('[aria-disabled=true],[inert]')) return {code:'DISABLED'}
    if (cmd==='fill') {
      if (el.readOnly || el.closest('[aria-readonly=true]')) return {code:'READ_ONLY'}
      if (!el.isContentEditable && !el.matches('textarea,input:not([type=file],[type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=hidden])'))
        return {code:'NOT_EDITABLE'}
    }
    if (!el.checkVisibility({visibilityProperty:true,opacityProperty:true}) || el.closest('[aria-hidden=true]'))
      return {code:'TARGET_HIDDEN'}
    const r=el.getBoundingClientRect()
    const x=(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2
    const y=(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2
    const hit=el.getRootNode().elementFromPoint(x,y)
    if (hit && !el.contains(hit) && !hit.contains(el) && !el.matches('input[type=checkbox],input[type=radio]'))
      return {code:'OCCLUDED',blocker:hit.closest(privateSelector)?'private':hit.localName}
  },{cmd,privateSelector:config.private})
  if (issue) throw Object.assign(Error(issue.code),{blocker:issue.blocker})
}

async function point(page,node) {
  const box=await node.boundingBox()
  const vp=page.viewportSize() || await page.evaluate(()=>({width:innerWidth,height:innerHeight}))
  if (!box || box.x>=vp.width || box.y>=vp.height || box.x+box.width<=0 || box.y+box.height<=0)
    throw Error('OFFSCREEN')
  return {x:(Math.max(0,box.x)+Math.min(vp.width,box.x+box.width))/2,
    y:(Math.max(0,box.y)+Math.min(vp.height,box.y+box.height))/2}
}

// Playwright's high-level dblclick sends both presses without an intervening
// identity check. Use its mouse API so both backends share the checked sequence.
export async function dispatchInput(page,c,node,dest,controls) {
  const session=c.input==='cdp' ? await page.context().newCDPSession(page) : null
  const send=(method,data)=>session.send('Input.'+method,data)
  let pinned, dispatched=false
  try {
    if (c.cmd==='press') return await press(send,c.key??'Enter')
    if (c.cmd==='type') {
      if (typeof c.value!=='string') throw Error('VALUE_REQUIRED')
      return await send('insertText',{text:c.value})
    }
    if (c.cmd==='fill' && typeof c.value!=='string') throw Error('VALUE_REQUIRED')
    // A locator can resolve to a replacement button between the two presses.
    if(c.cmd==='dblclick' && node.elementHandle){
      pinned=await node.elementHandle({timeout:2000})
      node=pinned
    }
    const binding=pinned && (await pinned.evaluate(describe,controls.config)).binding
    await node.scrollIntoViewIfNeeded({timeout:2000})
    await checkTarget(node,c.cmd,controls.config)
    await node.hover({trial:true,timeout:2000})
    const from=await point(page,node)
    const to=dest?await point(page,dest):from
    const mouse=(type,pos,options={})=>{
      if(session)return send('dispatchMouseEvent',{type,...pos,...options})
      if(type==='mouseMoved')return page.mouse.move(pos.x,pos.y)
      const {button,clickCount}=options
      return type==='mousePressed'?page.mouse.down({button,clickCount}):page.mouse.up({button,clickCount})
    }
    await mouse('mouseMoved',from)
    if (c.cmd==='hover') return
    const button=c.cmd==='rightclick'?'right':'left'
    for(let clickCount=1;clickCount<=(c.cmd==='dblclick'?2:1);clickCount++){
      // Include parent-frame occlusion and actionability after the first click.
      if(clickCount===2)await node.hover({trial:true,timeout:2000})
      // Both hover and the first click may move or recycle a row.
      for(const [el,id,expected] of [[node,c.ref,from],[dest,c.to,to]]){
        if(!el)continue
        if(/^e\d+$/.test(id))await controls.target(id)
        if(el===pinned && (await el.evaluate(describe,controls.config)).binding!==binding)throw Error('STALE_REF')
        await checkTarget(el,c.cmd,controls.config)
        const actual=await point(page,el)
        if(Math.abs(actual.x-expected.x)>1 || Math.abs(actual.y-expected.y)>1)throw Error('TARGET_MOVED')
      }
      const opts={button,clickCount}
      let pos=from
      try {
        dispatched=true
        await mouse('mousePressed',from,{...opts,buttons:button==='right'?2:1})
        if (dest) for(let i=1;i<=c.steps;i++){
          pos={x:from.x+(to.x-from.x)*i/c.steps,y:from.y+(to.y-from.y)*i/c.steps}
          await mouse('mouseMoved',pos,{button,buttons:1})
        }
      } finally { await mouse('mouseReleased',pos,{...opts,buttons:0}) }
    }
    if(c.cmd==='fill'){
      const selected=await node.evaluate(el=>{
        if(el.getRootNode().activeElement!==el) return false
        if(el.isContentEditable) getSelection().selectAllChildren(el)
        else el.select()
        return true
      })
      if (!selected) throw Error('FOCUS_LOST')
      if (c.value) await send('insertText',{text:c.value})
      else await press(send,'Backspace')
      if (!await node.evaluate((el,v)=>(el.isContentEditable?el.innerText:el.value)===v,c.value)) throw Error('FILL_MISMATCH')
    }
  } catch(error) {
    if(dispatched && c.cmd==='dblclick')throw Error('DOUBLE_CLICK_UNCERTAIN',{cause:error})
    throw error
  } finally {
    await pinned?.dispose().catch(()=>{})
    await session?.detach().catch(()=>{})
  }
}
