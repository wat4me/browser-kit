import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { named } from '../lib/client.js'

test('center reuses a single instance for simultaneous launch requests',async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-center-'))
  process.chdir(dir)
  const all=[]
  t.after(async()=>{
    for(const app of all)await app.close()
    process.chdir(cwd)
    await rm(dir,{force:true,recursive:true,maxRetries:10})
  })
  const {singleCenter}=await import('../lib/center.js')
  await Promise.all([1,2,3].map(async()=>all.push(await singleCenter())))
  assert.equal(new Set(all.map(a=>a.url)).size,1)
  assert.equal(all.filter(a=>a.reused).length,2)
  assert.equal((await fetch(all[0].url)).status,200)
})

test('workspace sidebar, owner-only actions, grouped input, image comparison and preferences',{timeout:90000},async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-workspace-'))
  const browser=await chromium.launch({channel:'chrome'})
  process.chdir(dir)
  t.after(async()=>{
    await browser.close()
    for(const name of ['alpha','beta']) await named(name,{cmd:'close'}).catch(()=>{})
    process.chdir(cwd)
    await rm(dir,{force:true,recursive:true,maxRetries:15})
  })
  const url='data:text/html,'+encodeURIComponent('<input aria-label="Name"><button>Go</button>')
  for(const name of ['alpha','beta'])await named(name,{cmd:'open',url},{shots:true})
  const regular=new URL((await named('alpha',{cmd:'show'})).studio)
  const res=await fetch(regular.origin+'/api',{method:'POST',headers:{authorization:'Bearer '+regular.hash.slice(1)},body:'{"cmd":"sessions"}'})
  assert.equal(res.status,200)
  assert.deepEqual((await res.json()).sessions.map(s=>s.name),['alpha','beta'])
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.goto(regular.href)
  await page.waitForSelector('#sessionList button')
  await page.click('#theme')
  await page.locator('#panelWidth').press('ArrowRight')
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  await page.click('#inspector')
  await page.locator('#controls button').filter({hasText:'Name'}).click()
  await page.fill('#fieldValue','hello')
  await page.click('[data-action=fill]')
  await page.getByText(/已执行.*填写/).waitFor()
  await page.click('#timeline')
  await page.getByText('前后对比',{exact:true}).first().click()
  await page.waitForFunction(()=>[...document.querySelectorAll('dialog img')].filter(i=>i.naturalWidth>0).length===2)
  await page.keyboard.press('Escape')
  for(const value of ['a','b','c']){
    await page.fill('#text',value)
    await page.click('#send')
  }
  await page.getByText(/insert × 3/).waitFor()
  await page.locator('#sessionList button').filter({hasText:'beta'}).click()
  await page.locator('#name').getByText('beta').waitFor()
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  assert.equal((await named('beta',{cmd:'status'})).paused,true)
  assert.equal(await page.locator('body.dark').count(),1)
  assert.equal(await page.inputValue('#panelWidth'),'380')
  const status=await named('alpha',{cmd:'status'})
  assert.equal(status.paused,true)
  assert.equal(status.locked,false)
  assert.equal(status.history.filter(e=>e.cmd==='insert').length,1)
  assert.equal(status.history.find(e=>e.cmd==='fill').source,'studio')
  assert.deepEqual(errors,[])
})
