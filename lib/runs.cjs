const { withRollback } = require('./trace/persistence.cjs');
const fs = require('node:fs');
const path = require('node:path');

const { randomBytes } = require('node:crypto');

function forProject(projectDir = process.cwd()) {
const root = path.resolve(projectDir,'.browser-kit','.history');
const token = () => randomBytes(6).toString('hex');
const runPattern = /^[a-zA-Z0-9_-]{1,64}$/;
const sessionPattern = /^S-[a-f0-9]{12}$/;
const imagePattern = /^[\w-]+\.(jpg|jpeg|png)$/i;
const defaults = { minutes: 30, days: 30, gb: 5 };
const settingsFile = path.join(root, 'settings.json');
const settings = () => fs.existsSync(settingsFile) ? read(settingsFile) : defaults;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function write(file, obj) {
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(obj), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function checked(parent, name, pattern) {
  if (typeof name !== 'string' || !pattern.test(name)) throw Error('Invalid history path');
  const file = path.join(parent, name);
  if (fs.lstatSync(file).isSymbolicLink()) throw Error('Invalid history link');
  return file;
}
const folder = id => checked(root, id, runPattern);
const fileOf = id => checked(folder(id),'run.json',/^run\.json$/);
const dirs = (dir, pattern) => fs.readdirSync(dir, { withFileTypes: true })
  .filter(d => d.isDirectory() && pattern.test(d.name)).map(d => d.name);
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
// Serialize membership changes, finish and cleanup across CLI and dashboard processes.
function locked(fn) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const lock = path.join(root, '.lock');
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; }
    catch (e) {
      if (e.code !== 'EEXIST' || i >= 200) throw Error('History busy: ' + e.message);
      try {
        const pid = Number(fs.readFileSync(lock));
        if (pid > 0 && !alive(pid)) fs.unlinkSync(lock);
      } catch {}
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
  try { return fn(); } finally { fs.unlinkSync(lock); }
}
function summary(id, now = Date.now(), config = settings()) {
  const dir = folder(id);
  const run = read(fileOf(id));
  delete run.marks; // Ignore retired annotations without modifying archived files.
  const sessions = dirs(dir, sessionPattern).map(sid => {
    const s = read(path.join(dir, sid, 'session.json'));
    if (!s.end && !alive(s.pid)) s.interrupted = true;
    return { ...s, sid, active: !s.end && !s.interrupted };
  }).sort((a,b) => a.start - b.start);
  const last = sessions.reduce((a,b) => !a || a.updated <= b.updated ? b : a, null);
  const updated = run.finished || last?.updated || run.created;
  const status = run.finished ? 'finished' : sessions.some(s => s.active) ? 'running'
    : last?.interrupted ? 'interrupted' : now - updated >= config.minutes * 60000 ? 'archived' : 'waiting';
  return { ...run, id, updated, sessions, status, steps: sessions.reduce((n,s) => n + s.steps,0) };
}
function list() {
  const config = settings();
  return (fs.existsSync(root) ? dirs(root, runPattern) : []).flatMap(id => {
    if (!fs.existsSync(path.join(root,id,"run.json"))) return [];
    try { return [summary(id, Date.now(), config)]; }
    catch (e) { console.warn('Unreadable history', id, e.message); return []; }
  }).sort((a,b) => b.updated - a.updated);
}
function begin(name, task, requested) {
  const id = requested || 'R-' + Date.now().toString(36) + '-' + token();
  const sid = 'S-' + token();
  const start = Date.now();
  const info = { name, pid: process.pid, start, updated: start, project: path.basename(projectDir), steps: 0 };
  const dir = path.join(root,id,sid);
  const images = path.join(dir,'images');
  const save = () => write(path.join(dir,'session.json'), info);
  locked(() => {
    if (typeof id !== "string" || !runPattern.test(id)) throw Error("INVALID_RUN");
    if (requested && fs.existsSync(path.join(root,id))) {
      if (read(fileOf(id)).finished) throw Error('Run already finished');
    } else {
      fs.mkdirSync(path.join(root,id));
      write(path.join(root,id,'run.json'), { task: task || name, created: start });
    }
    fs.mkdirSync(images, { recursive: true });
    save();
  });
  return {
    id, sid, images,
    persist(doc, { deletedSeq } = {}) {
      if (info.end) return;
      const trace = path.join(dir,'session.trace.json');
      const commit = () => {
        const next = { ...info, updated:Date.now(), steps:doc.steps.length };
        try { next.host = new URL(doc.baseUrl).host; } catch {}
        next.preview = doc.steps.findLast(s => s.screenshots?.after)?.screenshots.after;
        write(trace, { ...doc, screenshotsDir: 'images' });
        write(path.join(dir,'session.json'), next);
        Object.assign(info, next);
      };
      if (deletedSeq == null) return commit();
      return locked(() => {
        const file = fileOf(id);
        const run = read(file);
        const kept = run.evidence?.filter(e => e.sid !== sid || e.seq !== deletedSeq);
        withRollback([trace, path.join(dir,'session.json'), file], () => {
          if (kept?.length !== run.evidence?.length) write(file, { ...run, evidence:kept });
          commit();
        });
      });
    },
    close(interrupted = false, finish = false) {
      if (info.end) return;
      info.updated = info.end = Date.now();
      info.interrupted = interrupted;
      save();
      if (finish) change({ action: 'finish', id });
    }
  };
}
function imagePath(id,sid,file) {
  const dir = checked(folder(id),sid,sessionPattern);
  return checked(checked(dir,'images',/^images$/),file,imagePattern);
}
function detail(id) {
  const run = summary(id);
  for (const s of run.sessions) {
    const dir = path.join(folder(id),s.sid);
    const trace = path.join(dir,'session.trace.json');
    s.trace = fs.existsSync(trace) ? read(trace) : { steps: [], events: [] };
    const referenced = new Set([...[...s.trace.steps,...s.trace.events].flatMap(t => [t.screenshots?.before,t.screenshots?.after]),
      ...s.trace.events.map(e => e.screenshot)]);
    s.images = fs.readdirSync(path.join(dir,'images')).filter(n => imagePattern.test(n) && referenced.has(n));
  }
  // Old archives or external cleanup can leave a missing image. Do not
  // default the viewer to an empty evidence-only timeline.
  if (run.evidence) run.evidence = run.evidence.filter(({sid,seq,side}) => {
    const s = run.sessions.find(s => s.sid === sid);
    const file = s && [...s.trace.steps,...s.trace.events].find(t => t.seq === seq)?.screenshots?.[side];
    return s?.images.includes(file);
  });
  return run;
}
function saveEvidence(id, entries, single = false) {
  return locked(() => {
    const { sessions, evidence: previous=[] } = detail(id);
    if (single) {
      const {sid,seq,side,remove}=entries;
      const remaining=previous.filter(e=>e.sid!==sid || e.seq!==seq || e.side!==side);
      entries=remove?remaining:[...remaining,entries];
    }
    if (!Array.isArray(entries)) throw Error('Expected evidence array');
    const seen = new Set();
    const evidence = entries.map(({ sid, seq, side, title, result = 'unknown' }, i) => {
      const s = sessions.find(s => s.sid === sid) || (sid == null && sessions.length === 1 ? sessions[0] : null);
      const step = s && [...s.trace.steps,...s.trace.events].find(t => t.seq === seq);
      const file = step?.screenshots?.[side];
      if (!Number.isSafeInteger(seq) || !['before','after'].includes(side) || !s?.images.includes(file))
        throw Error('Missing screenshot at entry ' + (i+1));
      if (typeof title !== 'string' || !title.trim() || title.length > 160 || !['pass','fail','unknown'].includes(result))
        throw Error('Invalid title or result at entry ' + (i+1));
      const key = s.sid + '/' + file;
      if (seen.has(key)) throw Error('Duplicate screenshot at entry ' + (i+1));
      seen.add(key);
      return { sid:s.sid, seq, side, title:title.trim(), result };
    });
    write(fileOf(id), { ...read(fileOf(id)), evidence });
    return evidence.length;
  });
}
function change({ action, id, value, result, source, ids }) {
  return locked(() => {
    if (action === 'settings') {
      for (const key of Object.keys(defaults))
        if (!Number.isFinite(value[key]) || value[key] <= 0) throw Error('请填写正数');
      write(settingsFile, value);
      return;
    }
    if (['delete','merge'].includes(action)) return batch(action,ids);
    const run = read(fileOf(id));
    if (action === 'finish') {
      if (summary(id).status === 'running') throw Error('仍有会话运行，任务未结束');
      if (run.finished) throw Error('Run already finished');
      if (result && !['pass','fail','unknown'].includes(result)) throw Error('Invalid result');
      Object.assign(run,{ finished: Date.now(), result: result || 'unknown', summary: String(value || ''), source });
    } else if (action === 'favorite') run.favorite = !!value;
    else if (action === 'cover') {
      const [sid,file] = value.split('/');
      imagePath(id,sid,file);
      run.cover = value;
    } else throw Error('Unknown action');
    write(fileOf(id),run);
  });
}
function storage() {
  const config = settings();
  let total = 0;
  const rows = list().map(r => {
    let bytes = fs.statSync(fileOf(r.id)).size;
    for (const s of r.sessions) {
      const dir = path.join(folder(r.id),s.sid);
      for (const d of [dir,path.join(dir,'images')])
        for (const f of fs.readdirSync(d,{withFileTypes:true}))
          if (f.isFile()) bytes += fs.statSync(path.join(d,f.name)).size;
    }
    total += bytes;
    return { id:r.id, bytes, eligible: !r.favorite && ['finished','archived','interrupted'].includes(r.status), updated:r.updated };
  });
  let remaining = total;
  for (const r of rows.reverse()) {
    if (r.eligible && (Date.now()-r.updated > config.days*86400000 || remaining > config.gb*1024**3)) {
      r.suggest = true;
      remaining -= r.bytes;
    }
  }
  return { total, rows, config };
}
function batch(action,ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw Error('请选择任务');
  const runs = ids.map(id => summary(id));
  if (runs.some(r => r.favorite || ['running','waiting'].includes(r.status))) throw Error('运行中、等待继续或收藏的任务受保护');
  if (action === 'merge') {
    if (runs.length < 2) throw Error('至少选择两个任务');
    // Copy immutable sessions into a separate finished run. Originals stay independent.
    const id = 'R-' + Date.now().toString(36) + '-' + token();
    const dir = path.join(root,id);
    const sessions = runs.flatMap(r => r.sessions.map(s => s.sid));
    if (new Set(sessions).size !== sessions.length) throw Error('所选任务包含重复会话');
    fs.mkdirSync(dir);
    try {
      for (const r of runs) for (const s of r.sessions)
        fs.cpSync(path.join(folder(r.id),s.sid),path.join(dir,s.sid),{ recursive:true, force:false, errorOnExist:true });
      write(path.join(dir,'run.json'), { task:runs.map(r=>r.task).join(' + '), created:Date.now(), finished:Date.now(),
        originals:ids, evidence:runs.flatMap(r=>r.evidence || []) });
    } catch (e) {
      fs.rmSync(dir,{recursive:true,force:true});
      throw e;
    }
    return id;
  }
  for (const r of runs) fs.rmSync(folder(r.id), {recursive:true});
}
return { root, begin, summary, list, change, detail, storage, imagePath, saveEvidence };
}
module.exports = { ...forProject(), forProject };
