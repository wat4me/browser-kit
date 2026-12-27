// Pass a pre-change checkout for a paired comparison on the same live DOM.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { createSession } from '../index.js'
import { controls } from './fixtures.mjs'

assert.ok(process.argv[2], 'Usage: node benchmark/incremental.mjs <baseline directory>')
const baseline=await import(pathToFileURL(resolve(process.argv[2],'index.js')))
const browser=await chromium.launch({channel:'chrome'})
const repeat=10
const rows=[]
try {
  for(const size of [20,100,500,1000]){
    const page=await browser.newPage()
    await page.setContent(controls(size).split('<script>')[0])
    const sessions=[baseline.createSession(page),createSession(page)]
    for(const mode of ['full','unchanged','rename','insert-remove']){
      const samples=[[],[]]
      for(let i=-2;i<repeat;i++){
        if(mode==='rename') await page.evaluate(i=>{
          document.querySelector('button').textContent=i%2?'Item 0001':'Updated 0001'
        },i)
        if(mode==='insert-remove') await page.evaluate(i=>{
          if(i%2) document.querySelector('#extra').parentElement.remove()
          else document.body.insertAdjacentHTML('beforeend','<section><button id="extra">Extra</button></section>')
        },i)
        const output=[]
        for(const j of i%2?[1,0]:[0,1]){
          const start=performance.now()
          output[j]=await sessions[j].send({cmd:'snap',limit:0,diff:mode!=='full'})
          if(i>=0) samples[j].push(performance.now()-start)
        }
        assert.deepEqual(output[1],output[0])
        if(mode==='rename') assert.equal(output[1].added.length,1)
        if(mode==='insert-remove') assert.equal(output[1][i%2?'removed':'added'].length,1)
      }
      const [before,after]=samples.map(a=>{
        a.sort((x,y)=>x-y)
        return {median:+((a[4]+a[5])/2).toFixed(2),p90:+a[8].toFixed(2)}
      })
      rows.push({size,mode,before,after,speedup:+(before.median/after.median).toFixed(2)})
    }
    await page.close()
  }
  console.log(JSON.stringify({node:process.version,browser:browser.version(),repeat,unit:'ms',rows},null,2))
} finally { await browser.close() }
