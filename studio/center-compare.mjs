import { t } from './center-i18n.mjs'

export function compareShots(before,after,step) {
  const dialog=document.createElement('dialog')
  dialog.className='shot-comparison'
  dialog.setAttribute('aria-label',t('compare.aria'))
  dialog.innerHTML=`<style>
    dialog.shot-comparison{width:96vw;max-width:none;max-height:94vh;padding:18px;border:1px solid #64748b;border-radius:12px;background:#142235;color:#eff6ff}
    .shot-comparison::backdrop{background:#061526c9}
    .shot-comparison form{display:flex;align-items:center;gap:14px;margin-bottom:14px}
    .shot-comparison form button{margin-left:auto;background:#304459;color:white;border:0;border-radius:6px;padding:8px 16px}
    .shot-comparison .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .shot-comparison figure{margin:0;min-width:0}
    .shot-comparison figcaption{font-size:14px;margin-bottom:6px;color:#8ae4cd}
    .shot-comparison .pane{overflow:auto;max-height:72vh;background:#091727}
    .shot-comparison .pane img{display:block;width:100%;max-width:none;height:auto}
    @media(max-width:720px){.shot-comparison .pair{grid-template-columns:1fr}.shot-comparison .pane{max-height:33vh}}
  </style><form method="dialog"><b></b><label>${t('compare.syncZoom')} <input type="range" min="1" max="4" value="1" step=".25"></label><button>${t('compare.close')}</button></form>
  <div class="pair"><figure><figcaption>${t('compare.before')}</figcaption><div class="pane"><img alt="${t('compare.beforeAlt')}"></div></figure>
  <figure><figcaption>${t('compare.after')}</figcaption><div class="pane"><img alt="${t('compare.afterAlt')}"></div></figure></div>`
  dialog.querySelector('b').textContent=t('compare.stepTitle',{step})
  const panes=[...dialog.querySelectorAll('.pane')]
  const images=[...dialog.querySelectorAll('img')]
  images[0].src=before
  images[1].src=after
  dialog.querySelector('input').oninput=e=>{
    for(const img of images)img.style.width=Number(e.target.value)*100+'%'
  }
  for(const [i,pane] of panes.entries())pane.onscroll=()=>{
    const peer=panes[1-i]
    if(peer.scrollTop!==pane.scrollTop)peer.scrollTop=pane.scrollTop
    if(peer.scrollLeft!==pane.scrollLeft)peer.scrollLeft=pane.scrollLeft
  }
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
}
