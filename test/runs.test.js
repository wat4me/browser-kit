import {createRequire} from 'node:module'
import {deleteStep} from '../lib/studio.js'
const require=createRequire(import.meta.url)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'browser-kit-runs-'));
const original=process.cwd()
process.chdir(root)
const runs = require('../lib/runs.cjs');
test.after(()=>{process.chdir(original);fs.rmSync(root,{recursive:true,force:true,maxRetries:4})});

test('evidence binds exact session, step and image side, invalid imports preserve prior evidence',()=>{
  const a = runs.begin('sender','test');
  const b = runs.begin('sender','',a.id);
  for (const s of [a,b]) {
    fs.writeFileSync(path.join(s.images,'shot.jpg'),'image');
    s.persist({steps:[{seq:3,action:'click',screenshots:{after:'shot.jpg'}}],events:[]});
    s.close();
  }
  const e = {seq:3,side:'after',title:'分组已展开',result:'pass'};
  assert.throws(()=>runs.saveEvidence(a.id,[e]),/Missing/);
  e.sid = b.sid;
  assert.equal(runs.saveEvidence(a.id,[e]),1);
  assert.throws(()=>runs.saveEvidence(a.id,[e,e]),/Duplicate/);
  assert.throws(()=>runs.saveEvidence(a.id,[{...e,side:'before'}]),/Missing/);
  assert.deepEqual(runs.detail(a.id).evidence,[e]);
  runs.change({action:'finish',id:a.id});
  runs.change({action:'delete',ids:[a.id]});
});

test('live deletion removes only the matching session evidence and preserves independent exports',()=>{
  const a=runs.begin('one','task'), b=runs.begin('two','',a.id)
  const history=[{seq:3,at:'now',source:'studio',cmd:'pointer',ok:true,after:'shot.jpg'}]
  for (const s of [a,b]) {
    fs.writeFileSync(path.join(s.images,'shot.jpg'),'image')
    s.persist({steps:[{seq:3,action:'pointer',screenshots:{after:'shot.jpg'}}],events:[]})
  }
  const evidence=[a,b].map(s=>({sid:s.sid,seq:3,side:'after',title:'proof',result:'pass'}))
  runs.saveEvidence(a.id,evidence)
  const traceFile=path.join(root,'extra.json')
  fs.writeFileSync(traceFile,'{}')
  const args={history,session:'demo',archive:a,traceFile}
  assert.throws(()=>deleteStep(args,3,'old'),/STEP_NOT_FOUND/)
  deleteStep(args,3,'now')
  assert.equal(history.length,0)
  assert.deepEqual(JSON.parse(fs.readFileSync(traceFile)).steps,[])
  assert.deepEqual(runs.detail(a.id).evidence,[evidence[1]])
  assert.ok(fs.existsSync(path.join(a.images,'shot.jpg')))
  a.close()
  b.close(false,true)
  runs.change({action:'delete',ids:[a.id]})
})

test('parallel, resumed and repeated session names have independent lifetimes',()=>{
  const first = runs.begin('sender','task');
  const {id} = first;
  const second = runs.begin('reviewer','',id);
  first.close();
  assert.equal(runs.summary(id).status,'running');
  assert.throws(()=>runs.change({action:'delete',ids:[id]}),/受保护/);
  assert.throws(()=>runs.change({id,action:'finish'}),/仍有/);
  second.close();
  assert.equal(runs.summary(id).status,'waiting');
  assert.throws(()=>runs.change({action:'delete',ids:[id]}),/受保护/);
  assert.equal(runs.summary(id,Date.now()+1800001).status,'archived');
  const resumed = runs.begin('sender','',id);
  assert.notEqual(first.sid,resumed.sid);
  resumed.close(true);
  assert.equal(runs.summary(id).status,'interrupted');
  runs.begin('sender','',id).close(false,true);
  assert.equal(runs.summary(id).status,'finished');
  assert.throws(()=>runs.begin('x','',id),/finished/);
  assert.throws(()=>runs.detail('..'));
  assert.throws(()=>runs.imagePath(id,first.sid,'../session.json'));
});

test('long traces, cover, protected cleanup, merge and retention preview',()=>{
  const instance = runs.begin('user','long');
  const {id,sid} = instance;
  const steps = Array.from({length:305},(_,i)=>{
    const after = 'step-'+i+'.jpg';
    fs.writeFileSync(path.join(instance.images,after),'image');
    return {seq:i+1,action:'click',screenshots:{after}};
  });
  instance.persist({steps,events:[]});
  instance.close(false,true);
  assert.equal(runs.detail(id).sessions[0].trace.steps.length,305);
  const ids = [id];
  runs.change({action:'cover',id,value:sid+'/step-5.jpg'});
  runs.change({action:'favorite',id,value:true});
  assert.throws(()=>runs.change({action:'delete',ids}));
  runs.change({action:'favorite',id,value:false});
  runs.change({action:'settings',value:{minutes:5,days:1,gb:0.000001}});
  assert.ok(runs.storage().rows.find(r=>r.id===id).suggest);
  const s = runs.detail(id).sessions[0];
  assert.equal(s.images.length,305);
  assert.equal(s.trace.steps.length,305);
  const other = runs.begin('user','short');
  other.close(false,true);
  const merged = runs.change({action:'merge',ids:[id,other.id]});
  runs.change({action:'delete',ids});
  assert.equal(runs.detail(merged).sessions.length,2);
  assert.equal(runs.detail(merged).steps,305);
  assert.throws(()=>runs.detail(id));
});
