import { t, getLang } from './center-i18n.mjs'
import { filterProjects, main, $, esc, icon, productBar } from './center-common.mjs'

function status(s) {
  if(s.state==='stale')return ['stale',t('live.stale')]
  if(s.state==='legacy' || s.state==='unavailable')return ['offline',t(s.state==='legacy'?'live.legacy':'live.unavailable')]
  if(s.locked)return ['human',t('live.human')]
  if(s.state==='paused')return ['paused',t('live.paused')]
  return s.activeCommand ? ['busy',t('live.busy')] : ['ready',t('live.ready')]
}

function elapsed(start) {
  if(!start)return t('live.unknownDuration')
  const n=Math.max(0,Math.floor((Date.now()-start)/1000))
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}

const online=s=>['running','paused'].includes(s.state)
const key=s=>s.name+':'+s.instance
const studio=s=>'./?'+new URLSearchParams({studio:1,session:s.name,instance:s.instance})
function badge(s){
  const [state,label]=status(s)
  const color={ready:'running',busy:'running',human:'human',paused:'waiting',stale:'interrupted'}
  return `<span class="badge ${color[state]||''}">${esc(label)}</span>`
}

export async function live() {
  document.title=t('app.liveTitle')
  main.innerHTML=productBar()+`<article class="home live-home">
    <aside class="task-panel" aria-label="${esc(t('live.heading'))}">
      <div class="panel-head">
        <div class="panel-title"><h1>${esc(t('live.heading'))}</h1><span id="count"></span></div>
        <div class="panel-tools">
          <details class="record-options" id="recordOptions"><summary title="${esc(t('live.filterSessions'))}">${icon('search')}<span>${esc(t('live.filterSessions'))}</span></summary>
            <div class="row filters">
              <label class="control"><select id="status" aria-label="${esc(t('live.filterStatus'))}"><option value="">${esc(t('live.allStatuses'))}</option>
                <option value="ready">${esc(t('live.ready'))}</option><option value="busy">${esc(t('live.busy'))}</option><option value="human">${esc(t('live.human'))}</option>
                <option value="paused">${esc(t('live.paused'))}</option><option value="offline">${esc(t('live.offline'))}</option><option value="stale">${esc(t('live.stale'))}</option>
              </select>${icon('down')}</label>
              <label class="search">${icon('search')}<input type="search" id="q" aria-label="${esc(t('live.searchAria'))}" placeholder="${esc(t('live.searchPlaceholder'))}"></label>
            </div>
          </details>
          <button class="icon-button" id="refresh-live" title="${esc(t('live.refreshAria'))}" aria-label="${esc(t('live.refreshAria'))}">${icon('refresh')}</button>
        </div>
      </div>
      <div id="list"><div class="empty">${esc(t('live.loading'))}</div></div>
    </aside>
    <section id="peek" class="detail-panel" aria-label="${esc(t('live.detailAria'))}" hidden>
      <header class="detail-head">
        <div class="detail-title"><h2></h2><div class="detail-sub"></div></div>
        <div class="detail-actions">
          <button class="btn" id="end-live"></button>
          <a class="btn primary" id="enter-live">${icon('play')}${esc(t('live.enterStudio'))}</a>
        </div>
      </header>
      <a id="shot" aria-label="${esc(t('live.previewAria'))}"></a>
      <div class="row scrub"><small id="position"></small></div>
      <div class="detail-info"><dl></dl></div>
    </section>
    <p role="alert" hidden></p>
  </article>
  <dialog class="confirm-delete" aria-labelledby="live-question"><form method="dialog"><h2 id="live-question"></h2><p></p>
    <div class="row"><i></i><button autofocus value="cancel">${esc(t('center.cancel'))}</button><button class="danger" value="ok"></button></div>
  </form></dialog>`
  const list=$('#list'), peek=$('#peek'), shot=$('#shot'), options=$('#recordOptions')
  const search=$('#q'), filter=$('#status'), dialog=$('dialog'), error=$('.live-home [role=alert]'), refresh=$('#refresh-live')
  const small=matchMedia('(max-width:850px)')
  $('#projectFilter').onchange=()=>render()
  let sessions=[], selected, lastList, lastDetail, request, retry=false

  function tick(){
    for(const time of main.querySelectorAll('[data-start]'))time.textContent=elapsed(Number(time.dataset.start))
  }
  function row(s){
    const action=online(s)?t('live.closeSession'):s.state==='stale'?t('live.cleanRecord'):''
    const title=online(s)?s.title || s.hostname || t('live.untitledPage'):t('live.sessionOffline')
    return `<section class="task" data-key="${esc(key(s))}" data-state="${status(s)[0]}" title="${online(s)?esc(t('live.dblClickStudio')):esc(title)}">
      <div class="caption"><div class="row">
        <a class="task-title" ${online(s)?'href="'+esc(studio(s))+'"':'tabindex="0" role="button"'}>${esc(s.name)}</a>${badge(s)}
      </div>
      <div class="facts"><span class="task-project" title="${esc(title)}">${icon('monitor')}<span>${esc([s.projectName,title].filter(Boolean).join(' · '))}</span></span>
        ${online(s)?`<span>${icon('layers')}${esc(t('center.stepsCount',{n:s.steps}))}</span><time data-start="${s.startedAt||0}"></time>`:''}
      </div></div>
      ${action?`<div class="task-actions"><button class="remove" title="${esc(action)}" aria-label="${esc(action+' '+s.name)}">${icon('trash')}</button></div>`:''}
    </section>`
  }

  async function preview(s){
    if(!s?.startedAt || small.matches || document.hidden)return
    const image=new Image()
    request=image
    image.alt=t('live.previewAlt',{name:s.name})
    image.src='./api/live/preview?'+new URLSearchParams({name:s.name,instance:s.instance})
    try {
      await image.decode()
      if(request!==image)return
      shot.replaceChildren(image)
      $('#position').textContent=t('live.updatedAt',{time:new Date().toLocaleTimeString(getLang()==='en'?'en-US':'zh-CN',{hour12:false})})
    } catch {
      if(request!==image)return
      shot.textContent=t('live.previewUnavailable')
      $('#position').textContent=t('live.retrying')
    } finally { if(request===image)request=null }
  }

  function render(update=false,choice=selected){
    const query=search.value.trim().toLowerCase()
    options.classList.toggle('has-filters',!!(filter.value || query))
    const rows=filterProjects(sessions).filter(s=>(!filter.value || filter.value===status(s)[0]) &&
      [s.name,s.projectDir,s.title,s.hostname].join(' ').toLowerCase().includes(query))
    $('#count').textContent=rows.length
    const active=rows.filter(online), inactive=rows.filter(s=>!online(s))
    const html=(active.length?`<h3>${esc(t('live.onlineSection'))}</h3>`+active.map(row).join(''):'')+
      (inactive.length?`<h3>${esc(t('live.offlineSection'))}</h3>`+inactive.map(row).join(''):'')
    const contents=html || `<div class="empty">${sessions.length?esc(t('live.noMatchSessions')):
      `${esc(t('live.noRunningSessions'))}<p>${esc(t('live.startHint'))}</p><code>browser-kit -s=demo open about:blank</code>`}</div>`
    if(lastList!==contents){
      list.innerHTML=contents
      lastList=contents
    }
    const s=rows.find(r=>key(r)===choice) || active[0] || inactive[0]
    const changed=selected!==(s && key(s))
    selected=s && key(s)
    for(const item of list.querySelectorAll('.task'))item.setAttribute('aria-current',String(item.dataset.key===selected))
    peek.hidden=!s
    if(changed){
      request=null
      shot.replaceChildren()
      $('#position').textContent=''
      peek.scrollTop=0
    }
    if(!s){lastDetail=null;return}
    const stamp=JSON.stringify(s)
    if(lastDetail!==stamp){
      lastDetail=stamp
      $('.detail-title h2').textContent=s.name
      $('.detail-sub').innerHTML=badge(s)+(online(s)?`<span>${esc(t('center.stepsCount',{n:s.steps}))}</span><time data-start="${s.startedAt||0}"></time>`:'')
      const end=$('#end-live'),enter=$('#enter-live')
      end.hidden=!online(s) && s.state!=='stale'
      end.textContent=t(online(s)?'live.closeSession':'live.cleanRecord')
      end.onclick=()=>confirmAction(s)
      enter.hidden=!online(s)
      if(online(s)){
        enter.href=shot.href=studio(s)
        if(changed)shot.textContent=t('live.fetchingPreview')
      }else{
        shot.removeAttribute('href')
        shot.textContent=t(s.state==='stale'?'live.processExited':'live.cannotConnect')
      }
      if(online(s) && !s.startedAt)shot.textContent=t('live.restartToPreview')
      $('.scrub').hidden=!s.startedAt
      const fields=online(s)?{
        [t('live.fieldProject')]:s.projectDir,
        [t('live.fieldPage')]:s.title||t('live.untitledPage'),
        [t('live.fieldHost')]:s.hostname,
        [t('live.fieldSession')]:[s.tabCount && t('live.tabsCount',{n:s.tabCount}),t(s.shots?'studio.statusShotsOn':'studio.statusShotsOff'),s.keepOpen && t('studio.keepOpen'),s.codeChanged && t('live.hasUpdate')].filter(Boolean).join(' · ')
      }:{[t('live.fieldStatus')]:status(s)[1],[t('live.fieldHistory')]:t('live.historyRetained')}
      $('.detail-info dl').innerHTML=Object.entries(fields).map(([label,value])=>
        `<div><dt>${esc(label)}</dt><dd title="${esc(value)}">${esc(value||'—')}</dd></div>`).join('')
    }
    tick()
    if(changed || (update && !request))preview(s)
  }

  list.onclick=e=>{
    const item=e.target.closest('.task')
    if(!item || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return
    const s=sessions.find(r=>key(r)===item.dataset.key)
    if(e.target.closest('button'))return confirmAction(s)
    if(small.matches && online(s)){
      if(!e.target.closest('a'))location.href=studio(s)
      return
    }
    e.preventDefault()
    render(false,key(s))
  }
  list.ondblclick=e=>{
    const link=e.target.closest('.task')?.querySelector('a[href]')
    if(link && !e.target.closest('button'))location.href=link.href
  }
  list.onkeydown=e=>{
    if(e.target.matches('[role=button]') && ['Enter',' '].includes(e.key)){e.preventDefault();e.target.click()}
  }
  document.addEventListener('click',e=>{if(!options.contains(e.target))options.open=false})
  options.onkeydown=e=>{if(e.key==='Escape'){options.open=false;options.querySelector('summary').focus()}}
  search.oninput=filter.onchange=()=>render()
  small.onchange=()=>render(true)
  async function poll(){
    if(document.hidden)return
    if(refresh.disabled){retry=true;return}
    refresh.disabled=true
    try {
      const response=await fetch('./api/live')
      if(!response.ok)throw Error()
      sessions=(await response.json()).filter(s=>s.state!=='closed')
      render(true)
    } catch {
      $('#position').textContent=t('live.pollFailed')
      if(!sessions.length)list.textContent=t('live.cannotReadSessions')
    } finally {
      refresh.disabled=false
      if(retry){retry=false;poll()}
    }
  }
  function confirmAction(s) {
    const clean=s.state==='stale'
    const verb=t(clean?'live.cleanRecord':'live.closeSession')
    $('#live-question').textContent=verb+(getLang()==='en'?` "${s.name}"?`:`「${s.name}」？`)
    dialog.querySelector('p').textContent=(s.projectDir?s.projectDir+' · ':'')+(clean?t('live.confirmCleanBody'):
      (s.keepOpen?t('live.confirmKeepOpenPrefix'):'')+t('live.confirmCloseBody'))
    dialog.querySelector('[value=ok]').textContent=s.keepOpen?t('live.forceClose'):verb
    dialog.returnValue=''
    dialog.onclose=async()=>{
      if(dialog.returnValue!=='ok')return
      error.hidden=true
      try {
        const res=await fetch('./api/live',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:clean?'clean':'close',name:s.name,instance:s.instance,force:s.keepOpen})})
        if(!res.ok)throw Error()
      } catch {
        error.textContent=t('live.actionFailed',{verb,name:s.name})
        error.hidden=false
      }
      await poll()
    }
    dialog.showModal()
  }
  refresh.onclick=poll
  document.addEventListener('visibilitychange',poll)
  setInterval(()=>{if(!refresh.disabled)poll()},3000)
  setInterval(()=>{if(!document.hidden)tick()},1000)
  await poll()
}
