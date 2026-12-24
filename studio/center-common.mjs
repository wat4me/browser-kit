const main = document.querySelector('main');
const $ = selector => document.querySelector(selector);
const offline = window.report;
const id = offline?.id || new URLSearchParams(location.search).get('run');
const projectId = offline ? null : new URLSearchParams(location.search).get('project');
const scope = project => project ? {project} : {};
const runUrl = run => './?' + new URLSearchParams({run:run.id,...scope(run.projectId || projectId)});
const runKey = run => run.projectId ? run.projectId + '.' + run.id : run.id;

function filterProjects(rows) {
  const select = $('#projectFilter');
  const projects = new Map(rows.filter(r=>r.projectId).map(r=>[r.projectId,r.projectDir]));
  const entries = [...projects].sort((a,b)=>a[1].localeCompare(b[1]));
  const signature = JSON.stringify(entries);
  if (select.dataset.options !== signature) {
    const value = select.value;
    select.replaceChildren(new Option('全部项目',''),...entries.map(([id,path])=>new Option(path,id)));
    select.value = projects.has(value) ? value : '';
    select.dataset.options = signature;
  }
  select.title = projects.get(select.value) || '全部项目';
  return select.value ? rows.filter(r=>r.projectId===select.value) : rows;
}

const statuses = { running:'运行中', waiting:'等待继续', archived:'已归档', interrupted:'已中断', finished:'已结束' };
const esc = x => String(x ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const day = ts => new Date(ts).toLocaleDateString('sv-SE');
const time = ts => new Date(ts).toTimeString().slice(0,8);
const size = n => (n / 1048576).toFixed(1) + ' MB';
const badge = r => `<span class="badge work-status ${r.status}">${statuses[r.status]}</span>`;
const picture = (rid,key,project=projectId) => offline ? window.pictures[key] : './api/runs/image?' + new URLSearchParams({ ...scope(project),id:rid,sid:key.split('/')[0],file:key.split('/')[1] });
const studioUrl = (run, session) => './?' + new URLSearchParams({studio:'1',...scope(run?.projectId || projectId), ...(run ? {fromRun:run.id} : {}), ...(session ? {session:session.name} : {})});
const link = (run,s) => `<a class="btn" href="${esc(studioUrl(run,s))}" title="实时调试：${esc(s.name)}">${esc(s.name)} ↗</a>`;
const icons = {
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7', monitor:'M3 4h18v13H3zM8 21h8m-4-4v4',
  arrow:'M6 18 18 6M6 6h12v12', search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  star:'m12 2 3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1Z',
  disk:'M3 13h18v7H3zM3 13l3-9h12l3 9M7 16.5h1m3 0h1',
  calendar:'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  folder:'M2 6a1 1 0 0 1 1-1h6l2 3h10a1 1 0 0 1 1 1v10H2Z',
  layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  pause:'M8 5v14m8-14v14', play:'M6 4v16l13-8Z', back:'m15 6-6 6 6 6', next:'m9 6 6 6-6 6',
  image:'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M16 8h.1', down:'m6 9 6 6 6-6',
  more:'M5 12h.01M12 12h.01M19 12h.01', expand:'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5',
  pointer:'M5 3l14 8-6 2-2 6Z', edit:'M4 20h4L19 9l-4-4L4 16Z',
  keyboard:'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  upload:'M12 16V4m0 0L7 9m5-5 5 5M4 20h16', refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  scroll:'M8 7l4-4 4 4M8 17l4 4 4-4M12 3v18',
  move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
  tabs:'M3 7h18v13H3zM8 7V4h13v13h-3', external:'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2', alert:'M12 3 2 21h20ZM12 9v5m0 3h.01',
  dialog:'M4 5h16v11H8l-4 3Zm4 4h8m-8 3h5'
};
const icon = key => `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
const stepIcons = { click:'pointer', dblclick:'pointer', rightclick:'pointer', hover:'pointer', fill:'edit', type:'keyboard', press:'keyboard', upload:'upload', screenshot:'image', reload:'refresh', scroll:'scroll', drag:'move', 'tab-select':'tabs', 'tab-close':'tabs', 'tab-new':'tabs', open:'external', wait:'clock', 'wait-for':'clock', 'wait-loading':'clock' };
const stepIcon = row => row.t.type==='error' || row.issue ? 'alert' : row.t.type==='dialog' ? 'dialog' : (stepIcons[row.cmd] || 'pointer');
function productBar(run) {
  const live = !offline && new URLSearchParams(location.search).has('studio');
  return `<header class="product-bar">${offline
    ? '<div class="brand">Browser Kit<span class="brand-tag">离线报告</span></div>'
    : `<a href="./" class="brand">Browser Kit</a><nav class="product-nav" aria-label="产品导航">
       <a href="./" ${live?'':'aria-current="page"'}>执行中心</a><a href="./?studio=1" ${live?'aria-current="page"':''}>实时会话</a></nav>${run || id ? '' : '<select id="projectFilter" aria-label="按项目筛选"><option value="">全部项目</option></select>'}`}</header>`;
}

function deleteButton(run, compact = false) {
  if (offline) return '';
  const reason = run.favorite ? '请先取消收藏' : run.status==='running' ? '请先关闭运行中的会话'
    : run.status==='waiting' ? '请先在回放页标记结束，或等待自动归档' : '';
  return `<button class="remove" data-remove="${runKey(run)}" aria-label="删除任务 ${esc(run.task)}"
    title="${reason || '删除任务'}" ${reason?'disabled':''}>${icon('trash')}${compact?'':'删除任务'}</button>`;
}

async function deleteRun(run) {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirm-delete';
  dialog.setAttribute('aria-labelledby','deleteTitle');
  dialog.innerHTML = `<form method="dialog">
    <h2 id="deleteTitle">删除任务「${esc(run.task)}」？</h2>
    <p>${day(run.updated)} ${time(run.updated)} · ${run.sessions.length} 个会话 · ${run.steps} 步<br>${esc(run.projectDir)} ${run.id}</p>
    <p>将永久删除此任务的本地记录和归档截图。已导出的文件和业务系统数据不受影响。</p>
    <div class="row"><i></i><button value="cancel" autofocus>取消</button><button value="remove" class="danger">确认删除</button></div>
  </form>`;
  document.body.append(dialog);
  const closed = new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  dialog.showModal();
  await closed;
  dialog.remove();
  if (dialog.returnValue !== 'remove') return false;
  await api('',{action:'delete',ids:[run.id]},run.projectId);
  return true;
}

function viewShots(runId, frames, key, project) {
  let pos = frames.findIndex(f=>f.key===key);
  if (pos < 0 || $('dialog[open]')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'shot-viewer';
  dialog.setAttribute('aria-label','查看截图');
  dialog.innerHTML = `<div class="row">
    <button aria-label="上一张">${icon('back')}</button>
    <span></span><button aria-label="下一张">${icon('next')}</button>
    <i></i><button>原始大小</button><button autofocus aria-label="关闭预览">关闭</button>
    </div><div class="shot-canvas"></div>`;
  const [prev,next,zoom,close] = dialog.querySelectorAll('button');
  const canvas = dialog.querySelector('.shot-canvas');
  function render() {
    const item = frames[pos];
    dialog.querySelector('span').textContent = `${pos+1} / ${frames.length}　${item.label}`;
    prev.disabled = pos===0;
    next.disabled = pos===frames.length-1;
    const img = new Image();
    img.alt = item.label;
    img.src = picture(runId,item.key,project);
    canvas.replaceChildren(img);
    canvas.scrollTo(0,0);
  }
  prev.onclick = ()=>{ if (pos>0) { pos--; render(); } };
  next.onclick = ()=>{ if (pos<frames.length-1) { pos++; render(); } };
  zoom.onclick = ()=>{
    const original = canvas.classList.toggle('original');
    zoom.textContent = original?'适应窗口':'原始大小';
  };
  close.onclick = ()=>dialog.close();
  dialog.onclick = e=>{
    if (e.target===dialog) dialog.close();
    if (e.target.tagName==='IMG') zoom.click();
  };
  dialog.onkeydown = e=>{
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
      e.preventDefault();
      (e.key==='ArrowLeft'?prev:next).click();
    }
  };
  dialog.onclose = ()=>dialog.remove();
  document.body.append(dialog);
  render();
  dialog.showModal();
}

function meta(run) {
  const recent = run.sessions.filter(s=>s.preview).sort((a,b)=>b.updated-a.updated)[0];
  const key = run.cover || (recent && recent.sid+'/'+recent.preview);
  const projects = run.sessions.map(s=>s.project?.split(/[\\/]/).pop()).filter(Boolean);
  return {key, project:[...new Set(projects)].join('、'), hosts:[...new Set(run.sessions.map(s=>s.host).filter(Boolean))].join('、')};
}

async function api(suffix='',body,project=projectId) {
  const url = new URL('./api/runs' + suffix,location.href);
  if (project) url.searchParams.set('project',project);
  const res = await fetch(url, body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
const change = (action,value,run=id,project) => api('',{action,value,id:run},project);
const fail = e => alert(e.message);
document.addEventListener('error', e => {
  if (e.target.tagName === 'IMG') e.target.replaceWith('暂无截图');
},true);
window.addEventListener('unhandledrejection',e => fail(e.reason));

export { runKey, runUrl, filterProjects, projectId, main, $, offline, id, statuses, esc, day, time, size, badge, picture, studioUrl, link, icon, stepIcon, productBar, deleteButton, deleteRun, viewShots, meta, api, change };
