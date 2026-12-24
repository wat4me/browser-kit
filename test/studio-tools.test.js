import './isolated-home.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm,writeFile,readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'
import { named,stateFile } from '../lib/client.js'
import { quickCommand } from '../lib/studio.js'

test('Studio parses quoted CLI arguments and limits viewer commands',()=>{
  assert.equal(quickCommand('fill "label:Full name" "hello world"').command.value,'hello world')
  assert.equal(quickCommand("fill e2 ''").command.value,'')
  assert.equal(quickCommand('snap --compact').write,false)
  for(const line of ['eval 1','upload e1 file','screenshot out.jpg','close','open file:///tmp','trace file','click "a'])
    assert.throws(()=>quickCommand(line))
})

test('Studio menu, quick commands, Trace, reconnection and session controls',{timeout:80000},async t=>{
  const cwd=process.cwd(),dir=await mkdtemp(join(tmpdir(),'kit-tools-'))
  const browser=await chromium.launch({channel:'chrome'})
  process.chdir(dir)
  t.after(async()=>{
    await browser.close()
    for(const name of ['first','second'])await named(name,{cmd:'close',force:true}).catch(()=>{})
    process.chdir(cwd)
    await rm(dir,{force:true,recursive:true,maxRetries:15})
  })
  const url='data:text/html,'+encodeURIComponent('<input id="name" aria-label="Name"><button>OK</button>')
  for(const name of ['first','second'])await named(name,{cmd:'open',url})
  const info=JSON.parse(await readFile(stateFile('first'),'utf8'))
  await writeFile(stateFile('gone'),JSON.stringify({...info,session:'gone',pid:spawnSync(process.execPath,['-e','']).pid}))
  const page=await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let streams=0
  page.on('request',req=>{if(req.url().endsWith('/stream'))streams++})
  await page.goto((await named('first',{cmd:'show'})).studio)
  await page.waitForSelector('#sessionList button')
  const menu=async id=>{
    if(!await page.locator('#moreTools').evaluate(el=>el.open))await page.click('#moreTools summary')
    await page.click('#'+id)
  }
  assert.equal((await named('first',{cmd:'status'})).shots,true)
  await menu('autoShots')
  await page.waitForFunction(()=>!document.querySelector('#autoShots').checked)
  assert.equal((await named('first',{cmd:'status'})).shots,false)
  await menu('autoShots')
  await menu('keepOpen')
  await page.waitForSelector('#keepOpen:enabled')
  const state=await named('first',{cmd:'status'})
  assert.ok(state.shots && state.keepOpen)
  await menu('showCommands')
  async function run(line){
    await page.fill('#quickInput',line)
    await page.press('#quickInput','Enter')
    await page.waitForSelector('#runQuick:enabled')
    return page.innerText('#quickResult')
  }
  assert.match(await run('snap --compact'),/Name/)
  assert.match(await run('click e2'),/请先接管/)
  await page.click('#toggle')
  await page.waitForSelector('#preview.manual')
  const snap=JSON.parse(await run('snap'))
  const id=snap.controls.find(c=>c.label==='Name').ref
  assert.equal(JSON.parse(await run('fill '+id+' "two words"')).executed,true)
  await page.press('#quickInput','ArrowUp')
  assert.match(await page.inputValue('#quickInput'),/two words/)
  assert.match(await run('click e9999'),/STALE_REF/)
  await menu('showTrace')
  await page.waitForSelector('#copyTrace:enabled')
  const doc=JSON.parse(await page.innerText('#traceBody'))
  assert.equal(doc.steps.find(s=>s.action==='fill').source,'studio')
  assert.ok(doc.events.some(e=>e.error==='STALE_REF'))
  assert.doesNotMatch(JSON.stringify(doc),/two words/)
  await page.click('#closeTrace')
  const old=streams
  const reconnect=page.waitForRequest('**/stream')
  await menu('reconnect')
  await reconnect
  assert.ok(streams>old)
  await page.waitForSelector('#preview.manual')
  await page.click('#hideQuick')
  await page.waitForFunction(()=>document.querySelector('#events').innerText.includes('STALE_REF'))
  await page.selectOption('#filter','fail')
  assert.equal(await page.locator('#events article:visible').count(),1)
  await page.selectOption('#filter','')
  await page.locator('#events').evaluate(el=>{el.style.maxHeight='120px';el.style.minHeight='0';el.scrollTop=100})
  const anchor=()=>page.locator('#events').evaluate(el=>{
    const top=el.getBoundingClientRect().top
    const first=[...el.children].find(row=>row.getBoundingClientRect().bottom>top)
    return [first.dataset.seq,Math.round(first.getBoundingClientRect().top-top)]
  })
  const before=await anchor()
  const count=await page.locator('#events article').count()
  await page.click('#capture')
  await page.waitForFunction(n=>document.querySelectorAll('#events article').length>n,count)
  assert.deepEqual(await anchor(),before)
  await page.click('#follow')
  assert.equal(await page.locator('#events').evaluate(el=>el.scrollTop),0)
  for(const label of ['清理会话 gone','关闭会话 second']){
    page.once('dialog',dialog=>dialog.accept())
    await page.getByLabel(label).click()
    await page.getByLabel(label).waitFor({state:'detached'})
  }
  await assert.rejects(readFile(stateFile('second')),{code:'ENOENT'})
  await page.click('#toggle')
  await page.waitForSelector('#preview:not(.manual)')
  const result=await named('first',{cmd:'snap'})
  assert.ok(result.previousHandoff.actions.some(a=>a.action==='fill'))
  assert.equal((await named('first',{cmd:'close'})).keptOpen,true)
  page.once('dialog',dialog=>dialog.accept())
  await page.getByLabel('关闭会话 first').click()
  await page.getByText('会话已关闭',{exact:true}).waitFor()
  await assert.rejects(readFile(stateFile('first')),{code:'ENOENT'})
  assert.deepEqual(errors,[])
})
