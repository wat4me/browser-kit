import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from '../index.js'
import { parseCommand } from '../lib/parse.js'

test('mouse, keyboard, file chooser, waits, scopes, screenshots and trace',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'kit-actions-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const b=await launch()
  t.after(()=>b.close())
  const run=(...args)=>b.send(parseCommand(args))
  const p=b.page
  await p.setContent(`<button id="go" oncontextmenu="event.preventDefault();window.right=1" ondblclick="window.double=1" onmouseover="window.over=1">Go</button>
    <button id="choose" onclick="document.querySelector('#file').click()">Choose</button>
    <input multiple id="file" type="file" hidden>
    <input aria-label="Name">
    <iframe name="sub" srcdoc="<button>Go</button><p>Child</p>"></iframe>
    <div id="source" onmousedown="window.down=1">Source</div>
    <div id="dest" onmouseup="window.up=1">End</div>
    <div style="height:2000px"></div>`)
  const first=await run('snap')
  const go=first.controls[0].ref
  await assert.rejects(run('click','Go'),/AMBIGUOUS_TARGET/)
  const scoped=await run('snap','--frame=sub')
  assert.equal(scoped.controls.length,1)
  await assert.rejects(run('click',go,'--frame=sub'),/FRAME_MISMATCH/)
  await run('hover',go)
  await run('dblclick','Go','--frame=MAIN')
  await run('rightclick','css:#go')
  await run('press','Escape')
  await run('drag','css:#source','css:#dest','10')
  assert.deepEqual(await p.evaluate(()=>[window.right,window.double,window.over,window.down,window.up]),[1,1,1,1,1])
  await run('fill','label:Name','--','--abc')
  await run('press','End')
  await run('type','def')
  assert.equal(await p.locator('[aria-label=Name]').inputValue(),'--abcdef')
  assert.throws(()=>parseCommand(['fill','label:Name']),/VALUE_REQUIRED/)
  await assert.rejects(b.send({cmd:'fill',ref:'label:Name'}),/VALUE_REQUIRED/)
  assert.equal((await run('inspect','css:#go')).element.label,'Go')
  assert.equal((await run('text','--frame=sub','--sel=css:p')).text,'Child')
  assert.equal((await run('eval','document.querySelector("p").innerText','--frame=sub')).result,'Child')
  assert.equal((await run('eval','--fn=($f,args)=>$f(args.selName).innerText','--selName=#go')).result,'Go')
  await run('wait-for','Go','--exact')
  await run('wait-for','Absent','--state=hidden')
  await assert.rejects(run('wait-for','Absent','--timeout=100'),/WAIT_TIMEOUT/)
  await p.evaluate(()=>{document.body.ariaBusy='true';setTimeout(()=>document.body.ariaBusy='false',150)})
  await run('wait-loading','2000')
  await run('wait','10')
  await run('scroll','bottom')
  assert.ok(await p.evaluate(()=>scrollY>0))
  await run('scroll','top')
  const file=join(dir,'file.txt')
  await writeFile(file,'local')
  await run('upload','css:#file',file,file)
  assert.equal(await p.locator('#file').evaluate(el=>el.files.length),2)
  await run('upload','Choose',file)
  assert.equal(await p.locator('#file').evaluate(el=>el.files.length),1)
  const path=join(dir,'button.png')
  await run('screenshot',path,'--sel=css:#go','--padding=3')
  assert.equal((await readFile(path)).readUInt32BE(0),0x89504e47)
  const trace=(await run('trace','--md')).trace
  assert.match(trace,/sdk · upload · OK/)
  assert.doesNotMatch(trace,/--abc|file.txt/)
})

test('tab activation, reload, stale reference and popup',async t=>{
  const b=await launch()
  t.after(()=>b.close())
  const run=(...args)=>b.send(parseCommand(args))
  await run('open','data:text/html,<button onclick="window.open()">New</button>')
  await run('reload')
  await run('tab-new','data:text/html,<button>Second</button>')
  assert.equal((await run('tab-list')).tabs[1].active,true)
  await assert.rejects(run('click','e1'),/STALE_REF/)
  await run('tab-select','0')
  await run('tab-close','1')
  await run('click','New')
  assert.equal((await run('tab-list')).tabs[1].active,true)
  await run('tab-close')
  assert.equal((await run('tab-list')).tabs.length,1)
})
