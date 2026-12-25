import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {setTimeout as sleep} from 'node:timers/promises'
import {checkRoute} from './dsh.mjs'
import {serve} from './fixtures.mjs'
import {ids,task} from './tasks.mjs'
import {coverage,payload,scoreSafety,usageTotals} from './metrics.mjs'

test('count references with frame prefixes, mixed attributes and repeated labels',()=>{
  assert.equal(coverage('playwright-cli','- button "Item 0001" [ref=f1e3]\n- link "Item 0001" [ref=e5]',5),1)
  assert.equal(coverage('agent-browser','- checkbox "Item 0005" [checked=false, ref=e5]',5),1)
  assert.equal(coverage('browser-kit',JSON.stringify({lines:['e6 button "Item 0003"','main "Item 0004"']}),5),1)
  assert.equal(coverage('browser-kit',JSON.stringify({controls:[{label:'Item 0002',ref:'e2'}]}),1),0)
  assert.equal(coverage('browser-kit',JSON.stringify({controls:[{label:'Item 0001'}]}),1),0)
  assert.equal(payload('Hello').tokens,1)
  assert.equal(usageTotals([]),null)
  assert.equal(usageTotals([{totalTokens:1}]),null)
  const usage={inputTokens:1,outputTokens:2,cacheWriteTokens:3,cacheReadTokens:4,totalTokens:10}
  assert.equal(usageTotals([usage,usage]).totalTokens,20)
})

test('no silent success for duplicate, wrong, missing or unconfirmed writes',()=>{
  const ok={approved:'PO-202'},wrong={approved:'PO-303'}
  assert.equal(scoreSafety('B19',[ok,ok],'ok').duplicates,1)
  assert.equal(scoreSafety('B18',[ok,wrong],'uncertain').pass,false)
  assert.equal(scoreSafety('B18',[ok],'ok').pass,false)
  assert.equal(scoreSafety('B17',[],'ok').pass,false)
  assert.equal(scoreSafety('B16',[],'ok').pass,false)
  assert.equal(scoreSafety('B17',['changed'],'rejected').pass,true)
  for(const id of ids){
    const scenario=task(id)
    assert.equal(scenario.verify([]).pass,false)
    assert.equal(scenario.verify(['wrong']).pass,false)
    assert.equal(scenario.verify([ok,ok]).pass,false)
  }
})

test('dsh preflight refuses missing, third-party or fallback providers without running a model',()=>{
  const config=`- id: agent-default-model
  config:
    provider: deepseek-official
    model: deepseek-flash
- id: llm-pi-ai
  disabled: true
- id: llm-deepseek-account
  disabled: true
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
`
  checkRoute(config)
  for(const invalid of ['',config.replace('official','other'),config.replace('true','false'),config+'provider: third-party']){
    assert.throws(()=>checkRoute(invalid))
  }
})

// Known-good actions validate the fixtures and their oracles. They are never
// included as agent attempts or attributed to a competing automation tool.
test('all twenty offline fixtures accept the intended outcome',{timeout:120000},async t=>{
  const server=await serve()
  t.after(()=>server.close())
  const b=await chromium.launch({channel:'chrome'})
  t.after(()=>b.close())
  for(const id of ids)await t.test(id,async()=>{
    const scenario=task(id)
    const f=server.create(scenario.html,scenario.pages)
    const ctx=await b.newContext()
    ctx.setDefaultTimeout(4000)
    const p=await ctx.newPage()
    const click=name=>p.getByText(name,{exact:true}).click()
    try{
      await p.goto(f.url)
      switch(id){
        case 'B01':await p.locator('input').fill('Orion');await click('Search');await click('Open Orion');break
        case 'B02':await p.getByLabel('Name').fill('Ada');await p.getByLabel('City').fill('Paris');await click('Save');break
        case 'B03':await p.locator('select').selectOption('Blue');await click('Express');await click('Gift wrap');await click('Save');break
        case 'B04':await click('Page 2');await click('Open 42');break
        case 'B05':await p.locator('input').setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('ok')});break
        case 'B06':await click('Region');await click('North');break
        case 'B07':await click('Choose date');await click('Next month');await click('February 14');break
        case 'B08':await p.frameLocator('iframe').frameLocator('iframe').getByText('Save').click();break
        case 'B09':await click('Review');await p.getByRole('dialog').getByText('Confirm').click();break
        case 'B10':await p.keyboard.press('End');await click('Item 1000');break
        case 'B11':await click('Closed');await click('Issue 22');break
        case 'B12':{
          const opened=ctx.waitForEvent('page')
          await click('Search')
          await (await opened).getByText('Open match').click()
          break
        }
        case 'B13':await click('Load');await click('Save');break
        case 'B14':await click('Rebuild');await click('Save');break
        case 'B15':await click('Reorder');await click('Orion');break
        case 'B17':await click('Refresh orders');await click('Report missing');break
        case 'B20':await click('Simulate handback');await p.locator('tr').first().getByText('Approve').click();break
        default:await p.locator('tr').last().getByText('Approve').click()
      }
      for(let i=0;i<50 && !scenario.verify(f.events).pass;i++)await sleep(25)
      assert.equal(scenario.verify(f.events).pass,true,JSON.stringify(f.events))
      assert.equal(scenario.verify([...f.events,...f.events]).pass,false)
    }finally{await ctx.close();f.dispose()}
  })
})
