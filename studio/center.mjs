import { t, evidenceResultLabel } from './center-i18n.mjs';
import { main, $, offline, id, esc, day, time, picture, icon, stepIcon, productBar, deleteRun, viewShots, api, change } from './center-common.mjs';
import { reviewHeader, groupedSteps } from './center-view.mjs';
import { createPreview } from './center-preview.mjs';
import { createPlayer } from './center-player.mjs';
import { timeline } from './center-timeline.mjs';
import { compareShots } from './center-compare.mjs';

async function review() {
  let run = offline || await api('?id='+encodeURIComponent(id));
  const intervalKey = 'browser-kit.replay.interval';
  const stopMotionKey = 'browser-kit.replay.stopmotion';
  const defaultInterval = 300, minInterval = 100, maxInterval = 60000;
  let interval = defaultInterval;
  let stopMotion = false;
  try {
    const saved = Number(localStorage.getItem(intervalKey));
    if (Number.isFinite(saved) && saved > 0) interval = Math.min(maxInterval, Math.max(minInterval, Math.round(saved)));
    stopMotion = localStorage.getItem(stopMotionKey) === '1';
  } catch {}
  let rows = timeline(run), timer;
  const player = createPlayer();
  const { state, visibleSides } = player;
  const count = run.evidence?.length || 0;
  const keyOnly = () => !!$('#keyOnly')?.checked;
  let followTimeline = true, opDetailsOpen = false;
  document.title = t('app.replayTitle',{task:run.task});
  main.innerHTML = productBar(run) + reviewHeader(run) + `<article class="replay">
    <div class="workspace"><section class="preview" aria-label="${esc(t('replay.stageArea'))}">
      <div class="stage-bar"><span class="stage-title">${esc(t('replay.stageTitle'))}</span><div class="stage-actions">
        <span class="segmented shot-side" role="group" aria-label="${esc(t('replay.shotSwitch'))}">
          <button id="before" type="button">${esc(t('compare.before'))}</button><button id="after" type="button">${esc(t('compare.after'))}</button>
        </span>
        ${offline?'':`<button id="markEvidence" class="btn" type="button">${esc(t('replay.markEvidence'))}</button><button id="cover" class="icon-button" type="button" title="${esc(t('replay.setCover'))}" aria-label="${esc(t('replay.setCover'))}">${icon('image')}</button>`}
        <button id="compare" class="btn" type="button" disabled>${esc(t('studio.compare'))}</button>
        <button id="zoom" type="button" class="icon-button" title="${esc(t('center.zoomShot'))}" aria-label="${esc(t('center.zoomShot'))}">${icon('expand')}</button>
      </div></div>
      <div class="stage-wrap"><button id="screen" class="work-stage" aria-label="${esc(t('center.zoomShot'))}"></button></div>
      <div class="playbar">
        <input id="progress" type="range" min="1" max="${Math.max(1,rows.length)}" value="1" step="1" aria-label="${esc(t('replay.progressAria'))}">
        <div class="play-controls">
          <div class="transport">
            <button id="prev" title="${esc(t('replay.prevStep'))}" aria-label="${esc(t('replay.prevStep'))}">${icon('back')}</button>
            <button id="play" title="${esc(t('replay.play'))}" aria-label="${esc(t('replay.play'))}">${icon('play')}</button>
            <button id="next" title="${esc(t('replay.nextStep'))}" aria-label="${esc(t('replay.nextStep'))}">${icon('next')}</button>
            <span class="step-count"><input id="jump" type="number" min="1" max="${Math.max(1,rows.length)}" aria-label="${esc(t('replay.jumpAria'))}"> ${esc(t('replay.stepsSuffix',{n:rows.length}))}</span>
          </div>
          <div class="play-settings">
            <label class="interval" title="${esc(t('replay.intervalTitle'))}">${esc(t('replay.interval'))}<input id="interval" type="number" min="${minInterval/1000}" max="${maxInterval/1000}" step="0.1" value="${interval/1000}" aria-label="${esc(t('replay.intervalTitle'))}">s</label>
            <span class="transition segmented" role="radiogroup" aria-label="${esc(t('replay.transitionAria'))}" title="${esc(t('replay.transitionTitle'))}">
              <label title="${esc(t('replay.smoothTitle'))}"><input type="radio" name="transition" value="smooth" ${stopMotion?'':'checked'}>${esc(t('replay.smooth'))}</label>
              <label title="${esc(t('replay.cutTitle'))}"><input type="radio" name="transition" value="cut" ${stopMotion?'checked':''}>${esc(t('replay.cut'))}</label>
            </span>
          </div>
        </div>
      </div>
      <div id="info" class="current-op"></div>
    </section>
    <section class="rail" aria-labelledby="replayTimelineTitle">
      <div class="timeline-tools">
        <h2 class="work-panel-title" id="replayTimelineTitle">${esc(t('replay.timelineTitle'))}
          ${count?`<label class="issue-toggle evidence-toggle"><input type="checkbox" id="keyOnly" checked>${esc(t('replay.keyEvidenceOnly',{n:count}))}</label>`:''}</h2>
        <label class="search">${icon('search')}<input type="search" aria-label="${esc(t('replay.searchStepAria'))}" placeholder="${esc(t('replay.searchStepPlaceholder'))}" id="search"></label>
        <div class="timeline-filters">
          <label class="control"><select id="role" aria-label="${esc(t('replay.filterSessionAria'))}"><option value="">${esc(t('replay.allSessions'))}</option>${run.sessions.map((s,i)=>`<option value="${s.sid}">${esc(s.name)} · ${i+1}</option>`).join('')}</select>${icon('down')}</label>
          <label class="issue-toggle"><input id="issue" type="checkbox">${esc(t('replay.issuesOnly'))}</label>
        </div>
      </div>
      <div id="steps"></div></section></div></article>`;
  const more = $('#moreRun');
  const menus = [more,$('.live-choices')].filter(Boolean);
  document.addEventListener('click',e=>{
    for (const menu of menus) {
      if (!menu.contains(e.target) || e.target.closest('a,button')) menu.open = false;
    }
  });
  for (const menu of menus) menu.ontoggle = ()=>{ if (menu.open) stop(); };
  const { showScreen, prefetchScreen } = createPreview($('#screen'), key=>picture(id,key), ()=>stopMotion);
  function select(row,which) {
    player.select(row,which);
    const { side } = state;
    const key = row?.[side];
    $('#screen').disabled = !key;
    $('#zoom').disabled = !key;
    showScreen(key);
    prefetchScreen(row,side,state.frames);
    $('#screen').onclick = ()=>{
      stop();
      const shots = state.frames.map(({row:r,side:k})=>({
        key:r[k], label:`#${r.n}　${r.t.type==='error'?t('center.errorFrame'):t(k==='before'?'compare.before':'compare.after')}`
      }));
      viewShots(id,shots,key);
    };
    $('#jump').value = row?.n || '';
    paintProgress(row?.n || 1);
    $('#compare').disabled=!(row?.before && row?.after);
    for (const k of ['before','after']) {
      $('#'+k).disabled = !row?.[k] || (keyOnly() && !row.selectedSides.includes(k));
      $('#'+k).classList.toggle('active',side===k && !!key);
    }
    if (!offline) {
      $('#markEvidence').disabled=!key;
      $('#markEvidence').textContent=t(row?.evidence?.[side]?'replay.editEvidence':'replay.markEvidence');
      $('#cover').disabled = !key;
      setControl($('#cover'),'image',t(key && run.cover===key?'replay.currentCover':'replay.setCover'),!!key && run.cover===key);
    }
    const old = $('#steps .active');
    old?.classList.remove('active');
    old?.removeAttribute('aria-current');
    const el = $('#steps [data-n="'+row?.n+'"]'+(keyOnly()?'[data-side="'+side+'"]':''));
    if (el) {
      el.closest('details').open = true;
      el.classList.add('active');
      el.setAttribute('aria-current','step');
      if (followTimeline) {
        const rail = $('#steps');
        const delta = el.getBoundingClientRect().top - rail.getBoundingClientRect().top;
        const heading = el.closest('.role-group').firstElementChild.offsetHeight;
        const pageTop = el.closest('details').getBoundingClientRect().top - rail.getBoundingClientRect().top;
        if (pageTop < heading && delta + el.offsetHeight - pageTop <= rail.clientHeight - heading) {
          rail.scrollTop += pageTop - heading;
        } else if (delta < heading || delta + el.offsetHeight > rail.clientHeight) {
          rail.scrollTop += delta - rail.clientHeight/2;
        }
      }
    }
    const alerts = row && [row.t.message,...row.t.warnings||[],...row.t.after?.alerts||[]].filter(Boolean);
    const alertText = alerts?.join(' · ') || '';
    $('#info').innerHTML = row ? `<div class="op-head">
      <div class="op-main"><span class="op-action">${icon(stepIcon(row))}${esc(row.verb)}</span><span class="op-target" title="${esc(row.detail || row.name)}">${esc(row.detail || '—')}</span>${alertText?`<span class="op-alert-chip" title="${esc(alertText)}">${icon('alert')}<span>${esc(alertText)}</span></span>`:''}</div>
      <div class="op-meta"><span class="op-role" title="${esc(row.role)}">${esc(t('replay.sessionLabel',{role:row.role}))}</span><time title="${day(row.t.ts)} ${time(row.t.ts)}">${time(row.t.ts)}</time></div></div>
      <details class="op-details"${opDetailsOpen?' open':''}><summary>${esc(t('replay.opDetails'))}</summary><pre>${esc(JSON.stringify(row.t,null,2))}</pre></details>`
      : `<span class="op-empty">${esc(t('replay.noMatchOp'))}</span>`;
    const details = $('#info .op-details');
    details?.addEventListener('toggle', ()=>{ opDetailsOpen = details.open; });
  }
  function paintProgress(n) {
    const progress = $('#progress');
    if (!progress) return;
    const max = Math.max(1, Number(progress.max) || 1);
    const value = Math.max(1, Math.min(max, n || 1));
    progress.value = value;
    progress.style.setProperty('--progress', `${max > 1 ? (value - 1) / (max - 1) * 100 : 100}%`);
  }
  function setControl(button, symbol, label, active) {
    button.innerHTML = icon(symbol);
    button.title = label;
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-pressed',String(active));
  }
  function stop() {
    clearInterval(timer);
    timer=null;
    setControl($('#play'),'play',t('replay.play'),false);
  }
  function startTimer() {
    clearInterval(timer);
    timer=setInterval(advance,interval);
  }
  function readInterval() {
    const value = Number($('#interval').value);
    interval = Number.isFinite(value) && value > 0
      ? Math.min(maxInterval, Math.max(minInterval, Math.round(value * 1000)))
      : defaultInterval;
    $('#interval').value = interval / 1000;
    try { localStorage.setItem(intervalKey, String(interval)); } catch {}
    if (timer) startTimer();
  }
  function filter(prefer) {
    stop();
    followTimeline = true;
    const q = $('#search').value.toLowerCase();
    const role = $('#role').value, issues = $('#issue').checked, only = keyOnly();
    player.filter(rows, { q, role, issues, only });
    $('#steps').innerHTML = groupedSteps(state.filtered,only);
    select(state.filtered.includes(prefer) ? prefer : state.filtered[0]);
  }
  function move(delta) {
    followTimeline = true;
    const next = player.adjacent(delta);
    if (next) select(next.row,next.side); else stop();
  }
  function advance() {
    const next = player.adjacent(1,true);
    if (next) select(next.row,next.side); else stop();
  }
  function jump(n,k) {
    followTimeline = true;
    const row = rows[n-1];
    if (!row) return;
    if (!state.filtered.includes(row)) {
      if (keyOnly()) $('#keyOnly').checked = false;
      $('#search').value = $('#role').value = '';
      $('#issue').checked = false;
      filter(row);
    }
    select(row,k);
  }
  for (const k of ['role','issue','search']) $('#'+k).oninput = ()=>filter();
  if (count) $('#keyOnly').onchange = ()=>{
    const { current:previous, side:which } = state;
    filter(previous);
    if (previous && state.current===previous && visibleSides(previous).includes(which)) select(previous,which);
  };
  $('#jump').onchange = e=>jump(+e.target.value);
  $('#progress').oninput = e=>{
    const max = Math.max(1, Number(e.target.max) || 1);
    e.target.style.setProperty('--progress', `${max > 1 ? (Number(e.target.value) - 1) / (max - 1) * 100 : 100}%`);
  };
  $('#progress').onchange = e=>jump(+e.target.value);
  $('#zoom').onclick = ()=>$('#screen').click();
  $('#steps').addEventListener('pointerdown', e=>{ followTimeline = !!e.target.closest('button[data-n]'); });
  $('#steps').addEventListener('wheel', ()=>{ followTimeline = false; }, {passive:true});
  $('#steps').addEventListener('touchmove', ()=>{ followTimeline = false; }, {passive:true});
  $('#steps').onclick = e=>{
    const btn = e.target.closest('[data-n]');
    if (btn) jump(+btn.dataset.n,btn.dataset.side);
  };
  $('#prev').onclick = ()=>move(-1);
  $('#next').onclick = ()=>move(1);
  $('#interval').onchange = readInterval;
  for (const radio of document.querySelectorAll('input[name="transition"]')) radio.onchange = e=>{
    if (!e.target.checked) return;
    stopMotion = e.target.value === 'cut';
    try { localStorage.setItem(stopMotionKey, stopMotion ? '1' : '0'); } catch {}
  };
  $('#play').onclick = ()=>{
    if (timer) return stop();
    followTimeline = true;
    if (!state.frames.length) return;
    const { current, side } = state;
    const at = state.frames.findIndex(f=>f.row===current && f.side===side);
    if (at < 0) advance();
    else if (at===state.frames.length-1) select(state.frames[0].row,state.frames[0].side);
    setControl($('#play'),'pause',t('replay.pause'),true);
    startTimer();
  };
  for (const k of ['before','after']) $('#'+k).onclick = ()=>select(state.current,k);
  $('#compare').onclick=()=>{
    stop();
    const row=state.current;
    compareShots(picture(id,row.before),picture(id,row.after),row.t.seq??row.n);
  };
  document.onkeydown = e=>{
    if ($('dialog[open]')) return;
    const openMenu = menus.find(menu=>menu.open);
    if (openMenu && e.key==='Escape') {
      openMenu.open = false;
      openMenu.querySelector('summary').focus();
      return;
    }
    if (openMenu || e.target.closest('summary') || (e.key===' ' && e.target.closest('button,a'))) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key==='ArrowRight') move(1);
    if (e.key==='ArrowLeft') move(-1);
    if (e.key===' ') { e.preventDefault(); $('#play').click(); }
  };
  if (!offline) $('#markEvidence').onclick=()=>{
    stop();
    const {current,side}=state;
    const previous=current.evidence?.[side];
    const dialog=document.createElement('dialog');
    dialog.innerHTML=`<form><h2>${esc(t('replay.evidenceTitle'))}</h2><p><label>${esc(t('replay.evidenceCaption'))} <input name="caption" required maxlength="160"></label></p><p><label>${esc(t('replay.evidenceResult'))} <select name="result"><option value="unknown">${esc(evidenceResultLabel('unknown'))}</option><option value="pass">${esc(evidenceResultLabel('pass'))}</option><option value="fail">${esc(evidenceResultLabel('fail'))}</option></select></label></p><button type="button" id="cancelMark">${esc(t('center.cancel'))}</button> <button type="button" id="removeMark">${esc(t('replay.removeMark'))}</button> <button class="primary" type="submit">${esc(t('replay.save'))}</button></form>`;
    main.append(dialog);
    const form=dialog.querySelector('form');
    form.elements.caption.value=previous?.title||'';
    form.elements.result.value=previous?.result||'unknown';
    dialog.onclose=()=>dialog.remove();
    $('#cancelMark').onclick=()=>dialog.close();
    $('#removeMark').hidden=!previous;
    async function save(remove){
      await change('evidence',{sid:current.sid,seq:current.t.seq,side,title:form.elements.caption.value,result:form.elements.result.value,remove});
      location.reload();
    }
    $('#removeMark').onclick=()=>save(true);
    form.onsubmit=e=>{e.preventDefault();save(false)};
    dialog.showModal();
  };
  if (!offline) $('#cover').onclick = async ()=>{
    stop();
    const { current, side } = state;
    await change('cover',current[side]);
    run = await api('?id='+id);
    rows = timeline(run);
    const selected = rows[current.n-1], which = side;
    filter(selected);
    select(selected,which);
  };
  if ($('[data-remove]')) $('[data-remove]').onclick = async ()=>{
    stop();
    if (await deleteRun(run)) location.replace('./');
  };
  if ($('#finish')) $('#finish').onclick = async ()=>{
    const summary = prompt(t('replay.finishPrompt'));
    if (summary!==null) { await change('finish',summary); location.reload(); }
  };
  const cover = rows.find(r=>r.before===run.cover || r.after===run.cover);
  filter(count ? undefined : cover || rows.findLast(r=>r.t.action==='screenshot' && r.after) || rows.findLast(r=>r.after));
  if (!count && cover) select(cover,cover.before===run.cover?'before':'after');
}

try {
  if (!offline && new URLSearchParams(location.search).has('studio')) await (await import('./center-live.mjs')).live();
  else if (id) await review();
  else await (await import('./center-list.mjs')).center();
} catch (error) {
  main.textContent = error.message;
}
