// Only presentation preferences are shared between loopback ports.
const preferenceKey='bk_studio_layout'
let prefs={}
try {
  const raw=document.cookie.split('; ').find(p=>p.startsWith(preferenceKey+'='))
  if(raw)prefs=JSON.parse(decodeURIComponent(raw.slice(preferenceKey.length+1)))||{}
} catch {}
const main=document.querySelector('main')
function saveLayout(){
  const settings={dark:document.body.classList.contains('dark'),width:$('panelWidth').value,
    wide:main.classList.contains('wide'),boxes:$('boxes').value,zoom,collapsed:prefs.collapsed===true}
  try {document.cookie=preferenceKey+'='+encodeURIComponent(JSON.stringify(settings))+'; Max-Age=31536000; Path=/; SameSite=Strict'} catch {}
}
function theme(dark){
  document.documentElement.classList.toggle('dark',dark)
  document.body.classList.toggle('dark',dark)
  $('theme').textContent=t(dark?'theme.light':'theme.dark')
}
theme(prefs.dark===true)
$('theme').onclick=()=>{theme(!document.body.classList.contains('dark'));saveLayout()}
$('langToggle').onclick=()=>{
  setLang(getLang()==='zh'?'en':'zh')
  applyStudioI18n()
  setZoom(zoom)
  last=''
  lastSessionSig=''
  if(lastState)render(lastState)
  renderSummary()
  if(inspecting)list()
  if(!$('sessionsPanel').hidden)loadSessions()
}
if(prefs.wide===true)$('expand').click()
if(['hover','all','off'].includes(prefs.boxes))$('boxes').value=prefs.boxes
if(Number.isFinite(prefs.zoom))setZoom(prefs.zoom)
if(prefs.width)$('panelWidth').value=prefs.width
function resizePanel(){
  main.style.setProperty('--panel',$('panelWidth').value+'px')
  document.documentElement.style.setProperty('--panel',$('panelWidth').value+'px')
}
resizePanel()
$('sessionsPanel').hidden=prefs.collapsed===true
document.documentElement.classList.toggle('sessions-collapsed',prefs.collapsed===true)
$('panelWidth').oninput=()=>{resizePanel();saveLayout()}
$('boxes').addEventListener('change',saveLayout)
for(const id of ['expand','smaller','larger','zoom','actual'])$(id).addEventListener('click',saveLayout)

let workspaceInstance='', lastListing=0, readingSessions=false, lastSessionSig=''
function workspaceState(data){
  if(!savingSettings){
    $('autoShots').checked=data.shots
    $('keepOpen').checked=data.keepOpen
    $('autoShots').disabled=$('keepOpen').disabled=data.locked
  }
  $('showCommands').disabled=$('reconnect').disabled=!!review
  if(!workspaceInstance){
    workspaceInstance=data.session
    $('sessionsToggle').hidden=false
    $('sessionsPanel').hidden=prefs.collapsed===true
    document.documentElement.classList.toggle('sessions-collapsed',prefs.collapsed===true)
  }
  if(!$('sessionsPanel').hidden && !document.hidden && Date.now()-lastListing>6000)loadSessions()
}
$('sessionsToggle').onclick=()=>{
  prefs.collapsed=$('sessionsPanel').hidden=!$('sessionsPanel').hidden
  document.documentElement.classList.toggle('sessions-collapsed',prefs.collapsed)
  if(!prefs.collapsed)loadSessions()
  saveLayout()
}
$('reloadSessions').onclick=()=>{lastSessionSig='';loadSessions()}
async function loadSessions(){
  if(readingSessions)return
  readingSessions=true
  lastListing=Date.now()
  try {
    const {sessions}=await api('sessions')
    const sig=JSON.stringify([getLang(),workspaceInstance,sessions.map(s=>[s.name,s.state,s.locked,s.projectName,s.runId,s.keepOpen,s.codeChanged,s.instance])])
    if(sig===lastSessionSig)return
    lastSessionSig=sig
    const buttons=sessions.map(s=>{
      const row=document.createElement('div')
      row.className='session-row'
      const item=document.createElement('button'),sub=document.createElement('small')
      item.textContent=s.name
      item.title=s.projectDir || s.name
      item.disabled=s.instance===workspaceInstance || !['running','paused'].includes(s.state)
      item.classList.toggle('chosen',s.instance===workspaceInstance)
      const stateText={running:t('studio.sessionRunning'),paused:t(s.locked?'studio.sessionLocked':'studio.sessionPaused'),
        legacy:t('studio.sessionLegacy'),unavailable:t('studio.sessionUnavailable'),stale:t('studio.sessionStale')}[s.state]||s.state
      sub.textContent=[stateText,s.projectName,s.runId,s.keepOpen?t('studio.keepOpen'):'',s.codeChanged?t('live.hasUpdate'):''].filter(Boolean).join(' · ')
      item.append(sub)
      item.onclick=async()=>{
        if(busy||queue.length||quickRunning){message(t('studio.waitCurrentOp'));return}
        $('desk').classList.add('switching')
        try{
          const {studio}=await api('switch',{name:s.name,instance:s.instance})
          if(paused){await api('release');paused=false}
          location.assign(studio)
        }catch(e){$('desk').classList.remove('switching');message(e.message,true)}
      }
      row.append(item)
      if(['running','paused','stale'].includes(s.state)){
        const clean=s.state==='stale',end=document.createElement('button')
        const verb=t(clean?'studio.cleanBtn':'studio.closeBtn')
        end.className='session-end'
        end.textContent=verb
        end.setAttribute('aria-label',t('studio.sessionActionAria',{verb,name:s.name}))
        end.onclick=async()=>{
          if(busy || queue.length || quickRunning)return message(t('studio.waitCurrentOp'))
          const question=clean?t('studio.confirmCleanSession',{name:s.name}):
            t(s.keepOpen?'studio.confirmForceClose':'studio.confirmCloseSession',{name:s.name})
          if(!confirm(s.projectDir ? question+"\n"+s.projectDir : question))return
          end.disabled=true
          try{
            await api(clean?'clean-session':'end-session',{name:s.name,instance:s.instance,force:s.keepOpen})
            if(s.instance===workspaceInstance){
              stopped=true
              paused=ready=false
              controller?.abort()
              $('mode').textContent=t('studio.modeClosed')
              $('feed').textContent=''
              $('preview').classList.remove('manual')
              $('tools').hidden=$('quickBar').hidden=true
              moreTools.open=false
              for(const control of document.querySelectorAll('#desk button,#desk input,#desk select,#ime'))control.disabled=true
              $('sessionList').replaceChildren()
              message(t('studio.sessionClosedMsg'))
            }else{
              message(t(clean?'studio.sessionCleaned':'studio.sessionClosed',{name:s.name}))
              await loadSessions()
            }
          }catch(e){message(e.message,true);end.disabled=false}
        }
        row.append(end)
      }
      return row
    })
    $('sessionList').replaceChildren(...buttons)
  }catch(e){message(e.message,true)}
  finally{readingSessions=false}
}

function updateFollow(){
  $('follow').hidden=inspecting || $('events').scrollTop<=3
}
$('events').onscroll=updateFollow
$('follow').onclick=()=>{$('events').scrollTop=0;updateFollow()}
const moreTools=$('moreTools')
document.addEventListener('click',e=>{if(!moreTools.contains(e.target))moreTools.open=false})
moreTools.onkeydown=e=>{if(e.key==='Escape'){moreTools.open=false;moreTools.querySelector('summary').focus()}}
let savingSettings=false,quickRunning=false
for(const [id,setting] of [['autoShots','shots'],['keepOpen','keepOpen']]){
  $(id).onchange=async()=>{
    savingSettings=true
    $('autoShots').disabled=$('keepOpen').disabled=true
    try{
      const data=await api('settings',{[setting]:$(id).checked})
      $('autoShots').checked=data.shots
      $('keepOpen').checked=data.keepOpen
      message(t('studio.settingsUpdated'))
      lastListing=0
    }catch(e){$(id).checked=!$(id).checked;message(e.message,true)}
    finally{savingSettings=false;$('autoShots').disabled=$('keepOpen').disabled=false}
  }
}
$('reconnect').onclick=()=>{
  moreTools.open=false
  if(review)return
  ready=false
  controller?.abort()
  $('feed').textContent=t('studio.feedReconnecting')
}
$('showTrace').onclick=async()=>{
  moreTools.open=false
  $('traceBody').textContent=t('studio.loading')
  $('copyTrace').textContent=t('studio.copyJson')
  $('copyTrace').disabled=true
  $('traceDialog').showModal()
  try{
    const data=await api('trace-view')
    $('traceBody').textContent=JSON.stringify(data.trace,null,2)
    $('traceBody').scrollTop=0
    $('copyTrace').disabled=false
  }catch(e){$('traceBody').textContent=e.message}
}
$('closeTrace').onclick=()=>$('traceDialog').close()
$('copyTrace').onclick=async()=>{
  try{await navigator.clipboard.writeText($('traceBody').textContent);$('copyTrace').textContent=t('studio.copied')}
  catch{$('copyTrace').textContent=t('studio.copyManual')}
}
const previousCommands=[]
let historyIndex=0
$('showCommands').onclick=()=>{
  moreTools.open=false
  $('quickBar').hidden=false
  $('quickInput').focus()
}
$('hideQuick').onclick=()=>{$('quickBar').hidden=true}
$('quickInput').onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Escape')$('hideQuick').click()
  if(!['ArrowUp','ArrowDown'].includes(e.key))return
  e.preventDefault()
  historyIndex=Math.max(0,Math.min(previousCommands.length,historyIndex+(e.key==='ArrowUp'?-1:1)))
  $('quickInput').value=previousCommands[historyIndex]||''
}
$('quickBar').onsubmit=async e=>{
  e.preventDefault()
  const line=$('quickInput').value.trim(),result=$('quickResult')
  if(!line || quickRunning)return
  if(review || queue.length || busy)return message(t('studio.returnLiveFirst'))
  quickRunning=$('runQuick').disabled=true
  result.hidden=false
  result.textContent=t('studio.running')
  if(previousCommands.at(-1)!==line)previousCommands.push(line)
  if(previousCommands.length>50)previousCommands.shift()
  historyIndex=previousCommands.length
  $('quickInput').value=''
  try{
    const data=await api('quick',{line})
    result.textContent=data.lines && !data.textChanges && !data.warnings && !data.warning ?
      data.lines.join('\n') || t('studio.noControlDiff') : JSON.stringify(data,null,2)
    scanTime=0
  }catch(error){
    result.textContent=error.message==='TAKEOVER_REQUIRED'?t('studio.takeoverFirst'):error.message
  }finally{
    quickRunning=$('runQuick').disabled=false
    result.scrollTop=0
  }
}

let activeControl='', acting=false
function updateTools(){
  const item=inspecting && paused && !review && latest?.interactive &&
    latest.controls.find(c=>c.temporary===selected)
  const id=item?.temporary||''
  if(activeControl!==id)$('fieldValue').value=''
  activeControl=id
  $('controlTools').hidden=!id
  if(!item)return
  $('chosenControl').textContent=id+' · '+(item.label||item.role)
  for(const button of $('controlTools').querySelectorAll('button')){
    button.disabled=acting || !!item.disabled || (button.dataset.action==='fill' && !!item.readonly)
  }
}
for(const button of $('controlTools').querySelectorAll('button')){
  button.onclick=async()=>{
    if(!activeControl||acting||!paused||review)return
    const action=button.dataset.action,id=activeControl
    const value=action==='fill'?$('fieldValue').value:undefined
    acting=true
    updateTools()
    if(await act('control',{action,id,value})){
      message(t('studio.executedControl',{id,action:button.textContent}))
      $('fieldValue').value=''
    }
    acting=false
    updateTools()
    observe()
  }
}
