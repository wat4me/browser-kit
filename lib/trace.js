import { documentFor } from './record.js'
import { writeFile } from 'node:fs/promises'

export async function exportTrace(events, { md, path }) {
  const trace = md ? ['# Browser Kit','',...events.map(e =>
    '- '+e.at+' '+(e.source || 'sdk')+' · '+e.cmd+' · '+(e.ok?'OK':e.error || 'ERROR')+
    (e.target?.locator?' · '+JSON.stringify(e.target.framePath.map(f=>f.name))+' '+JSON.stringify(e.target.locator).replaceAll('<','&lt;'):'')+(e.category?' · '+e.category:'')+
    (e.before?' · '+e.before:'')+(e.after?' · '+e.after:''))].join('\n') : [...events]
  if (!path) return {trace}
  await writeFile(path,md ? trace : JSON.stringify(documentFor(trace,trace[0]?.session),null,2),{flag:'wx',mode:0o600})
  return {path}
}
