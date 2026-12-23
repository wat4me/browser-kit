// Render in a separate blank context, never in the page under test.
export async function bakeHighlightOnJpeg(page, buf, box) {
  if (!buf || !box) return buf;
  const hasRect = box.rect && Number(box.rect.width) > 0 && Number(box.rect.height) > 0;
  const hasCoords = box.coords && Number.isFinite(Number(box.coords.gx)) && Number.isFinite(Number(box.coords.gy));
  if (!hasRect && !hasCoords) return buf;


  if (!page || page.isClosed()) return buf;

  try {
    const outBase64 = await page.evaluate(async ({ base64, box: b }) => {
      if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return '';
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'image/jpeg' });

      let bitmap = null;
      let canvas = null;
      try {
        bitmap = await createImageBitmap(blob);
        canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        ctx.drawImage(bitmap, 0, 0);

        const vw = Number(b.viewportWidth) > 0 ? Number(b.viewportWidth) : bitmap.width;
        const vh = Number(b.viewportHeight) > 0 ? Number(b.viewportHeight) : bitmap.height;
        const scaleX = bitmap.width / vw;
        const scaleY = bitmap.height / vh;

        let drew = false;
        if (b.rect && Number(b.rect.width) > 0 && Number(b.rect.height) > 0) {
          const rx = Number(b.rect.x);
          const ry = Number(b.rect.y);
          const rw = Number(b.rect.width);
          const rh = Number(b.rect.height);
          if ([rx, ry, rw, rh].every(Number.isFinite)) {
            const left = Math.max(0, rx);
            const top = Math.max(0, ry);
            const right = Math.min(vw, rx + rw);
            const bottom = Math.min(vh, ry + rh);
            if (right > left && bottom > top) {
              const padding = 6;
              const pLeft = Math.max(0, left - padding);
              const pTop = Math.max(0, top - padding);
              const pRight = Math.min(vw, right + padding);
              const pBottom = Math.min(vh, bottom + padding);
              const hx = pLeft * scaleX;
              const hy = pTop * scaleY;
              const hw = (pRight - pLeft) * scaleX;
              const hh = (pBottom - pTop) * scaleY;
              const lineWidth = Math.max(3, Math.min(7, 4 * Math.max(scaleX, scaleY)));
              const inset = lineWidth / 2;
              const drawW = Math.max(1, hw - lineWidth);
              const drawH = Math.max(1, hh - lineWidth);

              ctx.fillStyle = 'rgba(239, 68, 68, 0.10)';
              ctx.fillRect(hx, hy, hw, hh);
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
              ctx.lineWidth = lineWidth + 3;
              ctx.strokeRect(hx + inset, hy + inset, drawW, drawH);
              ctx.strokeStyle = '#ef4444';
              ctx.lineWidth = lineWidth;
              ctx.strokeRect(hx + inset, hy + inset, drawW, drawH);
              drew = true;
            }
          }
        }

        if ((b.click || !drew) && b.coords && b.coords.gx >= 0 && b.coords.gx < vw && b.coords.gy >= 0 && b.coords.gy < vh) {
          const cx = Number(b.coords.gx) * scaleX;
          const cy = Number(b.coords.gy) * scaleY;
          const scale = Math.max(scaleX, scaleY);
          const color = b.click ? '#f59e0b' : '#ef4444';
          const r = Math.max(10, 14 * scale);
          const lw = Math.max(2.5, Math.min(6, (b.click ? 2.5 : 4) * scale));
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = b.click ? 'rgba(245, 158, 11, 0.10)' : 'rgba(239, 68, 68, 0.14)';
          ctx.fill();
          ctx.lineWidth = lw + 3;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          ctx.stroke();
          ctx.lineWidth = lw;
          ctx.strokeStyle = color;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, b.click ? Math.max(3, 4 * scale) : 3.5, 0, Math.PI * 2);
          if (b.click) {
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#fff';
            ctx.stroke();
          }
          ctx.fillStyle = color;
          ctx.fill();
          drew = true;
        }

        if (!drew) return '';
        const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('FileReader error'));
          reader.readAsDataURL(outBlob);
        });
        const comma = dataUrl.indexOf(',');
        return comma >= 0 ? dataUrl.slice(comma + 1) : '';
      } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
        if (canvas) { canvas.width = 1; canvas.height = 1; }
      }
    }, { base64: buf.toString('base64'), box });
    return outBase64 ? Buffer.from(outBase64, 'base64') : buf;
  } catch {
    return buf;
  }
}
