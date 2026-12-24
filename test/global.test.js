import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { chromium } from 'playwright'
import { singleCenter } from '../lib/center.js'
import { named, sessions, closeAll } from '../lib/client.js'
import runs from '../lib/runs.cjs'

test('same name in two projects, global Studio from a third directory',{timeout:120000},async t=>{
  const cwd=process.cwd(), cli=resolve('cli.js')
  const base=await mkdtemp(join(tmpdir(),'kit-global-'))
  const a=join(base,'one'), b=join(base,'two')
  await mkdir(a)
  await mkdir(b)
  process.chdir(base)
  const app=await singleCenter()
  let browser
  t.after(async()=>{
    await browser?.close()
    for(const dir of [a,b]){process.chdir(dir);await closeAll(true)}
    await app.close()
    process.chdir(cwd)
    await rm(base,{force:true,recursive:true,maxRetries:15})
  })
  process.chdir(b)
  const second=await singleCenter()
  assert.equal(second.url,app.url)
  assert.equal(second.reused,true)
  const start=dir=>promisify(execFile)(process.execPath,[cli,'-s=shared','open','about:blank','--run=same'],{cwd:dir,windowsHide:true})
  await Promise.all([start(a),start(b)])
  process.chdir(base)
  const list=await sessions({live:true})
  assert.equal(list.length,2)
  const origin=a,other=b
  const first=list.find(s=>s.projectDir===a),secondSession=list.find(s=>s.projectDir===b)
  assert.ok(list.every(s=>s.name==='shared' && s.state==='running'))
  assert.notEqual(first.instance,secondSession.instance)
  await assert.rejects(named('shared',{cmd:'status'}),/SESSION_NOT_RUNNING/)
  assert.deepEqual(await closeAll(),{sessions:[]})
  process.chdir(a)
  assert.equal((await named('shared',{cmd:'status'})).session,first.instance)
  process.chdir(b)
  assert.equal((await named('shared',{cmd:'status'})).session,secondSession.instance)
  process.chdir(base)
  const json=async route=>(await fetch(app.url+route)).json()
  const tasks=await json('api/runs')
  assert.equal(tasks.length,2)
  assert.equal((await json('api/live')).length,2)
  assert.equal((await fetch(app.url+'api/runs?id=same&project=../bad')).status,404)
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.goto(app.url)
  const filter=page.locator('#projectFilter')
  await filter.selectOption({label:origin})
  assert.equal(await page.locator('.task-title').innerText(),'shared')
  await page.locator('.star').click()
  await page.waitForSelector('.star[aria-pressed=true]')
  assert.ok(runs.forProject(origin).summary('same').favorite)
  assert.ok(!runs.forProject(other).summary('same').favorite)
  await page.locator('.detail-actions .primary').click()
  await page.waitForSelector('.review-nav')
  assert.equal(await page.locator('.review-nav h1').innerText(),'shared')
  assert.equal(new URL(page.url()).searchParams.get('project'),first.projectId)
  await page.goto(app.url+'?studio=1')
  await filter.selectOption({label:origin})
  assert.equal(await page.locator('.task-title').innerText(),'shared')
  await page.getByAltText('shared 实时画面').waitFor()
  await page.locator('.task-title').dblclick()
  const chosen=page.locator('.session-row button.chosen')
  await chosen.waitFor()
  assert.equal(await chosen.getAttribute('title'),a)
  await page.locator('.session-row button[title]').filter({hasText:'two'}).click()
  await page.locator('.session-row button.chosen').filter({hasText:'two'}).waitFor()
  assert.equal(await chosen.getAttribute('title'),b)
  process.chdir(a)
  assert.equal((await closeAll()).sessions[0].closed,true)
  const reopened=await named('shared',{cmd:'open',url:'about:blank'})
  assert.ok(reopened.ok)
  assert.notEqual((await named('shared',{cmd:'status'})).session,first.instance)
  process.chdir(b)
  assert.equal((await named('shared',{cmd:'status'})).session,secondSession.instance)
})
