import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { Controls } from '../lib/controls.js'
import { combinePlugins } from '../lib/plugins.js'
import { scanFrame } from '../lib/perception.js'

test('diff reuses stable descriptions, sends patches and matches forced rescans',async t=>{
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const actual=new Controls([],combinePlugins([]))
  const expected=new Controls([],combinePlugins([]))
  expected.cacheable=false
  const frame=page.mainFrame()
  const evaluate=frame.evaluate.bind(frame)
  let stats
  frame.evaluate=async (fn,args)=>{
    const result=await evaluate(fn,args)
    if(fn===scanFrame && args[9]) stats=[result.incremental,result.described,result.items.length]
    return result
  }
  async function compare(options={}){
    const opts={diff:true,boxes:true,...options}
    const result=await actual.scan(page,opts)
    assert.deepEqual(result,await expected.scan(page,opts))
    assert.ok(!JSON.stringify(result).includes('not-for-output'))
    return result
  }
  await page.setContent('<style>button{width:120px}</style><button id="go">Run</button><input><input type="checkbox"><input type="password"><div id="host"></div>')
  await compare()
  assert.deepEqual(stats,[false,4,4])
  assert.equal((await compare({diff:false})).controls.length,4)
  assert.deepEqual(stats,[true,0,0])
  await compare()
  assert.deepEqual(stats,[true,0,0])
  await page.evaluate(()=>document.querySelector('button').textContent='Save')
  await compare({preview:true})
  const change=await compare()
  assert.deepEqual(stats,[true,1,1])
  assert.deepEqual(change.removed,['e1'])
  await page.evaluate(()=>{
    const [text,check,password]=document.querySelectorAll('input')
    text.value=password.value='not-for-output'
    check.checked=true
  })
  assert.equal((await compare()).changed.length,2)
  assert.deepEqual(stats,[true,1,2])
  await page.evaluate(()=>document.querySelector('button').setAttribute('aria-pressed','true'))
  await compare()
  assert.deepEqual(stats,[true,1,1])
  await page.evaluate(()=>document.styleSheets[0].insertRule('input {opacity:0}'))
  await compare()
  await page.evaluate(()=>document.styleSheets[0].deleteRule(0))
  await compare()
  await page.evaluate(()=>document.querySelector('button').toggleAttribute('data-private'))
  assert.equal((await compare()).added[0].sensitive,true)
  assert.equal(stats[0],false)
  await page.evaluate(()=>document.body.insertAdjacentHTML('afterbegin','<label for="go">Label</label><button>New</button>'))
  await compare()
  assert.equal(stats[0],true)
  await page.evaluate(()=>document.body.firstElementChild.nextElementSibling.remove())
  await compare()
  assert.equal(stats[0],true)
  await page.evaluate(()=>document.querySelector('#go').append(document.querySelector('input')))
  await compare()
  assert.equal(stats[0],true)
  await page.evaluate(()=>document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<button>Shadow</button>')
  await compare()
  assert.equal(stats[0],false)
  await actual.clear()
  await expected.clear()
})

test('warm full snapshots refresh omitted refs, form state and the text baseline',async t=>{
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const engine=new Controls([],combinePlugins([]))
  const reference=new Controls([],combinePlugins([]))
  reference.cacheable=false
  const compare=async options=>{
    const result=await engine.scan(page,options)
    assert.deepEqual(result,await reference.scan(page,options))
    return result
  }
  await page.setContent('<input type=checkbox>'+Array.from({length:100},(_,i)=>'<button>Item '+i+'</button>').join(''))
  assert.equal((await compare({limit:5})).omitted,96)
  await page.evaluate(()=>{
    document.querySelector('input').checked=true
    document.body.lastElementChild.textContent='Renamed'
  })
  const full=await compare({limit:0,compact:true})
  assert.equal(full.controls.length,101)
  assert.equal(full.controls[0].checked,true)
  assert.equal(full.controls.at(-1).label,'Renamed')
  await page.evaluate(()=>document.body.lastElementChild.remove())
  const delta=await compare({limit:0,diff:true})
  assert.deepEqual(delta.removed,[full.controls.at(-1).ref])
  assert.deepEqual(delta.textChanges[0].removed,['Renamed'])
})

test('structural patches preserve ordering, selector uniqueness and record boundaries',async t=>{
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const engine=new Controls([],combinePlugins([]))
  const reference=new Controls([],combinePlugins([]))
  reference.cacheable=false
  await page.setContent('<section data-row-key="a"><button id="save">Save</button></section>'+
    '<section data-row-key="b"></section>'+ '<button>Other</button>'.repeat(30))
  const compare=async ()=>{
    // Compare identity changes without promoting 30 shifted boxes to a full snapshot.
    const options={diff:true,limit:0}
    const result=await engine.scan(page,options)
    assert.deepEqual(result,await reference.scan(page,options))
    return result
  }
  const ref=(await compare()).controls[0].ref
  assert.ok(engine.observation(ref).waitSelector)
  await page.evaluate(()=>document.body.insertAdjacentHTML('afterbegin','<div><button id="save">Duplicate</button></div>'))
  const duplicate=(await compare()).added[0].ref
  assert.equal(engine.observation(ref).waitSelector,undefined)
  await page.evaluate(()=>document.querySelector('div').remove())
  assert.deepEqual((await compare()).removed,[duplicate])
  assert.ok(engine.observation(ref).waitSelector)
  await page.evaluate(()=>document.querySelectorAll('section')[1].append(document.querySelector('#save')))
  const moved=await compare()
  assert.deepEqual(moved.removed,[ref])
  assert.notEqual(moved.added[0].ref,ref)
  await page.evaluate(()=>document.body.prepend(document.body.lastElementChild))
  await compare()
  await page.evaluate(()=>document.body.firstElementChild.textContent='Updated')
  await compare()
})

test('frame invalidation is local and reused nodes keep current learning indices',async t=>{
  const browser=await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<button>Top</button><iframe name="child" srcdoc="<button>Inside</button>"></iframe><div style="height:1500px"></div>')
  const engine=new Controls([],combinePlugins([]))
  engine.learning=true
  const child=page.frame({name:'child'})
  const stats=[]
  for(const frame of page.frames()){
    const evaluate=frame.evaluate.bind(frame)
    frame.evaluate=async (fn,args)=>{
      const result=await evaluate(fn,args)
      if(fn===scanFrame) stats.push([frame.name(),result.incremental,result.described])
      return result
    }
  }
  await engine.scan(page)
  stats.length=0
  await child.evaluate(()=>document.body.append(document.createElement('input')))
  const result=await engine.scan(page,{diff:true})
  assert.equal(result.added.length,1)
  assert.deepEqual(stats,[['',true,0],['child',true,1]])
  const {tracking,scan,lookup}=engine.coverage(page.mainFrame())
  const tracked=await tracking.evaluate(map=>map.get(document.querySelector('button')))
  assert.equal(tracked.scan,scan)
  assert.deepEqual(lookup(tracked.index),{shown:true,labeled:true})
  await page.evaluate(()=>window.scrollTo(0,1000))
  const moved=await engine.scan(page,{diff:true})
  assert.ok(moved.changed.some(c=>c.label==='Top' && c.offscreen))
  await engine.clear()
  stats.length=0
  await engine.scan(page,{diff:true})
  assert.ok(stats.every(([,incremental])=>!incremental))
})
