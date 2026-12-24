import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync,spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createSession, definePlugin } from '../index.js'

test('opt-in plugin controls, modal detection and custom record keys', async t => {
  const browser = await chromium.launch({channel:'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent('<div class="popup" data-order="10"><span class="act">Pay</span></div>')
  const snap = {cmd:'snap'}
  assert.deepEqual((await createSession(page).send(snap)).controls, [])
  const plugin = definePlugin({name:'test',selectors:['.act'],recordKeys:['data-order'],modalSelectors:['.popup']})
  const session = createSession(page,{plugins:[plugin]})
  const result = await session.send(snap)
  assert.deepEqual(result.signals,['modal'])
  assert.equal(result.controls[0].keyed,true)
  await page.locator('.popup').evaluate(el => el.dataset.order='20')
  await assert.rejects(session.send({cmd:'click',ref:'e1'}), /STALE_REF/)
  assert.throws(() => createSession(page,{plugins:[plugin,plugin]}), /DUPLICATE_PLUGIN/)
})

test('separate CLI processes share a page, Studio takes over and reviews evidence', {timeout:55000}, async t => {
  const cwd = mkdtempSync(join(tmpdir(),'kit-daemon-'))
  const cli = fileURLToPath(new URL('../cli.js',import.meta.url))
  const invoke = (...args) => {
    try {
      const output=execFileSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:20000})
      return output===''?null:JSON.parse(output)
    } catch (e) {
      if (e.status === 1 && e.stdout) return JSON.parse(e.stdout)
      throw e
    }
  }
  const call = (...args) => invoke('-s=check',...args)
  t.after(() => {
    if (existsSync(join(cwd,'.browser-kit','.sessions','check.json'))) call('close')
    rmSync(cwd,{recursive:true,force:true,maxRetries:5})
  })
  const plugin = fileURLToPath(new URL('../examples/orders.plugin.mjs',import.meta.url))
  const url = 'data:text/html,'+encodeURIComponent('<body style="margin:0"><button data-order-id="41" style="height:100px;width:200px" onclick="this.textContent=123">Approve</button><input type=password></body>')
  const opened = call('open',url,'--plugin='+plugin,'--shots','--run=review')
  assert.equal(opened.controls[0].keyed,true)
  const [listing]=invoke('sessions').sessions
  assert.deepEqual([listing.name,listing.state,listing.codeChanged],['check','running',false])
  assert.equal(call('snap','--brief','--quiet'),null)
  assert.equal(call('snap').controls[0].ref,opened.controls[0].ref)
  const {studio} = call('show')
  const address = new URL(studio)
  const endpoint = address.origin+'/api'
  assert.equal((await fetch(endpoint,{method:'POST'})).status,403)
  const headers = {authorization:'Bearer '+address.hash.slice(1)}
  assert.equal((await fetch(endpoint,{method:'POST',headers,body:'{"cmd":"close"}'})).status,403)
  const browser = await chromium.launch({channel:'chrome'})
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(studio)
  await page.waitForFunction(() => document.querySelector('#preview').naturalWidth > 0)
  await page.getByText('隐私遮挡').waitFor()
  await page.click('#inspector')
  await page.fill('#search','Approve')
  await page.locator('#controls button').first().click()
  await page.waitForSelector('#mark:visible')
  assert.equal(await page.locator('#controls button').count(),1)
  assert.equal(call('snap').controls[0].label,'Approve')
  await page.click('#timeline')
  await page.waitForSelector('#mark',{state:'hidden'})
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  const request=async(cmd,params={})=>(await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({cmd,viewer:'other',...params})})).json()
  assert.equal((await request('release')).error,'TAKEN_OVER')
  await page.reload()
  await page.getByRole('button',{name:'继续接管'}).waitFor()
  assert.equal((await request('pointer',{x:3,y:3})).error,'TAKEOVER_REQUIRED')
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth>0)
  await page.click('#capture')
  const row=page.locator('article').filter({hasText:'capture'}).first()
  await row.waitFor()
  const entry=call('status').history.find(e=>e.cmd==='capture')
  assert.equal((await request('delete-step',{seq:entry.seq,at:entry.at})).error,'TAKEN_OVER')
  page.once('dialog',dialog=>dialog.accept())
  await row.getByText('删除').click()
  await row.waitFor({state:'detached'})
  assert.equal(call('trace').trace.some(e=>e.seq===entry.seq),false)
  const other = await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({cmd:'resume',viewer:'other'})})
  assert.equal((await other.json()).error,'TAKEN_OVER')
  assert.equal(call('click','e1','--no-wait').error,'PAUSED')
  const waiter=spawn(process.execPath,[cli,'-s=check','snap','--brief'],{cwd,windowsHide:true,timeout:15000})
  const done=once(waiter,'close')
  let output=''
  waiter.stdout.on('data',chunk=>{output+=chunk})
  assert.match(String((await once(waiter.stderr,'data'))[0]),/PAUSED_BY_HUMAN/)
  await page.locator('#preview').click({position:{x:30,y:30}})
  await page.getByText(/pointer/).first().waitFor()
  await page.fill('#note','done privately')
  await page.click('#toggle')
  await page.waitForSelector('#preview:not(.manual)')
  assert.equal((await done)[0],0)
  assert.equal(JSON.parse(output).previousHandoff.note,'done privately')
  assert.equal(call('snap','--brief','--quiet').previousHandoff.note,'done privately')
  assert.equal(call('press','Enter').error,'HANDOFF_REQUIRES_SNAP')
  const fresh = call('snap')
  assert.equal(fresh.controls[0].label,'123')
  assert.equal(fresh.previousHandoff.note,'done privately')
  assert.equal(fresh.previousHandoff.counts.click,1)
  assert.equal(call('click','e1').error,'STALE_REF')
  await page.locator('#events button').first().click()
  await page.waitForSelector('#live:visible')
  await page.click('#live')
  await page.getByText('隐私遮挡').waitFor()
  const animated = 'data:text/html,'+encodeURIComponent('<div>Live</div><script>setInterval(()=>document.body.innerText=Date.now(),80)</script>')
  assert.equal(call('tab-new',animated).ok,true)
  await page.getByText('CDP 实时流').waitFor()
  const src = await page.locator('#preview').getAttribute('src')
  await page.waitForFunction(old => document.querySelector('#preview').src !== old,src)
  await page.click('#toggle')
  await page.waitForSelector('#tabs:visible')
  await page.selectOption('#tabs',{index:0})
  await page.getByText('隐私遮挡').waitFor()
  await page.selectOption('#tabs',{index:1})
  await page.getByText('CDP 实时流').waitFor()
  await page.click('#toggle')
  await page.waitForSelector('#preview:not(.manual)')
  assert.equal(call('snap').previousHandoff.actions.filter(a=>a.action==='select-tab').length,2)
  assert.equal(call('tab-close').ok,true)
  await page.getByText('隐私遮挡').waitFor()
  await page.close()
  assert.equal(call('close').closed,true)
  assert.deepEqual(invoke('sessions').sessions,[])
  assert.equal(call('snap').error,'SESSION_NOT_RUNNING')
  assert.match(call('trace','--md').trace,/studio · pointer · OK/)
  const report = invoke('--run=review','--report')
  assert.doesNotMatch(JSON.stringify(report),/done privately|data:text/)
  const ev = report.events.find(e => e.cmd === 'pointer')
  for (const file of [ev.before,ev.after]) {
    assert.equal(readFileSync(join(cwd,'.browser-kit','review',file)).readUInt16BE(),0xffd8)
  }
})
