import { t, evidenceResultLabel } from './center-i18n.mjs';
import { projectId, esc, offline, icon, link, badge, studioUrl, deleteButton, day, stepIcon } from './center-common.mjs';

function reviewHeader(run) {
  const active = run.sessions.filter(s=>s.active);
  return `<div class="review-nav">
    ${offline?'':`<a class="review-back" href="./" title="${esc(t('replay.backTasks'))}">${icon('back')}<span>${esc(t('center.taskRecords'))}</span></a><span class="review-divider" aria-hidden="true"></span>`}
    <h1 title="${esc(run.task)}">${esc(run.task)}</h1><i></i>
    ${!offline && active.length===1 ? `<a class="btn review-live" href="${esc(studioUrl(run,active[0]))}" title="${esc(t('center.debugLive',{name:active[0].name}))}">${icon('monitor')}${esc(t('replay.enterDebug'))}</a>` : ''}
    ${!offline && active.length>1 ? `<details class="live-choices"><summary class="btn review-live">${icon('monitor')}${esc(t('replay.selectLive'))} ${icon('down')}</summary><div class="run-menu">${active.map(s=>link(run,s)).join('')}</div></details>` : ''}
    ${badge(run)}
    <details id="moreRun">
      <summary title="${esc(t('replay.moreTitle'))}" aria-label="${esc(t('replay.moreAria'))}">${icon('more')}</summary>
      <div class="run-menu">
        <strong>${esc(run.task)}</strong>
        <small>${run.id}</small>
        <small>${esc(t('replay.sessionsSteps',{date:day(run.created),sessions:run.sessions.length,steps:run.steps}))}</small>
        ${run.summary?`<p>${esc(run.summary)}</p>`:''}
        ${offline?'':`<hr>
          ${run.finished || run.status==='running'?'':`<button id="finish">${esc(t('replay.markFinish'))}</button>`}
          <a class="btn" href="./api/runs/export?id=${run.id}${projectId?'&project='+encodeURIComponent(projectId):''}">${esc(t('replay.exportOffline'))}</a>
          ${deleteButton(run)}`}
      </div>
    </details></div>`;
}

function evidenceButtons(row) {
  return row.selectedSides.map(k=>{
    const e = row.evidence[k];
    const sideLabel = t(k==='before'?'compare.before':'compare.after');
    return `<button data-n="${row.n}" data-side="${k}" class="work-step proof">
      <span class="step-number">${row.n}</span><span class="proof-body">
      <small class="proof-${esc(e.result)}">${esc(evidenceResultLabel(e.result))} · ${esc(sideLabel)}</small>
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
    const label = t('replay.windowLabel',{id})+(items[0].returning?' ↩':'');
    const hint = title || path;
    const issues = items.filter(r=>r.issue).length;
    return `<details class="page-group" ${keyOnly?'open':''}><summary title="${esc([label,hint].filter(Boolean).join(' · '))}">
      <span class="page-name">${esc(label)}${hint?`<small>${esc(hint)}</small>`:''}</span>
      ${issues?`<em title="${esc(t('replay.issuesTitle',{n:issues}))}">${icon('alert')} ${issues}</em>`:''}<b>${items.length}</b></summary>
      <div class="page-steps">${items.map(r=> keyOnly ? evidenceButtons(r) : `<button data-n="${r.n}" class="work-step${r.issue?' error':''}" title="${esc(r.name)}">
        <span class="step-number">${r.n}</span><span class="step-icon">${r.evidence?'★':icon(stepIcon(r))}</span>
        <span class="step-body"><span class="step-action">${esc(r.verb)}</span>${r.detail?`<span class="step-target">${esc(r.detail)}</span>`:''}</span>
        ${r.t.action?`<span class="work-source ${r.t.inputMode==='viewer'?'human':'cli'}">${esc(t(r.t.inputMode==='viewer'?'replay.sourceHuman':'replay.sourceCli'))}</span>`:''}</button>`).join('')}</div>
      </details>`;
  }
  return roles.map(g=>`<div class="role-group"><div class="role-heading"><span class="role-dot ${tone(g.sid)}"></span><span class="role-name" title="${esc(g.role)}">${esc(g.role)}</span><small>${esc(t('replay.windowSegments',{n:g.pages.length}))}</small></div>
    ${g.pages.map(pageGroup).join('')}</div>`).join('');
}
export { reviewHeader, groupedSteps };
