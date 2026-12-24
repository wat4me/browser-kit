// Only coordinates cross the frame boundary. Never mirror private field contents.
function caretOffset(el, privateSelectors) {
  const rect=el.getBoundingClientRect()
  const style=getComputedStyle(el)
  const start={x:el.clientLeft+parseFloat(style.paddingLeft),y:el.clientTop+parseFloat(style.paddingTop)}
  if (el.closest(privateSelectors) || el.matches('input[type=password],[autocomplete=one-time-code]')) return start
  if (el.isContentEditable) {
    const s=getSelection()
    if (!s?.focusNode || !el.contains(s.focusNode)) return start
    const range=document.createRange()
    range.setStart(s.focusNode,s.focusOffset)
    range.collapse(true)
    const caret=range.getClientRects()[0]
    return caret ? {x:caret.left-rect.left,y:caret.top-rect.top} : start
  }
  if (el.selectionStart==null || el.value.length>4096) return start
  const end=el.selectionDirection==='backward'?el.selectionStart:el.selectionEnd
  // Measure a local copy in an isolated shadow tree so the page layout stays intact.
  const host=document.createElement('div')
  host.style.cssText='position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;contain:strict'
  const mirror=document.createElement('div')
  host.attachShadow({mode:'closed'}).append(mirror)
  for (const key of ['font','letterSpacing','wordSpacing','lineHeight','textAlign','textIndent',
    'textTransform','direction','tabSize','padding','overflowWrap','wordBreak']) mirror.style[key]=style[key]
  Object.assign(mirror.style,{width:el.clientWidth+'px',boxSizing:'border-box',
    whiteSpace:el.tagName==='TEXTAREA' && el.wrap!=='off'?'pre-wrap':'pre'})
  const marker=document.createElement('span')
  marker.textContent=el.value.slice(end)||'\u200b'
  mirror.append(el.value.slice(0,end),marker)
  document.documentElement.append(host)
  try {
    const pos=marker.getClientRects()[0]
    if (!pos) return start
    const origin=mirror.getBoundingClientRect()
    return {x:el.clientLeft+pos.left-origin.left-el.scrollLeft,
      y:el.tagName==='INPUT'?(rect.height-pos.height)/2:el.clientTop+pos.top-origin.top-el.scrollTop}
  } finally { host.remove() }
}

export async function focusPoint(page, privateSelectors) {
  for (const frame of page.frames()) {
    const handle=await frame.evaluateHandle(()=>{
      if (!document.hasFocus()) return null
      let el=document.activeElement
      while (el?.shadowRoot?.activeElement) el=el.shadowRoot.activeElement
      if (el?.matches('textarea,input') || el?.isContentEditable) return el
      return null
    })
    try {
      const node=handle.asElement()
      if (!node) continue
      const box=await node.boundingBox()
      if (!box) continue
      const offset=await node.evaluate(caretOffset,privateSelectors)
      return {x:box.x+Math.max(0,Math.min(offset.x,box.width)),y:box.y+Math.max(0,Math.min(offset.y,box.height))}
    } finally { await handle.dispose() }
  }
  return null
}
