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

test('one user, two directories, one session name and project-specific runs',{timeout:120000},async t=>{
  const cwd=process.cwd(), cli=resolve('cli.js')
  const base=await mkdtemp(join(tmpdir(),'kit-global-'))
  const a=join(base,'one'), b=join(base,'two')
  await mkdir(a)
  await mkdir(b)
  process.chdir(a)
  const app=await singleCenter()
  let browser
  t.after(async()=>{
    await browser?.close()
    for(const name of ['shared','another'])await named(name,{cmd:'close',force:true}).catch(()=>{})
    await app.close()
    process.chdir(cwd)
    await rm(base,{force:true,recursive:true,maxRetries:15})
  })
  process.chdir(b)
  const second=await singleCenter()
  assert.equal(second.url,app.url)
  assert.equal(second.reused,true)
  const start=dir=>promisify(execFile)(process.execPath,[cli,'-s=shared','open','about:blank','--run=same'],{cwd:dir,windowsHide:true})
  const results=await Promise.allSettled([start(a),start(b)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,JSON.stringify(results))
  const list=await sessions({live:true})
  assert.equal(list.length,1)
  assert.equal(list[0].state,'running')
  const origin=list[0].projectDir
  const other=origin===a?b:a
  process.chdir(other)
  assert.equal((await named('shared',{cmd:'status'})).session,list[0].instance)
  assert.deepEqual(await closeAll(),{sessions:[]})
  await named('another',{cmd:'open',url:'about:blank'},{run:'same'})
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
  assert.equal(new URL(page.url()).searchParams.get('project'),list[0].projectId)
  await page.goto(app.url+'?studio=1')
  await filter.selectOption({label:origin})
  assert.equal(await page.locator('.task-title').innerText(),'shared')
  await page.getByAltText('shared 实时画面').waitFor()
  await named('shared',{cmd:'close'})
  const reopened=await named('shared',{cmd:'open',url:'about:blank'})
  assert.ok(reopened.ok)
  const replacement=(await sessions({live:true})).find(s=>s.name==='shared')
  assert.equal(replacement.projectDir,other)
  assert.notEqual(replacement.instance,list[0].instance)
  assert.equal((await named('another',{cmd:'status'})).name,'another')
})
