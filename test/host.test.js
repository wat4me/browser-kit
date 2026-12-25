import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('browser survives CLI and subsequent client exits',{timeout:60000},async t=>{
  const cwd=await mkdtemp(join(tmpdir(),'bk-host-'))
  const probe=fileURLToPath(new URL('./host-probe.mjs',import.meta.url))
  const phase=arg=>execFileSync(process.execPath,[probe,arg],{cwd,windowsHide:true,encoding:'utf8',timeout:25000})
  t.after(async()=>{
    try { phase('stop') }
    finally { await rm(cwd,{recursive:true,force:true,maxRetries:15}) }
  })
  const {launcher,daemon}=JSON.parse(phase('start'))
  assert.notEqual(launcher,daemon)
  phase('check')
  phase('check')
})
