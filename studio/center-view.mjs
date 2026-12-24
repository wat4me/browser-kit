import { projectId, esc, offline, icon, link, badge, studioUrl, deleteButton, day, stepIcon } from './center-common.mjs';

function reviewHeader(run) {
  const active = run.sessions.filter(s=>s.active);
  return `<div class="review-nav">
    ${offline?'':`<a class="review-back" href="./" title="返回任务记录">${icon('back')}<span>任务记录</span></a><span class="review-divider" aria-hidden="true"></span>`}
    <h1 title="${esc(run.task)}">${esc(run.task)}</h1><i></i>
    ${!offline && active.length===1 ? `<a class="btn review-live" href="${esc(studioUrl(run,active[0]))}" title="实时调试：${esc(active[0].name)}">${icon('monitor')}进入实时调试</a>` : ''}
    ${!offline && active.length>1 ? `<details class="live-choices"><summary class="btn review-live">${icon('monitor')}选择实时会话 ${icon('down')}</summary><div class="run-menu">${active.map(s=>link(run,s)).join('')}</div></details>` : ''}
    ${badge(run)}
    <details id="moreRun">
      <summary title="任务信息与操作" aria-label="更多任务操作">${icon('more')}</summary>
      <div class="run-menu">
        <strong>${esc(run.task)}</strong>
        <small>${run.id}</small>
        <small>${day(run.created)} · ${run.sessions.length} 个会话 · ${run.steps} 步</small>
        ${run.summary?`<p>${esc(run.summary)}</p>`:''}
        ${offline?'':`<hr>
          ${run.finished || run.status==='running'?'':'<button id="finish">标记结束</button>'}
          <a class="btn" href="./api/runs/export?id=${run.id}${projectId?'&project='+encodeURIComponent(projectId):''}">导出离线报告</a>
          ${deleteButton(run)}`}
      </div>
    </details></div>`;
}

function evidenceButtons(row) {
  return row.selectedSides.map(k=>{
    const e = row.evidence[k];
    const status = {pass:'通过',fail:'失败',unknown:'待核实'}[e.result];
    return `<button data-n="${row.n}" data-side="${k}" class="work-step proof">
      <span class="step-number">${row.n}</span><span class="proof-body">
      <small class="proof-${esc(e.result)}">${status} · 操作${k==='before'?'前':'后'}</small>
      ${esc(e.title)}</span></button>`;
  }).join('');
}
function groupedSteps(rows, keyOnly) {
  const roles = [];
  for (const row of rows) {
    if (roles.at(-1)?.start !== row.roleStart) roles.push({start:row.roleStart,role:row.role,sid:row.sid,pages:[]});
    const pages = roles.at(-1).pages;
    if (pages.at(-1)?.[0].pageStart !== row.pageStart) pages.push([]);
    pages.at(-1).push(row);
  }
  const tones = new Map();
  const tone = sid => {
    if (!tones.has(sid)) tones.set(sid, tones.size % 6);
    return 'tone-' + tones.get(sid);
  };
  function pageGroup(items) {
    const {id,title,path} = items[0].page;
    const label = '窗口 '+id+(items[0].returning?' ↩':'');
    const hint = title || path;
    const issues = items.filter(r=>r.issue).length;
    return `<details class="page-group" ${keyOnly?'open':''}><summary title="${esc([label,hint].filter(Boolean).join(' · '))}">
      <span class="page-name">${esc(label)}${hint?`<small>${esc(hint)}</small>`:''}</span>
      ${issues?`<em title="${issues} 条异常">${icon('alert')} ${issues}</em>`:''}<b>${items.length}</b></summary>
      <div class="page-steps">${items.map(r=> keyOnly ? evidenceButtons(r) : `<button data-n="${r.n}" class="work-step${r.issue?' error':''}" title="${esc(r.name)}">
        <span class="step-number">${r.n}</span><span class="step-icon">${r.evidence?'★':icon(stepIcon(r))}</span>
        <span class="step-body"><span class="step-action">${esc(r.verb)}</span>${r.detail?`<span class="step-target">${esc(r.detail)}</span>`:''}</span>
        ${r.t.action?`<span class="work-source ${r.t.inputMode==='viewer'?'human':'cli'}">${r.t.inputMode==='viewer'?'人工':'CLI'}</span>`:''}</button>`).join('')}</div>
      </details>`;
  }
  return roles.map(g=>`<div class="role-group"><div class="role-heading"><span class="role-dot ${tone(g.sid)}"></span><span class="role-name" title="${esc(g.role)}">${esc(g.role)}</span><small>${g.pages.length} 个窗口段</small></div>
    ${g.pages.map(pageGroup).join('')}</div>`).join('');
}
export { reviewHeader, groupedSteps };
