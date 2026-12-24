import { filterProjects, main, $, esc, icon, productBar } from './center-common.mjs'

function status(s) {
  if(s.state==='stale')return ['stale','已失效']
  if(s.state==='legacy' || s.state==='unavailable')return ['offline',s.state==='legacy'?'旧版会话':'暂时无法连接']
  if(s.locked)return ['human','人工接管']
  if(s.state==='paused')return ['paused','已暂停']
  return s.activeCommand ? ['busy','AI 操作中'] : ['ready','就绪']
}

function elapsed(start) {
  if(!start)return '时长未知'
  const n=Math.max(0,Math.floor((Date.now()-start)/1000))
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':')
}

const online=s=>['running','paused'].includes(s.state)
const key=s=>s.name+':'+s.instance
const studio=s=>'./?'+new URLSearchParams({studio:1,session:s.name,instance:s.instance})
function badge(s){
  const [state,label]=status(s)
  const color={ready:'running',busy:'running',human:'human',paused:'waiting',stale:'interrupted'}
  return `<span class="badge ${color[state]||''}">${label}</span>`
}

export async function live() {
  document.title='实时会话 · Browser Kit'
  main.innerHTML=productBar()+`<article class="home live-home">
    <aside class="task-panel" aria-label="实时会话">
      <div class="panel-head">
        <div class="panel-title"><h1>实时会话</h1><span id="count"></span></div>
        <div class="panel-tools">
          <details class="record-options" id="recordOptions"><summary title="筛选会话">${icon('search')}<span>筛选会话</span></summary>
            <div class="row filters">
              <label class="control"><select id="status" aria-label="筛选状态"><option value="">全部状态</option>
                <option value="ready">就绪</option><option value="busy">AI 操作中</option><option value="human">人工接管</option>
                <option value="paused">已暂停</option><option value="offline">无法连接</option><option value="stale">已失效</option>
              </select>${icon('down')}</label>
              <label class="search">${icon('search')}<input type="search" id="q" aria-label="搜索会话" placeholder="搜索会话、标题或域名"></label>
            </div>
          </details>
          <button class="icon-button" id="refresh-live" title="刷新会话" aria-label="刷新会话">${icon('refresh')}</button>
        </div>
      </div>
      <div id="list"><div class="empty">正在读取会话…</div></div>
    </aside>
    <section id="peek" class="detail-panel" aria-label="会话详情" hidden>
      <header class="detail-head">
        <div class="detail-title"><h2></h2><div class="detail-sub"></div></div>
        <div class="detail-actions">
          <button class="btn" id="end-live"></button>
          <a class="btn primary" id="enter-live">${icon('play')}进入 Studio</a>
        </div>
      </header>
      <a id="shot" aria-label="在 Studio 中查看实时画面"></a>
      <div class="row scrub"><small id="position"></small></div>
      <div class="detail-info"><dl></dl></div>
    </section>
    <p role="alert" hidden></p>
  </article>
  <dialog class="confirm-delete" aria-labelledby="live-question"><form method="dialog"><h2 id="live-question"></h2><p></p>
    <div class="row"><i></i><button autofocus value="cancel">取消</button><button class="danger" value="ok"></button></div>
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
    const action=online(s)?'关闭会话':s.state==='stale'?'清理记录':''
    const title=online(s)?s.title || s.hostname || '无标题页面':'浏览器会话离线'
    return `<section class="task" data-key="${esc(key(s))}" data-state="${status(s)[0]}" title="${online(s)?'双击进入 Studio':esc(title)}">
      <div class="caption"><div class="row">
        <a class="task-title" ${online(s)?'href="'+esc(studio(s))+'"':'tabindex="0" role="button"'}>${esc(s.name)}</a>${badge(s)}
      </div>
      <div class="facts"><span class="task-project" title="${esc(title)}">${icon('monitor')}<span>${esc([s.projectName,title].filter(Boolean).join(' · '))}</span></span>
        ${online(s)?`<span>${icon('layers')}${s.steps} 步</span><time data-start="${s.startedAt||0}"></time>`:''}
      </div></div>
      ${action?`<div class="task-actions"><button class="remove" title="${action}" aria-label="${action} ${esc(s.name)}">${icon('trash')}</button></div>`:''}
    </section>`
  }

  async function preview(s){
    if(!s?.startedAt || small.matches || document.hidden)return
    const image=new Image()
    request=image
    image.alt=s.name+' 实时画面'
    image.src='./api/live/preview?'+new URLSearchParams({name:s.name,instance:s.instance})
    try {
      await image.decode()
      if(request!==image)return
      shot.replaceChildren(image)
      $('#position').textContent='画面更新于 '+new Date().toLocaleTimeString('zh-CN',{hour12:false})
    } catch {
      if(request!==image)return
      shot.textContent='预览暂不可用'
      $('#position').textContent='正在重试'
    } finally { if(request===image)request=null }
  }

  function render(update=false,choice=selected){
    const query=search.value.trim().toLowerCase()
    options.classList.toggle('has-filters',!!(filter.value || query))
    const rows=filterProjects(sessions).filter(s=>(!filter.value || filter.value===status(s)[0]) &&
      [s.name,s.projectDir,s.title,s.hostname].join(' ').toLowerCase().includes(query))
    $('#count').textContent=rows.length
    const active=rows.filter(online), inactive=rows.filter(s=>!online(s))
    const html=(active.length?'<h3>在线会话</h3>'+active.map(row).join(''):'')+
      (inactive.length?'<h3>未连接</h3>'+inactive.map(row).join(''):'')
    const contents=html || `<div class="empty">${sessions.length?'没有匹配的会话，请调整筛选条件。':
      '当前没有运行中的会话<p>在任意目录启动命名会话</p><code>browser-kit -s=demo open about:blank</code>'}</div>`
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
      $('.detail-sub').innerHTML=badge(s)+(online(s)?`<span>${s.steps} 步</span><time data-start="${s.startedAt||0}"></time>`:'')
      const end=$('#end-live'),enter=$('#enter-live')
      end.hidden=!online(s) && s.state!=='stale'
      end.textContent=online(s)?'关闭会话':'清理记录'
      end.onclick=()=>confirmAction(s)
      enter.hidden=!online(s)
      if(online(s)){
        enter.href=shot.href=studio(s)
        if(changed)shot.textContent='正在获取预览…'
      }else{
        shot.removeAttribute('href')
        shot.textContent=s.state==='stale'?'浏览器进程已退出':'无法连接到此会话'
      }
      if(online(s) && !s.startedAt)shot.textContent='重新启动此会话后可预览'
      $('.scrub').hidden=!s.startedAt
      const fields=online(s)?{
        项目:s.projectDir,页面:s.title||'无标题页面',域名:s.hostname,
        会话:[s.tabCount && s.tabCount+' 个标签页',s.shots?'自动截图已开启':'自动截图已关闭',s.keepOpen && '保持打开',s.codeChanged && '版本有更新'].filter(Boolean).join(' · ')
      }:{状态:status(s)[1],记录:'历史记录仍保留在执行中心'}
      $('.detail-info dl').innerHTML=Object.entries(fields).map(([label,value])=>
        `<div><dt>${label}</dt><dd title="${esc(value)}">${esc(value||'—')}</dd></div>`).join('')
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
      $('#position').textContent='连接中断，正在重试'
      if(!sessions.length)list.textContent='无法读取会话，请确认执行中心正在运行。'
    } finally {
      refresh.disabled=false
      if(retry){retry=false;poll()}
    }
  }
  function confirmAction(s) {
    const clean=s.state==='stale'
    const verb=clean?'清理记录':'关闭会话'
    $('#live-question').textContent=verb+'「'+s.name+'」？'
    dialog.querySelector('p').textContent=clean?'只移除失效的会话记录，保留任务和截图。':
      (s.keepOpen?'此会话已设置保持打开。':'')+'将关闭所有标签页，未保存的内容会丢失。'
    dialog.querySelector('[value=ok]').textContent=s.keepOpen?'强制关闭':verb
    dialog.returnValue=''
    dialog.onclose=async()=>{
      if(dialog.returnValue!=='ok')return
      error.hidden=true
      try {
        const res=await fetch('./api/live',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({action:clean?'clean':'close',name:s.name,instance:s.instance,force:s.keepOpen})})
        if(!res.ok)throw Error()
      } catch {
        error.textContent=verb+'失败，请刷新后确认 '+s.name+' 的状态。'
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
