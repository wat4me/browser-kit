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
  document.body.classList.toggle('dark',dark)
  $('theme').textContent=dark?'亮色':'暗色'
}
theme(prefs.dark===true)
$('theme').onclick=()=>{theme(!document.body.classList.contains('dark'));saveLayout()}
if(prefs.wide===true)$('expand').click()
if(['hover','all','off'].includes(prefs.boxes))$('boxes').value=prefs.boxes
if(Number.isFinite(prefs.zoom))setZoom(prefs.zoom)
if(prefs.width)$('panelWidth').value=prefs.width
function resizePanel(){main.style.setProperty('--panel',$('panelWidth').value+'px')}
resizePanel()
$('panelWidth').oninput=()=>{resizePanel();saveLayout()}
$('boxes').addEventListener('change',saveLayout)
for(const id of ['expand','smaller','larger','zoom','actual'])$(id).addEventListener('click',saveLayout)

let workspaceName='', lastListing=0, readingSessions=false
function workspaceState(data){
  if(!savingSettings){
    $('autoShots').checked=data.shots
    $('keepOpen').checked=data.keepOpen
    $('autoShots').disabled=$('keepOpen').disabled=data.locked
  }
  $('showCommands').disabled=$('reconnect').disabled=!!review
  if(!workspaceName){
    workspaceName=data.name
    $('sessionsToggle').hidden=false
    $('sessionsPanel').hidden=prefs.collapsed===true
  }
  if(!$('sessionsPanel').hidden && !document.hidden && Date.now()-lastListing>6000)loadSessions()
}
$('sessionsToggle').onclick=()=>{
  prefs.collapsed=$('sessionsPanel').hidden=!$('sessionsPanel').hidden
  if(!prefs.collapsed)loadSessions()
  saveLayout()
}
$('reloadSessions').onclick=loadSessions
async function loadSessions(){
  if(readingSessions)return
  readingSessions=true
  lastListing=Date.now()
  try {
    const {sessions}=await api('sessions')
    const buttons=sessions.map(s=>{
      const row=document.createElement('div')
      row.className='session-row'
      const item=document.createElement('button'),sub=document.createElement('small')
      item.textContent=s.name
      item.title=s.projectDir || s.name
      item.disabled=s.name===workspaceName || !['running','paused'].includes(s.state)
      item.classList.toggle('chosen',s.name===workspaceName)
      sub.textContent=[{running:'运行中',paused:s.locked?'人工接管':'已暂停',legacy:'旧版',unavailable:'未连接',stale:'已失效'}[s.state]||s.state,
        s.projectName,s.runId,s.keepOpen?'保持打开':'',s.codeChanged?'版本已变化':''].filter(Boolean).join(' · ')
      item.append(sub)
      item.onclick=async()=>{
        if(busy||queue.length||quickRunning){message('请等待当前操作完成。');return}
        try{
          const {studio}=await api('switch',{name:s.name,instance:s.instance})
          if(paused){await api('release');paused=false}
          location.assign(studio)
        }catch(e){message(e.message,true)}
      }
      row.append(item)
      if(['running','paused','stale'].includes(s.state)){
        const clean=s.state==='stale',end=document.createElement('button')
        end.className='session-end'
        end.textContent=clean?'清理':'关闭'
        end.setAttribute('aria-label',end.textContent+'会话 '+s.name)
        end.onclick=async()=>{
          if(busy || queue.length || quickRunning)return message('请等待当前操作完成。')
          const question=clean?'清理「'+s.name+'」的失效记录？已保存的历史和截图会保留。':
            (s.keepOpen?'已设置保持打开。确定强制关闭':'确定关闭')+'「'+s.name+'」的所有标签页？未保存的内容会丢失。'
          if(!confirm(question))return
          end.disabled=true
          try{
            await api(clean?'clean-session':'end-session',{name:s.name,instance:s.instance,force:s.keepOpen})
            if(s.name===workspaceName){
              stopped=true
              paused=ready=false
              controller?.abort()
              $('mode').textContent='会话已关闭'
              $('feed').textContent=''
              $('preview').classList.remove('manual')
              $('tools').hidden=$('quickBar').hidden=true
              moreTools.open=false
              for(const control of document.querySelectorAll('#desk button,#desk input,#desk select,#ime'))control.disabled=true
              $('sessionList').replaceChildren()
              message('当前会话已关闭，可从执行中心进入其他会话。')
            }else{
              message(s.name+(clean?' 记录已清理':' 已关闭'))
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
      message('已更新当前会话设置。')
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
  $('feed').textContent='正在重连'
}
$('showTrace').onclick=async()=>{
  moreTools.open=false
  $('traceBody').textContent='正在读取…'
  $('copyTrace').textContent='复制 JSON'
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
  try{await navigator.clipboard.writeText($('traceBody').textContent);$('copyTrace').textContent='已复制'}
  catch{$('copyTrace').textContent='请手动复制'}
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
  if(review || queue.length || busy)return message('请先返回实时画面并等待操作完成。')
  quickRunning=$('runQuick').disabled=true
  result.hidden=false
  result.textContent='正在执行…'
  if(previousCommands.at(-1)!==line)previousCommands.push(line)
  if(previousCommands.length>50)previousCommands.shift()
  historyIndex=previousCommands.length
  $('quickInput').value=''
  try{
    const data=await api('quick',{line})
    result.textContent=data.lines && !data.textChanges && !data.warnings && !data.warning ?
      data.lines.join('\n') || '无控件变化' : JSON.stringify(data,null,2)
    scanTime=0
  }catch(error){
    result.textContent=error.message==='TAKEOVER_REQUIRED'?'请先接管页面，再执行操作。':error.message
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
      message('已执行 '+id+' · '+button.textContent)
      $('fieldValue').value=''
    }
    acting=false
    updateTools()
    observe()
  }
}
