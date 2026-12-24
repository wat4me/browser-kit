import { runKey, runUrl, filterProjects, main, $, statuses, esc, day, time, size, badge, picture, studioUrl, link, icon, productBar, deleteButton, deleteRun, viewShots, meta, api, change } from './center-common.mjs';
import { verbs, timeline } from './center-timeline.mjs';

export async function center() {
  main.innerHTML = productBar() + `<article class="home">
    <aside class="task-panel" aria-label="任务记录">
      <div class="panel-head">
        <div class="panel-title"><h1>任务记录</h1><span id="count"></span></div>
        <div class="panel-tools">
          <details class="record-options" id="recordOptions"><summary title="筛选任务">${icon('search')}<span>筛选任务</span></summary>
            <div class="row filters">
              <label class="control date" title="按最近更新时间筛选">${icon('calendar')}<span id="dateText">全部更新日期</span><input type="date" id="date" aria-label="更新日期"></label>
              <button id="clearDate" hidden aria-label="清除日期">×</button>
              <label class="control"><select id="status" aria-label="状态"><option value="">全部状态</option>${Object.entries(statuses).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>${icon('down')}</label>
              <label class="control favorite"><input type="checkbox" id="fav">${icon('star')}仅收藏</label>
              <label class="search">${icon('search')}<input type="search" id="q" aria-label="搜索任务" placeholder="搜索任务名称、项目或环境"></label>
            </div></details>
          <button id="manage" class="icon-button" aria-haspopup="dialog" title="管理本地记录" aria-label="管理本地记录">${icon('disk')}</button>
        </div>
      </div>
      <div id="list"></div>
    </aside>
    <section id="peek" class="detail-panel" hidden></section>
  </article>
    <dialog id="tools" class="record-dialog" aria-labelledby="toolsTitle">
      <div class="row"><h2 id="toolsTitle">管理本地记录</h2><i></i><form method="dialog"><button autofocus>关闭</button></form></div>
      <div id="toolsBody"></div><p id="toolsMessage" role="status"></p>
    </dialog>`;
  let allRuns = [], runs, selected, version, toolsProject;
  let lastList, frames = [], index = 0, browsing = false;
  function frame() {
    const item = frames[index];
    const run = runs.find(r=>runKey(r)===selected);
    $('#shot').disabled = !item;
    $('#shot').onclick = ()=>viewShots(run.id,frames,item?.key,run.projectId);
    $('#shot').innerHTML = item ? `<img src="${picture(run.id,item.key,run.projectId)}" alt="步骤截图">` : `${icon('image')} 暂无截图`;
    $('#position').textContent = item?.label || '暂无截图';
    $('#older').disabled = index <= 0;
    $('#newer').disabled = index >= frames.length-1;
  }
  async function preview(run) {
    const peek = $('#peek');
    peek.hidden = !run;
    if (!run) { version = null; frames = []; return; }
    const stamp = [runKey(run),run.updated,run.cover,run.status,run.evidence?.length].join(':');
    if (stamp === version) return;
    const preserved = browsing && version?.startsWith(runKey(run)+':') ? frames[index]?.key : null;
    browsing = !!preserved;
    version = stamp;
    const {key,project,hosts} = meta(run);
    const names = run.sessions.map(s=>s.name).join(' → ');
    const info = {项目:run.projectDir || project, 环境:hosts, 会话:names};
    const active = run.sessions.filter(s=>s.active);
    const live = active.length===1
      ? `<a class="btn review-live" href="${esc(studioUrl(run,active[0]))}">${icon('monitor')}查看实时会话</a>`
      : active.length>1
        ? `<details class="live-choices"><summary class="btn review-live">${icon('monitor')}查看实时会话 ${icon('down')}</summary><div class="run-menu">${active.map(s=>link(run,s)).join('')}</div></details>`
        : '';
    peek.innerHTML = `<header class="detail-head">
      <div class="detail-title"><h2 title="${esc(run.task)}">${esc(run.task)}</h2>
      <div class="detail-sub">${badge(run)}<span>${run.steps} 步${run.evidence?.length?' · '+run.evidence.length+' 张关键证据':''}</span><time>${day(run.updated)} ${time(run.updated)}</time></div></div>
      <div class="detail-actions">${live}<a class="btn primary" href="${esc(runUrl(run))}">${icon('play')}查看回放</a></div>
      </header>
      <button id="shot" aria-label="放大截图"></button>
      <div class="row scrub"><button id="older" aria-label="上一张">${icon('back')}</button>
      <small id="position"></small><button id="newer" aria-label="下一张">${icon('next')}</button></div>
       <div id="gap" hidden></div>
      <div class="detail-info"><dl>${Object.entries(info).map(([k,v])=>`<div><dt>${k}</dt><dd title="${esc(v)}">${esc(v || '—')}</dd></div>`).join('')}</dl>
      ${run.summary?`<p>${esc(run.summary)}</p>`:''}</div>`;
    frames = key ? [{key,label:run.cover?'任务封面':'最近截图'}] : [];
    index = 0;
    frame();
    $('#older').onclick = ()=>{ if (index>0) { browsing=true; index--; frame(); } };
    $('#newer').onclick = ()=>{ if (index<frames.length-1) { browsing=true; index++; frame(); } };
    try {
      const detail = await api('?id='+run.id,null,run.projectId);
      if (stamp !== version) return;
      const entries = timeline(detail);
      frames = entries.flatMap(row=>['before','after'].filter(side=>row[side]).map(side=>({
        key:row[side], label:`#${row.n}　${row.t.type==='error'?'异常现场':(verbs[row.t.action] || row.t.action || '操作')+' · '+(side==='before'?'操作前':'操作后')}`
      })));
      const lastWithImage = entries.findLastIndex(row=>row.before || row.after);
      if (lastWithImage >= 0) {
        const missing = entries.slice(lastWithImage+1).filter(row=>row.t.action).length;
        if (missing) {
          $('#gap').textContent = `最后一张截图在第 ${lastWithImage+1} 条记录，后续 ${missing} 步没有截图。`;
          $('#gap').hidden = false;
        }
      }
      index = frames.findIndex(f=>f.key===(preserved || run.cover));
      if (index<0) index = Math.max(0,frames.length-1);
      frame();
    } catch { if (stamp===version) version = null; }
  }
  function render() {
    runs = filterProjects(allRuns);
    const options = $('#recordOptions');
    const query = $('#q').value.trim().toLowerCase();
    options.classList.toggle('has-filters',!!($('#fav').checked || $('#date').value || $('#status').value || query));
    const rows = runs.filter(r => (!$('#fav').checked || r.favorite) && (!$('#date').value || day(r.updated) === $('#date').value)
      && (!$('#status').value || r.status === $('#status').value)
      && [r.id,r.projectDir,r.task,r.summary,...r.sessions.flatMap(s=>[s.name,s.project,s.host])].join(' ').toLowerCase().includes(query));
    $('#count').textContent = rows.length;
    $('#dateText').textContent = $('#date').value || '全部更新日期';
    $('#clearDate').hidden = !$('#date').value;
    rows.sort((a,b)=>Number(b.status==='running')-Number(a.status==='running'));
    if (!rows.some(r=>runKey(r)===selected)) selected = rows.length ? runKey(rows[0]) : null;
    let date = '';
    const html = rows.map(r=>{
      const d = r.status==='running' ? '正在执行' : day(r.updated);
      const label = d===day(Date.now())?'今天　'+d:d;
      const heading = date===d ? '' : `<h3>${label}</h3>`;
      date = d;
      const {project} = meta(r);
      return heading + `<section class="task" data-run="${runKey(r)}" title="双击查看回放">
        <div class="caption"><div class="row"><a class="task-title" href="${esc(runUrl(r))}" title="${esc(r.task)}">${esc(r.task)}</a>${badge(r)}</div>
        <div class="facts"><span class="task-project" title="${esc(r.projectDir||project||'本地')}">${icon('folder')}<span>${esc(project||'本地')}</span></span><span>${icon('layers')}${r.steps} 步</span><time>${time(r.updated)}</time></div></div>
        <div class="task-actions"><button class="star" data-star="${runKey(r)}" aria-pressed="${!!r.favorite}" title="${r.favorite?'取消收藏':'收藏'}">${icon('star')}</button>${deleteButton(r,true)}</div></section>`;
    }).join('') || `<section class="empty">${runs.length?'没有匹配的任务，请调整筛选条件。':'暂无任务。使用 browser-kit open 启动一次执行。'}</section>`;
    if (lastList !== html) {
      $('#list').innerHTML = html;
      lastList = html;
    }
    for (const card of $('#list').querySelectorAll('.task')) card.setAttribute('aria-current', String(card.dataset.run === selected));
    preview(rows.find(r=>runKey(r)===selected));
  }
  async function refresh() {
    allRuns = await api('',null,null);
    render();
  }
  $('#projectFilter').onchange = render;
  $('.filters').oninput = render;
  $('#clearDate').onclick = ()=>{ $('#date').value=''; render(); };
  $('#list').onclick = e=>{
    const card = e.target.closest('.task');
    if (!card || e.target.closest('.task-actions,label,input')) return;
    const title = e.target.closest('.task-title');
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (matchMedia('(max-width: 850px)').matches) {
      if (!title) card.querySelector('.task-title').click();
      return;
    }
    if (title) e.preventDefault();
    selected = card.dataset.run;
    render();
    if (title) $('.task[aria-current=true] .task-title')?.focus({preventScroll:true});
  };
  $('#list').ondblclick = e=>{
    const card = e.target.closest('.task');
    if (!card || e.target.closest('.task-actions,label,input,button')) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    location.href = card.querySelector('.task-title').href;
  };
  const options = $('#recordOptions');
  const optionsToggle = options.querySelector('summary');
  const tools = $('#tools');
  const toolsBody = $('#toolsBody');
  const toolsMessage = $('#toolsMessage');
  let toolsBusy = false;
  const selectedIds = () => [...tools.querySelectorAll('[data-id]:checked:not(:disabled)')].map(el=>el.dataset.id);
  function updateSelection() {
    const count = selectedIds().length;
    $('#selectionCount').textContent = `已选 ${count} 条`;
    $('#mergeRuns').disabled = count < 2;
    $('#deleteRuns').disabled = count < 1;
  }
  async function loadTools() {
    if (new Set(runs.map(r=>r.projectId)).size>1) {
      toolsBody.textContent = '请先在顶部选择一个项目，再管理该项目的记录和设置。';
      return;
    }
    toolsProject = runs[0]?.projectId;
    const storage = await api('/storage',null,toolsProject);
    const {minutes,days,gb} = storage.config;
    const byId = new Map(runs.map(r=>[r.id,r]));
    const records = storage.rows.toReversed().filter(s=>byId.has(s.id));
    const choices = records.map(s=>{
      const run = byId.get(s.id);
      return `<label class="record-choice"><input type="checkbox" data-id="${s.id}" ${s.eligible?'':'disabled'} ${s.suggest?'data-suggested':''}>
        <span title="${esc(run.task)}">${esc(run.task)}</span>${badge(run)}${run.favorite?'<small>已收藏</small>':''}<small>${size(s.bytes)}</small></label>`;
    }).join('');
    toolsBody.innerHTML = `<p>本地任务记录和截图共占用 <strong>${size(storage.total)}</strong>。</p>
      <details class="record-settings"><summary>归档与清理建议设置</summary>
        <form id="storageSettings" class="row">
          <label>等待继续多久后归档（分钟） <input id="minutes" type="number" min="0.01" step="any" required value="${minutes}"></label>
          <label>超过多少天建议清理 <input id="days" type="number" min="0.01" step="any" required value="${days}"></label>
          <label>超过多少 GB 建议清理 <input id="gb" type="number" min="0.01" step="any" required value="${gb}"></label>
          <button>保存设置</button>
        </form><small>归档不会删除记录。清理设置只用于生成建议，不会自动删除。</small>
      </details>
      <p>选择要管理的记录。运行中、等待继续或已收藏的记录不能批量操作。</p>
      <div class="record-choices">${choices || '<small>暂无本地任务记录。</small>'}</div>
      <div class="row record-actions"><span id="selectionCount"></span><button id="suggestRuns" type="button" ${records.some(s=>s.suggest)?'':'disabled'}>勾选建议清理项</button><i></i>
        <button id="mergeRuns" type="button" data-action="merge">创建合并回放</button><button id="deleteRuns" type="button" data-action="delete">删除所选记录</button></div>`;
    updateSelection();
  }
  async function manageWork(work) {
    if (toolsBusy) return;
    toolsBusy = true;
    toolsBody.inert = true;
    toolsMessage.textContent = '';
    try { await work(); }
    catch (error) { toolsMessage.textContent = error.message; }
    finally { toolsBusy = false; toolsBody.inert = false; }
  }
  $('#manage').onclick = () => {
    if (toolsBusy) return;
    options.open = false;
    toolsBody.textContent = '正在读取本地记录…';
    tools.showModal();
    return manageWork(async ()=>{ await refresh(); await loadTools(); });
  };
  tools.addEventListener('cancel',e=>{ if (toolsBusy) e.preventDefault(); });
  tools.querySelector('form[method=dialog]').addEventListener('submit',e=>{ if (toolsBusy) e.preventDefault(); });
  toolsBody.onchange = e=>{ if (e.target.matches('[data-id]')) updateSelection(); };
  toolsBody.onsubmit = e=>{
    e.preventDefault();
    const value = Object.fromEntries(['minutes','days','gb'].map(k=>[k,Number($('#'+k).value)]));
    return manageWork(async ()=>{
      await change('settings',value,null,toolsProject);
      await refresh();
      await loadTools();
      toolsMessage.textContent = '设置已保存。';
    });
  };
  toolsBody.onclick = async e=>{
    const button = e.target.closest('button');
    if (button?.id === 'suggestRuns') {
      for (const input of tools.querySelectorAll('[data-id]:not(:disabled)')) input.checked ||= input.hasAttribute('data-suggested');
      updateSelection();
    }
    const action = button?.dataset.action;
    if (!action || toolsBusy) return;
    const ids = selectedIds();
    const merge = action === 'merge';
    const confirmDialog = document.createElement('dialog');
    confirmDialog.className = 'confirm-delete';
    confirmDialog.setAttribute('aria-labelledby','batchTitle');
    confirmDialog.innerHTML = `<form method="dialog">
      <h2 id="batchTitle">${merge ? '创建合并回放' : '删除所选记录'}（${ids.length} 条）？</h2>
      <p>${merge ? '会创建一条新记录，按原始时间排列操作和事件。原记录会保留，复制截图会额外占用空间。' : '将永久删除所选任务的本地记录和归档截图。已导出的文件和业务系统数据不受影响。'}</p>
      <div class="row"><i></i><button value="cancel" autofocus>取消</button><button value="confirm"${merge?'':' class="danger"'}>${merge?'创建回放':'确认删除'}</button></div>
    </form>`;
    document.body.append(confirmDialog);
    const closed = new Promise(resolve=>confirmDialog.addEventListener('close',resolve,{once:true}));
    confirmDialog.showModal();
    await closed;
    confirmDialog.remove();
    if (confirmDialog.returnValue !== 'confirm') return;
    await manageWork(async ()=>{
      const result = await api('',{action,ids},toolsProject);
      if (result.id) location.href=runUrl({id:result.id,projectId:toolsProject});
      else { await refresh(); await loadTools(); toolsMessage.textContent = `已删除 ${ids.length} 条记录。`; }
    });
  };
  document.addEventListener('click', e=>{ if (!options.contains(e.target)) options.open = false; });
  options.addEventListener('keydown', e=>{
    if (options.open && e.key==='Escape') { options.open = false; optionsToggle.focus(); }
  });
  main.onclick = async e => {
    const {star,remove} = e.target.closest('button')?.dataset || {};
    if (remove) {
      if (await deleteRun(runs.find(r=>runKey(r)===remove))) await refresh();
      return;
    }
    if (star) {
      const run = runs.find(r=>runKey(r)===star);
      await change('favorite',!run.favorite,run.id,run.projectId);
      await refresh();
    }
  };
  await refresh();
  setInterval(()=>{ if (!document.hidden && !$('dialog[open]')) refresh().catch(console.warn); },5000);
}
