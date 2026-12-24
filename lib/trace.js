import { documentFor } from './record.js'
import { writeFile } from 'node:fs/promises'

function code(value) {
  const text=String(value).replace(/[\r\n]+/g,' ')
  const fence='`'.repeat(1+Math.max(0,...(text.match(/`+/g)||[]).map(s=>s.length)))
  return fence+' '+text+' '+fence
}

function describe(lines,label,target) {
  if (!target || target.redacted) return
  const frames=(target.framePath || []).map(f=>f.name).join(' > ') || target.frameName || 'main'
  const badge=target.unique?'unique':target.visibleUnique?'visible only':'ambiguous'
  const count=target.matchCount==null?'':' · '+target.visibleCount+'/'+target.matchCount+' visible'
  lines.push('  - '+label+' '+code(target.locator||'unavailable')+' ['+badge+']'+count+' · '+code(frames))
  for(const f of target.framePath?.slice(1) || []) {
    if(f.locator) lines.push('    - Frame '+code(f.locator)+(f.unique && !f.positional?'':' (review)'))
  }
  for(const c of target.candidates?.slice(1) || []) {
    lines.push('    - '+code(c.locator)+' · '+c.visibleCount+'/'+c.matchCount+' visible'+(c.positional?' · positional':''))
  }
}

export function markdown(events) {
  const failed=events.filter(e=>!e.ok).length
  const lines=['# Browser Kit','',events.length+' records · '+failed+' failed · '+
    events.filter(e=>e.warnings?.length).length+' with warnings','']
  for (const [i,e] of events.entries()) {
    const parts=['#'+(e.seq??i+1),e.at,e.source||'sdk',e.cmd,e.ok?'OK':e.error||'ERROR']
    if (e.durationMs!=null) parts.push(e.durationMs+' ms')
    if (e.windowId!=null) parts.push('tab '+e.windowId+(e.afterWindowId!=null && e.afterWindowId!==e.windowId?' → '+e.afterWindowId:''))
    lines.push('- '+parts.join(' · '))
    describe(lines,e.cmd==='drag'?'From':'Target',e.target||e.from)
    describe(lines,'To',e.to)
    const p=e.params
    if (e.cmd==='scroll' && p?.moved!=null) lines.push('  - Scroll '+code(p.frameName||'auto')+' · '+p.axis+' · '+
      (p.moved?p.surface+' '+p.before+' → '+p.after+' px':'no movement'))
    if (p?.steps!=null) lines.push('  - Drag steps '+p.steps)
    if (e.cmd==='insert' && p?.count>1) lines.push('  - Input events × '+p.count)
    if (e.category || e.hint) lines.push('  - '+code([e.category,e.hint].filter(Boolean).join(' · ')))
    if (e.warnings?.length) lines.push('  - Review '+code(e.warnings.join(', ')))
    for (const side of ['before','after']) if (e[side]) lines.push('  - '+side+' '+code(e[side]))
  }
  return lines.join('\n')
}

export async function exportTrace(events, { md, path }) {
  const trace = md ? markdown(events) : [...events]
  if (!path) return {trace}
  await writeFile(path,md ? trace : JSON.stringify(documentFor(trace,trace[0]?.session),null,2),{flag:'wx',mode:0o600})
  return {path}
}
