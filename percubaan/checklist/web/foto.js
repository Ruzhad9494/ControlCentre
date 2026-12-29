// foto.js - gambar checklist (F-93): SENTIASA dikod semula sebagai JPEG melalui canvas (sisi maksimum 1600px),
// supaya EXIF termasuk lokasi GPS hilang. Gambar yang tak dapat dibuka oleh browser ditolak.
import { el } from '/shared/lib/escape.js';

const SISI = 1600;
const MAKS = 5 * 1024 * 1024;

async function bukaGambar(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* cuba <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

/** File -> { buf: ArrayBuffer JPEG, w, h }. Buang Error dengan mesej untuk staf. */
export async function sediaFoto(file) {
  if (!file) throw new Error('Tiada gambar dipilih');
  let g;
  try { g = await bukaGambar(file); } catch { throw new Error('Gambar ini tak dapat dibuka. Ambil semula guna kamera, atau pilih JPG / PNG.'); }
  const gw = g.naturalWidth || g.width, gh = g.naturalHeight || g.height;
  if (!gw || !gh) throw new Error('Gambar ini tak dapat dibuka. Cuba gambar lain.');
  const s = Math.min(1, SISI / Math.max(gw, gh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(gw * s));
  c.height = Math.max(1, Math.round(gh * s));
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(g, 0, 0, c.width, c.height);
  g.close?.();
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  if (!blob || blob.type !== 'image/jpeg') throw new Error('Gambar tak dapat diproses. Cuba ambil semula.');
  if (blob.size > MAKS) throw new Error('Gambar melebihi 5MB. Ambil semula dengan resolusi lebih rendah.');
  return { buf: await blob.arrayBuffer(), w: c.width, h: c.height };
}

export function bufKeB64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64KeBuf(b64) {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}

/** <img> dari ArrayBuffer; URL blob dilepaskan selepas dimuat. */
export function imgBuf(buf, alt) {
  const url = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  const img = el('img', { src: url, alt });
  img.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
  return img;
}

/** Butang Kamera + Galeri. onFile(file[]) dipanggil dengan fail dipilih. */
export function pilihFoto({ label, onFile, banyak = false }) {
  const buat = (teks, kamera) => {
    const i = el('input', { type: 'file', accept: 'image/*', class: 'sr-only', capture: kamera ? 'environment' : null, multiple: !kamera && banyak, 'aria-label': `${teks}: ${label}` });
    i.addEventListener('change', () => { const f = [...i.files]; i.value = ''; if (f.length) onFile(f); });
    return el('label', { class: 'btn btn-secondary ck-pilih' }, i, teks);
  };
  return el('div', { class: 'row' }, buat('Kamera', true), buat('Galeri', false));
}
