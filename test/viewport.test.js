import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { named } from '../lib/client.js'
import { focusPoint } from '../lib/focus.js'

test('caret follows nested fields and stays fixed for private content',async t=>{
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent(`<iframe style="margin:70px" srcdoc="<input><input type=password><textarea></textarea>"></iframe>`)
  const frame=page.frames()[1]
  const point=()=>focusPoint(page,'[data-private]')
  const input=frame.locator('input').first()
  await input.focus()
  const origin=await point()
  assert.ok(origin.x>70 && origin.y>70)
  await page.keyboard.insertText('hello')
  assert.ok((await point()).x>origin.x)
  await input.evaluate(el=>el.setAttribute('data-private',''))
  const hidden=await point()
  await page.keyboard.insertText('test')
  assert.deepEqual(await point(),hidden)
  await frame.locator('[type=password]').focus()
  const secret=await point()
  await page.keyboard.insertText('test')
  assert.deepEqual(await point(),secret)
  await frame.locator('textarea').focus()
  const line=await point()
  await page.keyboard.insertText('one\ntwo')
  assert.ok((await point()).y>line.y)
})

test('Studio overlays, zoom and IME composition preserve CLI refs and send committed text once',{timeout:60000},async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-viewport-'))
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  process.chdir(dir)
  const send=(cmd,params={})=>named('demo',{cmd,...params})
  t.after(async()=>{
    const result=await send('close').catch(e=>({error:e.message}))
    process.chdir(cwd)
    assert.equal(result.closed,true,JSON.stringify(result))
    await rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:150})
  })
  const html='<div role="button" style="width:380px;height:110px;padding:24px"><input style="width:250px;height:44px"></div>'
  const first=await send('open',{url:'data:text/html,'+encodeURIComponent(html)})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.goto((await send('show')).studio)
  await page.waitForFunction(()=>document.getElementById('preview').naturalWidth)
  await page.selectOption('#boxes','all')
  await page.waitForSelector('#overlay span')
  assert.deepEqual(await page.locator('#overlay span').allTextContents(),first.controls.map(c=>c.ref))
  await page.click('#larger')
  await page.selectOption('#boxes','hover')
  const image=page.locator('#preview')
  await image.hover({position:{x:55,y:33}})
  assert.deepEqual(await page.locator('#overlay span').allTextContents(),[first.controls[1].ref])
  assert.deepEqual((await send('snap',{diff:true})).added,[])
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  await page.selectOption('#boxes','all')
  await page.waitForSelector('#overlay .temporary')
  await image.click({position:{x:55,y:33}})
  await page.waitForFunction(()=>document.activeElement.id==='ime')
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5})
  await cdp.send('Input.insertText',{text:'中文测试'})
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await page.click('#toggle')
  await page.waitForSelector('#preview:not(.manual)')
  await send('snap')
  const result=await send('eval',{js:'document.querySelector("input").value'})
  assert.equal(result.result,'中文测试!')
  assert.doesNotMatch(JSON.stringify(await send('trace')),/中文测试|zhong/)
  assert.deepEqual(errors,[])
})
