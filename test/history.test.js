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
  const url='data:text/html,'+encodeURIComponent(`<body style="background:blue">
    <button id="save" onclick="document.body.style.background='red'">Save</button><input id="subject">
    <style>.mask{position:absolute;top:100px;width:80px;height:80px}</style>
    <input class="mask" style="left:100px" type="password" id="pwd">
    <input class="mask" style="left:200px" autocomplete="one-time-code">
    <div class="mask" style="left:300px" data-private>Private</div>`)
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
  // Inspect the archived JPEGs themselves, including the highlighted before image.
  const store=(await import('../lib/runs.cjs')).default.forProject(dir)
  for(const side of ['before','after']){
    const path=store.imagePath('order',detail.sessions[0].sid,step.screenshots[side])
    const pixels=await page.evaluate(async data=>{
      const image=new Image()
      image.src='data:image/jpeg;base64,'+data
      await image.decode()
      const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d')
      ctx.drawImage(image,0,0)
      return [140,240,340,440].map(x=>Array.from(ctx.getImageData(x,140,1,1).data).slice(0,3).map(n=>n>128))
    },await readFile(path,'base64'))
    for(const masked of pixels.slice(0,3))assert.deepEqual(masked,[true,false,true])
    assert.deepEqual(pixels[3],side==='before'?[false,false,true]:[true,false,false])
  }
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

test('default auto-shots and manual screenshot archiving to Execution Center',{timeout:45000},async t=>{
  const cwd=process.cwd(), dir=await mkdtemp(join(tmpdir(),'bk-shots-'))
  process.chdir(dir)
  const {forProject}=(await import('../lib/runs.cjs')).default
  const store=forProject(dir)
  const url='data:text/html,'+encodeURIComponent('<button id="save">Save</button>')
  t.after(async()=>{
    await named('auto',{cmd:'close',force:true}).catch(()=>{})
    await named('manual',{cmd:'close',force:true}).catch(()=>{})
    process.chdir(cwd)
    await rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:150})
  })
  const autoOpen=await named('auto',{cmd:'open',url},{run:'auto-run'})
  assert.equal(autoOpen.ok,true)
  assert.equal((await named('auto',{cmd:'status'})).shots,true)
  assert.equal((await named('auto',{cmd:'click',ref:'e1'})).ok,true)
  // A command may not complete while its annotated before image is still
  // queued behind the after image, or before both archive links are readable.
  const live=store.detail('auto-run').sessions[0]
  const images=live.trace.steps.find(s=>s.action==='click').screenshots
  assert.notEqual(images.before,images.after)
  for(const file of [images.before,images.after]){
    const bytes=await readFile(store.imagePath('auto-run',live.sid,file))
    assert.equal(bytes.readUInt16BE(0),0xffd8)
    assert.equal(bytes.readUInt16BE(bytes.length-2),0xffd9)
  }
  await named('auto',{cmd:'close'})
  const autoDetail=store.detail('auto-run')
  const autoClick=autoDetail.sessions[0].trace.steps.find(s=>s.action==='click')
  assert.ok(autoClick?.screenshots?.before && autoClick?.screenshots?.after)

  const manualOpen=await named('manual',{cmd:'open',url},{run:'manual-run',shots:false})
  assert.equal(manualOpen.ok,true)
  assert.equal((await named('manual',{cmd:'status'})).shots,false)
  assert.equal((await named('manual',{cmd:'click',ref:'e1'})).ok,true)
  const out=join(dir,'shot.png')
  const shot=await named('manual',{cmd:'screenshot',path:out})
  assert.equal(shot.ok,true)
  const original=await readFile(out)
  const status=await named('manual',{cmd:'status'})
  const step=status.history.find(e=>e.cmd==='screenshot')
  assert.ok(step.after && step.after.endsWith('.png'))
  const fetched=await named('manual',{cmd:'image',file:step.after})
  assert.equal(fetched.ok,true)
  assert.ok(Buffer.from(fetched.data,'base64').equals(original))
  await rm(out)
  await named('manual',{cmd:'close'})
  const detail=store.detail('manual-run')
  const manualShots=detail.sessions.flatMap(s=>[...s.trace.steps,...s.trace.events].flatMap(t=>
    ['before','after'].flatMap(side=>t.screenshots?.[side]?[{action:t.action,side,file:t.screenshots[side]}]:[])))
  assert.equal(manualShots.length,1)
  assert.equal(manualShots[0].action,'screenshot')
  assert.equal(manualShots[0].side,'after')
  const archived=store.imagePath('manual-run',detail.sessions[0].sid,step.after)
  assert.ok((await readFile(archived)).equals(original))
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
