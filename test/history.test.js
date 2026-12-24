import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { named } from '../lib/client.js'
import { launch } from '../index.js'

test('independent sessions, evidence, review, export and Mine', {timeout:45000},async t=>{
  const cwd=process.cwd(), dir=await mkdtemp(join(tmpdir(),'bk-archive-'))
  process.chdir(dir)
  const {historyCommand:run}=await import('../lib/history-cli.js')
  const {center}=await import('../lib/center.js')
  const url='data:text/html,'+encodeURIComponent('<button id="save">Save</button><input id="subject"><input type="password" id="pwd">')
  const browser=await chromium.launch({channel:'chrome'})
  let server
  t.after(async()=>{
    await browser.close()
    server?.close()
    process.chdir(cwd)
    await rm(dir,{recursive:true,force:true,maxRetries:6})
  })
  for(const name of ['author','reviewer']){
    const command=(cmd,extra={})=>named(name,{cmd,...extra},cmd==='open'?{run:'order',task:'Order approval',shots:true}:{})
    const data=await command('open',{url})
    try{
      assert.equal(data.runId,'order')
      assert.equal((await command('click',{ref:'e1'})).ok,true)
      assert.equal((await command('fill',{ref:'e2',value:'do-not-log'})).ok,true)
      assert.equal((await command('fill',{ref:'e3',value:'password-secret'})).ok,true)
      assert.equal((await command('click',{ref:'e500'})).category,'stale')
      await assert.rejects(run(['run','finish','order']))
    } finally {await command('close')}
  }
  const shots=await run(['run','shots','order'])
  const before=shots.find(e=>e.side==='before'&&e.action==='click')
  assert.ok(before)
  const evidence=[{...before,title:'Verify selection',result:'pass'}]
  await writeFile('review.json',JSON.stringify(evidence))
  assert.equal((await run(['run','evidence','order','review.json'])).count,1)
  await run(['run','finish','order','--result=pass','--summary=verified'])
  const detail=await run(['run','detail','order'])
  assert.equal(detail.status,'finished')
  assert.equal(detail.sessions.length,2)
  const step=detail.sessions[0].trace.steps.find(s=>s.action==='click')
  assert.equal(step.target.locator,'#save')
  assert.equal(step.target.unique,true)
  assert.equal(step.inputMode,'ref')
  assert.doesNotMatch(JSON.stringify(detail),/do-not-log|password-secret|#pwd|data:text/)
  const stats=await run(['mine'])
  assert.equal(stats.overview.traceCount,2)
  assert.equal(stats.overview.errorEvents,2)
  assert.ok(stats.strongEdges.some(e=>e.from.includes('save')&&e.to.includes('subject')))
  await run(['run','export','order','report.html'])
  assert.doesNotMatch(await readFile('report.html','utf8'),/password-secret|do-not-log/)
  const page=await browser.newPage()
  page.setDefaultTimeout(4500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  server=await center()
  assert.equal((await fetch(new URL('/api/runs',server.url))).status,403)
  await page.goto(server.url)
  const logo=await page.evaluate(()=>document.querySelector('link[rel=icon]').href)
  assert.match((await fetch(logo)).headers.get('content-type'),/^image\/svg\+xml/)
  await page.getByText('查看回放').first().click()
  await page.waitForSelector('#keyOnly')
  await page.click('#markEvidence')
  await page.fill('[name=caption]','Verified online')
  await Promise.all([page.waitForNavigation(),page.click('dialog button[type=submit]')])
  assert.equal((await run(['run','detail','order'])).evidence[0].title,'Verified online')
  await page.goto(pathToFileURL(join(dir,'report.html')).href)
  await page.waitForSelector('#keyOnly')
  assert.match(await page.evaluate(()=>getComputedStyle(document.querySelector('.brand'),'::before').backgroundImage),/data:image\/svg\+xml;base64,/)
  await page.click('#compare')
  await page.waitForFunction(()=>[...document.querySelectorAll('.shot-comparison img')].filter(img=>img.naturalWidth>0).length===2)
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>[...document.images].some(img=>img.naturalWidth>0))
  assert.equal(await page.locator('#keyOnly').isChecked(),true)
  assert.ok(await page.getByText('Verify selection',{exact:false}).count())
  await page.locator('#keyOnly').uncheck()
  await page.click('#next')
  assert.deepEqual(errors,[])
})

test('hook order, failure observation and custom summaries',async t=>{
  const calls=[]
  const b=await launch({plugins:[{name:'sample',detect:()=>true,beforeAction:()=>calls.push('before'),
    afterAction:()=>calls.push('after'),onError:()=>calls.push('error'),summarize:()=>({count:1})}]})
  t.after(()=>b.close())
  assert.equal((await b.send({cmd:'snap'})).plugins.sample.count,1)
  await assert.rejects(b.send({cmd:'click',ref:'e404'}),/STALE_REF/)
  assert.deepEqual(calls,['before','after','before','error'])
})
