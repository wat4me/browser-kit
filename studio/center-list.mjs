import { t, actionLabel } from './center-i18n.mjs';
import { runKey, runUrl, filterProjects, main, $, statuses, esc, day, time, size, badge, picture, studioUrl, link, icon, productBar, deleteButton, deleteRun, viewShots, meta, api, change } from './center-common.mjs';
import { timeline } from './center-timeline.mjs';

export async function center() {
  document.title = t('app.centerTitle');
  main.innerHTML = productBar() + `<article class="home">
    <aside class="task-panel" aria-label="${esc(t('center.taskRecords'))}">
      <div class="panel-head">
        <div class="panel-title"><h1>${esc(t('center.taskRecords'))}</h1><span id="count"></span></div>
        <div class="panel-tools">
          <details class="record-options" id="recordOptions"><summary title="${esc(t('center.filterTasks'))}">${icon('search')}<span>${esc(t('center.filterTasks'))}</span></summary>
            <div class="row filters">
              <label class="control date" title="${esc(t('center.filterDateTitle'))}">${icon('calendar')}<span id="dateText">${esc(t('center.allDates'))}</span><input type="date" id="date" aria-label="${esc(t('center.updateDate'))}"></label>
              <button id="clearDate" hidden aria-label="${esc(t('center.clearDate'))}">×</button>
              <label class="control"><select id="status" aria-label="${esc(t('center.status'))}"><option value="">${esc(t('center.allStatuses'))}</option>${Object.keys(statuses).map(k=>`<option value="${k}">${esc(statuses[k])}</option>`).join('')}</select>${icon('down')}</label>
              <label class="control favorite"><input type="checkbox" id="fav">${icon('star')}${esc(t('center.favoriteOnly'))}</label>
              <label class="search">${icon('search')}<input type="search" id="q" aria-label="${esc(t('center.searchTasksAria'))}" placeholder="${esc(t('center.searchTasksPlaceholder'))}"></label>
            </div></details>
          <button id="manage" class="icon-button" aria-haspopup="dialog" title="${esc(t('center.manageLocal'))}" aria-label="${esc(t('center.manageLocal'))}">${icon('disk')}</button>
        </div>
      </div>
      <div id="list"></div>
    </aside>
    <section id="peek" class="detail-panel" hidden></section>
  </article>
    <dialog id="tools" class="record-dialog" aria-labelledby="toolsTitle">
      <div class="row"><h2 id="toolsTitle">${esc(t('center.manageLocal'))}</h2><i></i><form method="dialog"><button autofocus>${esc(t('center.close'))}</button></form></div>
      <div id="toolsBody"></div><p id="toolsMessage" role="status"></p>
    </dialog>`;
  let allRuns = [], runs, selected, version, toolsProject;
  let lastList, frames = [], index = 0, browsing = false;
  function frame() {
    const item = frames[index];
    const run = runs.find(r=>runKey(r)===selected);
    $('#shot').disabled = !item;
    $('#shot').onclick = ()=>viewShots(run.id,frames,item?.key,run.projectId);
    $('#shot').innerHTML = item ? `<img src="${picture(run.id,item.key,run.projectId)}" alt="${esc(t('replay.stepShotAlt'))}">` : `${icon('image')} ${esc(t('center.noScreenshot'))}`;
    $('#position').textContent = item?.label || t('center.noScreenshot');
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
    const info = {[t('center.fieldProject')]:run.projectDir || project, [t('center.fieldEnv')]:hosts, [t('center.fieldSession')]:names};
    const active = run.sessions.filter(s=>s.active);
    const live = active.length===1
      ? `<a class="btn review-live" href="${esc(studioUrl(run,active[0]))}">${icon('monitor')}${esc(t('center.viewLiveSession'))}</a>`
      : active.length>1
        ? `<details class="live-choices"><summary class="btn review-live">${icon('monitor')}${esc(t('center.viewLiveSession'))} ${icon('down')}</summary><div class="run-menu">${active.map(s=>link(run,s)).join('')}</div></details>`
        : '';
    peek.innerHTML = `<header class="detail-head">
      <div class="detail-title"><h2 title="${esc(run.task)}">${esc(run.task)}</h2>
      <div class="detail-sub">${badge(run)}<span>${esc(t('center.stepsCount',{n:run.steps}))}${run.evidence?.length?' · '+esc(t('center.evidenceCount',{n:run.evidence.length})):''}</span><time>${day(run.updated)} ${time(run.updated)}</time></div></div>
      <div class="detail-actions">${live}<a class="btn primary" href="${esc(runUrl(run))}">${icon('play')}${esc(t('center.viewReplay'))}</a></div>
      </header>
      <button id="shot" aria-label="${esc(t('center.zoomShot'))}"></button>
      <div class="row scrub"><button id="older" aria-label="${esc(t('center.prevShot'))}">${icon('back')}</button>
      <small id="position"></small><button id="newer" aria-label="${esc(t('center.nextShot'))}">${icon('next')}</button></div>
       <div id="gap" hidden></div>
      <div class="detail-info"><dl>${Object.entries(info).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd title="${esc(v)}">${esc(v || '—')}</dd></div>`).join('')}</dl>
      ${run.summary?`<p>${esc(run.summary)}</p>`:''}</div>`;
    frames = key ? [{key,label:t(run.cover?'center.coverLabel':'center.latestShot')}] : [];
    index = 0;
    frame();
    $('#older').onclick = ()=>{ if (index>0) { browsing=true; index--; frame(); } };
    $('#newer').onclick = ()=>{ if (index<frames.length-1) { browsing=true; index++; frame(); } };
    try {
      const detail = await api('?id='+run.id,null,run.projectId);
      if (stamp !== version) return;
      const entries = timeline(detail);
      frames = entries.flatMap(row=>['before','after'].filter(side=>row[side]).map(side=>({
        key:row[side], label:`#${row.n}　${row.t.type==='error'?t('center.errorFrame'):(row.t.action?actionLabel(row.t.action):t('center.genericOp'))+' · '+t(side==='before'?'compare.before':'compare.after')}`
      })));
      const lastWithImage = entries.findLastIndex(row=>row.before || row.after);
      if (lastWithImage >= 0) {
        const missing = entries.slice(lastWithImage+1).filter(row=>row.t.action).length;
        if (missing) {
          $('#gap').textContent = t('center.shotGap',{last:lastWithImage+1,missing});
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
    $('#dateText').textContent = $('#date').value || t('center.allDates');
    $('#clearDate').hidden = !$('#date').value;
    rows.sort((a,b)=>Number(b.status==='running')-Number(a.status==='running'));
    if (!rows.some(r=>runKey(r)===selected)) selected = rows.length ? runKey(rows[0]) : null;
    let date = '';
    const html = rows.map(r=>{
      const d = r.status==='running' ? t('center.executing') : day(r.updated);
      const label = d===day(Date.now()) ? t('center.today',{date:d}) : d;
      const heading = date===d ? '' : `<h3>${esc(label)}</h3>`;
      date = d;
      const {project} = meta(r);
      return heading + `<section class="task" data-run="${runKey(r)}" title="${esc(t('center.dblClickReplay'))}">
        <div class="caption"><div class="row"><a class="task-title" href="${esc(runUrl(r))}" title="${esc(r.task)}">${esc(r.task)}</a>${badge(r)}</div>
        <div class="facts"><span class="task-project" title="${esc(r.projectDir||project||t('center.localProject'))}">${icon('folder')}<span>${esc(project||t('center.localProject'))}</span></span><span>${icon('layers')}${esc(t('center.stepsCount',{n:r.steps}))}</span><time>${time(r.updated)}</time></div></div>
        <div class="task-actions"><button class="star" data-star="${runKey(r)}" aria-pressed="${!!r.favorite}" title="${esc(t(r.favorite?'center.unfavorite':'center.favorite'))}">${icon('star')}</button>${deleteButton(r,true)}</div></section>`;
    }).join('') || `<section class="empty">${esc(t(runs.length?'center.noMatchTasks':'center.noTasks'))}</section>`;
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
    $('#selectionCount').textContent = t('center.selectedCount',{n:count});
    $('#mergeRuns').disabled = count < 2;
    $('#deleteRuns').disabled = count < 1;
  }
  async function loadTools() {
    if (new Set(runs.map(r=>r.projectId)).size>1) {
      toolsBody.textContent = t('center.selectProjectFirst');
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
        <span title="${esc(run.task)}">${esc(run.task)}</span>${badge(run)}${run.favorite?`<small>${esc(t('center.favorited'))}</small>`:''}<small>${size(s.bytes)}</small></label>`;
    }).join('');
    toolsBody.innerHTML = `<p>${t('center.storageTotal',{size:size(storage.total)})}</p>
      <details class="record-settings"><summary>${esc(t('center.archiveSettings'))}</summary>
        <form id="storageSettings" class="row">
          <label>${esc(t('center.archiveMinutes'))} <input id="minutes" type="number" min="0.01" step="any" required value="${minutes}"></label>
          <label>${esc(t('center.cleanupDays'))} <input id="days" type="number" min="0.01" step="any" required value="${days}"></label>
          <label>${esc(t('center.cleanupGb'))} <input id="gb" type="number" min="0.01" step="any" required value="${gb}"></label>
          <button>${esc(t('center.saveSettings'))}</button>
        </form><small>${esc(t('center.archiveSettingsHint'))}</small>
      </details>
      <p>${esc(t('center.batchHint'))}</p>
      <div class="record-choices">${choices || `<small>${esc(t('center.noLocalRecords'))}</small>`}</div>
      <div class="row record-actions"><span id="selectionCount"></span><button id="suggestRuns" type="button" ${records.some(s=>s.suggest)?'':'disabled'}>${esc(t('center.suggestCleanup'))}</button><i></i>
        <button id="mergeRuns" type="button" data-action="merge">${esc(t('center.createMergeReplay'))}</button><button id="deleteRuns" type="button" data-action="delete">${esc(t('center.deleteSelected'))}</button></div>`;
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
    toolsBody.textContent = t('center.readingRecords');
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
      toolsMessage.textContent = t('center.settingsSaved');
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
      <h2 id="batchTitle">${esc(t('center.batchTitle',{action:t(merge?'center.createMergeReplay':'center.deleteSelected'),n:ids.length}))}</h2>
      <p>${esc(t(merge?'center.mergeDesc':'center.deleteBatchDesc'))}</p>
      <div class="row"><i></i><button value="cancel" autofocus>${esc(t('center.cancel'))}</button><button value="confirm"${merge?'':' class="danger"'}>${esc(t(merge?'center.createReplay':'center.confirmDelete'))}</button></div>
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
      else { await refresh(); await loadTools(); toolsMessage.textContent = t('center.deletedBatch',{n:ids.length}); }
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
