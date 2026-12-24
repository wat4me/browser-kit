import { t } from './center-i18n.mjs';

export function createPreview(box, screenUrl, isCut) {
  const screenPreloads = new Map();
  let screenKey = '', screenToken = 0;
  function preloadScreen(key) {
    if (!key || screenPreloads.has(key)) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = screenUrl(key);
    screenPreloads.set(key,img);
    while (screenPreloads.size > 12) screenPreloads.delete(screenPreloads.keys().next().value);
  }
  function showScreen(key) {
    if (!key) {
      screenToken++;
      screenKey = '';
      box.style.backgroundImage = '';
      box.classList.remove('blending');
      box.replaceChildren(t('center.noScreenshot'));
      return;
    }
    if (screenKey === key) return;
    let img = box.querySelector('img');
    if (!img) {
      img = new Image();
      img.alt = t('replay.stepShotAlt');
      img.decoding = 'async';
      box.replaceChildren(img);
    }
    // Keep the previous frame painted while the next image decodes. 定格 still
    // switches with no opacity transition, but never shows a blank frame.
    const previous = screenKey ? screenUrl(screenKey) : '';
    screenKey = key;
    const token = ++screenToken;
    box.style.backgroundImage = previous ? `url("${previous}")` : '';
    box.classList.toggle('blending',!!previous);
    img.style.transition = 'none';
    img.classList.remove('show');
    img.src = screenUrl(key);
    const reveal = ()=>{
      if (token !== screenToken) return;
      requestAnimationFrame(()=>{
        if (token !== screenToken) return;
        if (isCut()) {
          img.classList.add('show');
          box.style.backgroundImage = '';
          box.classList.remove('blending');
        } else {
          img.style.transition = '';
          void img.offsetWidth;
          img.classList.add('show');
          setTimeout(()=>{
            if (token !== screenToken) return;
            box.style.backgroundImage = '';
            box.classList.remove('blending');
          },260);
        }
      });
    };
    if (img.decode) img.decode().then(reveal,reveal);
    else if (img.complete) reveal();
    else img.onload = reveal;
  }
  function prefetchScreen(row,which,list) {
    const at = list.findIndex(f=>f.row===row && f.side===which);
    if (at < 0) return;
    for (const offset of [-1,1,2,3,4]) {
      const item = list[at+offset];
      if (item) preloadScreen(item.row[item.side]);
    }
  }
  return { showScreen, prefetchScreen };
}
