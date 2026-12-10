// shared/lib/signature.js - pad tandatangan (lukis dengan jari / tetikus). Dikongsi GWR (staf & klien).
// Sistem lama (GWR v4.2 index.html & Approval.html): canvas lukis terus. Output PNG base64.
import { el } from './escape.js';

export function signaturePad({ height = 170, label = 'Ruang tandatangan', onChange } = {}) {
  const c = el('canvas', { class: 'sig-pad', 'aria-label': label, style: `width:100%;height:${height}px;touch-action:none;display:block;background:#fff;border:1px solid var(--border);border-radius:8px` });
  let drawing = false, drawn = false, last = null;
  const g = () => c.getContext('2d');
  const fit = () => {
    const r = c.getBoundingClientRect();
    if (!r.width) return;
    const keep = drawn ? c.toDataURL() : null;
    c.width = Math.round(r.width * devicePixelRatio);
    c.height = Math.round(height * devicePixelRatio);
    const x = g();
    x.scale(devicePixelRatio, devicePixelRatio);
    x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#0B2545';
    if (keep) { const img = new Image(); img.onload = () => g().drawImage(img, 0, 0, r.width, height); img.src = keep; }
  };
  const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  c.addEventListener('pointerdown', (e) => { if (c.width !== Math.round(c.getBoundingClientRect().width * devicePixelRatio)) fit(); drawing = true; last = pos(e); c.setPointerCapture?.(e.pointerId); e.preventDefault(); });
  c.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = pos(e);
    const x = g(); x.beginPath(); x.moveTo(last.x, last.y); x.lineTo(p.x, p.y); x.stroke();
    last = p; drawn = true;
  });
  ['pointerup', 'pointercancel'].forEach((t) => c.addEventListener(t, () => { if (drawing && drawn && onChange) onChange(); drawing = false; }));
  window.addEventListener('resize', fit);
  requestAnimationFrame(fit);
  return {
    canvas: c,
    has: () => drawn,
    clear: () => { g().clearRect(0, 0, c.width, c.height); drawn = false; if (onChange) onChange(); },
    dataUrl: () => (drawn ? c.toDataURL('image/png') : ''),
    data: () => c.toDataURL('image/png').split(',')[1],
  };
}

/**
 * Tandatangan dari gambar (sistem lama GWR v4.2 processSigImage): kecilkan ke lebar maks 700px, buang latar putih
 * ikut luminan (> 200 = lutsinar, 150-200 = separa lutsinar, selainnya dakwat hitam pekat). Pulang
 * { data: base64 PNG, url: dataURL }. removeBg = false: gambar disimpan seadanya (PNG).
 */
export async function signatureFromImage(file, { removeBg = true, maxW = 700 } = {}) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Pilih fail gambar (JPG / PNG).');
  if (file.size > 15 * 1024 * 1024) throw new Error('Gambar terlalu besar (maksimum 15 MB).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Gambar tidak dapat dibaca.')); i.src = url; });
    const scale = Math.min(1, maxW / (img.naturalWidth || 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    if (removeBg) {
      const d = x.getImageData(0, 0, w, h);
      const p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
        if (lum > 200) p[i + 3] = 0;
        else if (lum > 150) { p[i + 3] = Math.round(p[i + 3] * (200 - lum) / 50); p[i] = p[i + 1] = p[i + 2] = 0; }
        else { p[i] = p[i + 1] = p[i + 2] = 0; }
      }
      x.putImageData(d, 0, 0);
    }
    const dataUrl = c.toDataURL('image/png');
    return { data: dataUrl.split(',')[1], url: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
