// Loaded inline by the daemon under Studio's existing content security policy.
const viewport=$('viewport'), stage=$('stage'), ime=$('ime'), overlay=$('overlay')
let hoverPoint, zoom=1, composing=false

function drawBoxes(){
  const mode=$('boxes').value
  overlay.replaceChildren()
  if(mode==='off'||review||!latest?.viewport)return
  const {width,height}=latest.viewport
  let controls=latest.controls.filter(c=>c.box&&!c.offscreen && c.box.x<width && c.box.y<height &&
    c.box.x+c.box.width>0 && c.box.y+c.box.height>0)
  if(mode==='hover'){
    if(!hoverPoint)return
    const {x,y}=hoverPoint
    controls=controls.filter(({box:b})=>x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height)
      .sort((a,b)=>a.box.width*a.box.height-b.box.width*b.box.height).slice(0,1)
  }
  const fragment=document.createDocumentFragment()
  for(const c of controls){
    const box=document.createElement('div'), tag=document.createElement('span')
    const b=c.box
    Object.assign(box.style,{left:b.x/width*100+'%',top:b.y/height*100+'%',width:b.width/width*100+'%',height:b.height/height*100+'%'})
    if(!c.ref)box.className='temporary'
    tag.textContent=c.ref||c.temporary
    box.append(tag)
    fragment.append(box)
  }
  overlay.append(fragment)
}
$('boxes').onchange=()=>{drawBoxes();if($('boxes').value!=='off')observe()}
image.onmousemove=e=>{
  hoverPoint=point(e)
  if($('boxes').value==='hover')drawBoxes()
}
image.onmouseleave=()=>{hoverPoint=null;if($('boxes').value==='hover')drawBoxes()}

function setZoom(value){
  zoom=Math.min(4,Math.max(0.25,value))
  stage.style.width=100*zoom+'%'
  $('zoom').textContent=zoom===1?t('studio.fitWindow'):Math.round(zoom*100)+'%'
  $('smaller').disabled=zoom===0.25
  $('larger').disabled=zoom===4
  hoverPoint=null
  drawBoxes()
}
$('smaller').onclick=()=>setZoom(zoom/1.25)
$('larger').onclick=()=>setZoom(zoom*1.25)
$('zoom').onclick=()=>setZoom(1)
$('actual').onclick=()=>setZoom(image.naturalWidth/viewport.clientWidth)
$('full').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.querySelector('section').requestFullscreen()
  }catch{message(t('studio.cannotFullscreen'),true)}
}
document.onfullscreenchange=()=>{$('full').textContent=t(document.fullscreenElement?'studio.exitFullscreen':'studio.fullscreen')}
document.addEventListener('keydown',e=>{
  if(paused||document.querySelector('dialog[open]')||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||
    e.target.closest('input,select,textarea,[contenteditable]'))return
  const key=e.key.toLowerCase()
  if(key==='h'){
    $('boxes').value=$('boxes').value==='hover'?'off':'hover'
    $('boxes').onchange()
  }else{
    const id={f:'full','0':'zoom','1':'actual','+':'larger','=':'larger','-':'smaller'}[key]
    if(!id)return
    $(id).click()
  }
  e.preventDefault()
})
setZoom(1)
image.onwheel=e=>{
  if(e.altKey){
    e.preventDefault()
    viewport.scrollBy(e.shiftKey?e.deltaY:e.deltaX,e.shiftKey?0:e.deltaY)
  }else if(paused&&!review&&ready){
    e.preventDefault()
    act('wheel',{...point(e),dx:e.deltaX,delta:e.deltaY})
  }
}

function positionIme({x,y}){
  if(!image.naturalWidth || !image.naturalHeight)return
  ime.style.left=Math.min(99,Math.max(0,x/image.naturalWidth*100))+'%'
  ime.style.top=Math.min(98,Math.max(0,y/image.naturalHeight*100))+'%'
}
function commitInput(){
  const value=ime.value
  ime.value=''
  if(value && paused && ready && !review && !ime.disabled)act('insert',{value})
}
ime.oncompositionstart=()=>{composing=true}
ime.oncompositionend=()=>{
  composing=false
  // A final input event can follow compositionend. Drain the buffer once.
  setTimeout(()=>{if(!composing)commitInput()},0)
}
ime.oninput=e=>{if(!composing&&!e.isComposing)commitInput()}
ime.onblur=()=>{composing=false;ime.value=''}
image.onfocus=()=>{if(paused&&!review)ime.focus({preventScroll:true})}
ime.onkeydown=e=>{
  if(!paused||review||!ready||composing||e.isComposing||e.keyCode===229)return
  if(['Enter','Backspace','Tab','Escape','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault()
    act('key',{key:e.key})
  }
}
