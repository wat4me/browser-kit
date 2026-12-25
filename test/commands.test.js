import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { commands, help, writes } from '../lib/commands.js'
import { parseCommand } from '../lib/parse.js'
import { shouldEmit } from '../cli.js'
import { diagnose } from '../lib/record.js'

const cli=fileURLToPath(new URL('../cli.js',import.meta.url))
const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:10000})

test('command help matches executable actions and all named commands parse',()=>{
  const {commands:entries}=JSON.parse(help(['--json']))
  assert.deepEqual(new Set(entries.filter(d=>d.scope==='browser').map(d=>d.name)),commands)
  assert.deepEqual(new Set(entries.filter(d=>d.action).map(d=>d.name)),writes)
  for(const d of entries){
    const args=Array(d.min).fill('1')
    if(d.name==='eval')args.push('true')
    assert.equal(parseCommand([d.name,...args]).cmd,d.name)
    assert.ok(help(['--full']).includes(d.syntax))
    if(d.max!=null)assert.throws(()=>parseCommand([d.name,...Array(d.max+1).fill('1')]),/INVALID_ARGUMENTS/)
  }
})

test('version flags print the package version without starting a session',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  for(const flag of ['--version','-v']){
    const result=run(flag)
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.stdout.trim(),pkg.version)
  }
})

test('help and validation run without a browser or a session',()=>{
  const one=run('help','snap','--json')
  assert.equal(one.status,0,one.stderr)
  assert.deepEqual(JSON.parse(one.stdout).commands.map(d=>d.name),['snap'])
  assert.match(run('help','run').stdout,/evidence ID FILE/)
  assert.match(help(['sessions']),/browser-kit sessions/)
  assert.doesNotMatch(help(['sessions']),/--quiet/)
  const rejected=run('-s=missing','click','sensitive-label','--html','--quiet')
  assert.equal(rejected.status,1)
  assert.equal(JSON.parse(rejected.stdout).error,'INVALID_ARGUMENTS')
  assert.doesNotMatch(rejected.stdout+rejected.stderr,/sensitive-label/)
})

test('incompatible options, bad numbers and ambiguous inputs fail early',()=>{
  for(const input of [
    'snap --brief --diff','snap --brief --limit=0','snap --brief --compact','snap --html',
    'snap --limit=9007199254740992','snap --frame=a --frame=b','click e1 --timeout=1',
    'text e1 --sel=e2','status --limit=0','tab-select -1','tab-select','open','open about:blank --plugin=',
    'fill e1 --quiet','scroll down f --frame=g','wait-loading 10 --timeout=5','wait 30001',
    'wait-for e1 --state=gone','screenshot --clip=1,2,3','screenshot --full-page --sel=e1',
    'screenshot --padding=1','drag e1 e2 1','close --force=true','eval --fn=true false'
  ])assert.throws(()=>parseCommand(input.split(' ')),/INVALID_ARGUMENTS|VALUE_REQUIRED/,input)
  assert.throws(()=>parseCommand(['snap','--quiet'],{named:false}),/NAMED_SESSION_REQUIRED/)
})

test('literal text, repeated plugin paths and eval arguments survive parsing',()=>{
  assert.equal(parseCommand(['fill','e1','']).value,'')
  assert.equal(parseCommand(['fill','e1','--','--quiet','-f','--run=data']).value,'--quiet -f --run=data')
  assert.equal(parseCommand(['--plugin=a','--plugin=b','open','about:blank']).url,'about:blank')
  assert.equal(parseCommand(['eval','--fn=(f,args)=>args.val','--val=a=b']).args.val,'a=b')
  assert.equal(parseCommand(['close','-f']).force,true)
  assert.deepEqual(parseCommand(['show','--workspace']),parseCommand(['show']))
})

test('quiet suppresses clean success only',()=>{
  assert.equal(shouldEmit({ok:true,controls:[]},true),false)
  assert.equal(shouldEmit({ok:true},false),true)
  for(const item of [{ok:false},{warning:'FAILED'},{warnings:['MASK']},{keptOpen:true},
    {refreshRequired:true},{handoff:{}},{previousHandoff:{}}])
    assert.equal(shouldEmit({ok:true,...item},true),true)
})

test('navigation timeout diagnosis points to network/page load instead of overlays',()=>{
  const info=diagnose(Error('NAVIGATION_TIMEOUT'))
  assert.equal(info.error,'NAVIGATION_TIMEOUT')
  assert.equal(info.category,'timeout')
  assert.match(info.hint,/network|proxy|page load/i)
  assert.doesNotMatch(info.hint,/overlay|visibility/i)
})
