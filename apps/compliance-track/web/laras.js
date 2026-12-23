// laras.js - kiraan bingkai gambar Senarai Kerja (gerak, zum, potong, palang IC). Tiada DOM, tiada import: diuji dalam Node.
// Ikut sistem lama (Compliance-Track senarai/index.html): semua kedudukan dalam unit relatif (lebar bingkai = 1),
// jadi pratonton di skrin (apa-apa saiz) = cetakan.

export const FR_W_MM = 181;        // lebar bingkai dalam dokumen
export const FR_H_DEFAULT = 64;    // tinggi lalai: 3 lampiran muat satu halaman A4
export const FR_H_MIN = 40;
export const FR_H_MAX = 130;
export const Z_MIN = 0.2;
export const Z_MAX = 8;
export const WM_MAX = 6;           // had palang pada satu IC
const PAN = 3;
const CROP_MIN = 0.05;
const SIMPAN_MAX = 500;            // had bingkai yang laras-nya diingat dalam pelayar

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Palang { x, y: kedudukan 0-1, s: saiz fon (% lebar bingkai), r: darjah, o: kelegapan }. */
export function cleanBar(b) {
  const w = b || {};
  return {
    x: clamp(num(w.x, 0.5), 0, 1), y: clamp(num(w.y, 0.5), 0, 1), s: clamp(num(w.s, 3), 1, 8),
    r: clamp(num(w.r, -12), -90, 90), o: clamp(num(w.o, 0.85), 0.2, 1),
  };
}

/**
 * Parameter satu bingkai dari simpanan (nilai rosak dibetulkan).
 * nat = [lebar, tinggi] gambar. Jika tak sama dengan gambar semasa laras disimpan (fail dah diganti), laras lama dibuang:
 * potongan untuk gambar lama boleh menyembunyikan bahagian penting gambar baharu.
 */
export function getParams(saved, nat, { ic = false, gaya = null } = {}) {
  const a = saved && Array.isArray(saved.n) && saved.n[0] === nat[0] && saved.n[1] === nat[1] ? saved : {};
  const c = a.c || {};
  const w = clamp(num(c.w, 1), CROP_MIN, 1);
  const h = clamp(num(c.h, 1), CROP_MIN, 1);
  const p = {
    n: [nat[0], nat[1]],
    c: { x: clamp(num(c.x, 0), 0, 1 - w), y: clamp(num(c.y, 0), 0, 1 - h), w, h },
    z: clamp(num(a.z, 1), Z_MIN, Z_MAX),
    px: clamp(num(a.px, 0), -PAN, PAN),
    py: clamp(num(a.py, 0), -PAN, PAN),
    h: clamp(num(a.h, FR_H_DEFAULT), FR_H_MIN, FR_H_MAX),
  };
  if (ic) {
    const wm = a.wm || {};
    p.wm = {
      on: typeof wm.on === 'boolean' ? wm.on : !(gaya && gaya.on === false),
      bars: Array.isArray(wm.bars) ? wm.bars.slice(0, WM_MAX).map(cleanBar) : null,   // null = belum ditetapkan
    };
  }
  return p;
}

/** Kedudukan tetingkap potongan dalam bingkai (unit = lebar bingkai): muat penuh (contain), kemudian zum dan anjak. */
export function layoutFrame(p, nat = p.n) {
  const frameH = p.h / FR_W_MM;
  const ratio = (p.c.w * nat[0]) / (p.c.h * nat[1]);
  let w = 1;
  let h = 1 / ratio;
  if (h > frameH) { h = frameH; w = ratio * frameH; }
  w *= p.z;
  h *= p.z;
  return { frameH, x: 0.5 + p.px - w / 2, y: frameH / 2 + p.py - h / 2, w, h };
}

/** Palang lalai: satu di tengah setiap sisi IC (fracs = pusat setiap sisi, pecahan lebar gambar). */
export function defaultBars(p, fracs, gaya) {
  const L = layoutFrame(p);
  const fr = fracs && fracs.length ? fracs : [0.5];
  const g = gaya || {};
  return fr.map((f) => cleanBar({ x: L.x + L.w * f, y: 0.5, s: num(g.s, fr.length > 1 ? 2.2 : 3), r: num(g.r, -12), o: num(g.o, 0.85) }));
}

/** Salinan palang, digeser sedikit supaya nampak dan kekal dalam bingkai. */
export function duplicateBar(b) {
  const base = cleanBar(b || {});
  if (!b) return base;
  return cleanBar({ ...base, x: base.x + 0.08 > 0.95 ? base.x - 0.08 : base.x + 0.08, y: base.y + 0.14 > 0.92 ? base.y - 0.14 : base.y + 0.14 });
}

export function pan(p, dx, dy) {
  p.px = clamp(p.px + dx, -PAN, PAN);
  p.py = clamp(p.py + dy, -PAN, PAN);
}
export function zoomTo(p, z) { p.z = clamp(z, Z_MIN, Z_MAX); }

/** Kotak potong baharu selepas pemegang (nw, n, ne, e, se, s, sw, w, move) digerakkan dx, dy (pecahan gambar). */
export function cropResize(handle, dx, dy, r0) {
  if (handle === 'move') return { ...r0, x: clamp(r0.x + dx, 0, 1 - r0.w), y: clamp(r0.y + dy, 0, 1 - r0.h) };
  let x1 = r0.x;
  let y1 = r0.y;
  let x2 = r0.x + r0.w;
  let y2 = r0.y + r0.h;
  if (handle.includes('w')) x1 = clamp(x1 + dx, 0, x2 - CROP_MIN);
  if (handle.includes('e')) x2 = clamp(x2 + dx, x1 + CROP_MIN, 1);
  if (handle.includes('n')) y1 = clamp(y1 + dy, 0, y2 - CROP_MIN);
  if (handle.includes('s')) y2 = clamp(y2 + dy, y1 + CROP_MIN, 1);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Guna potongan: kedudukan segar di tengah. */
export function applyCrop(p, r) {
  const f = (v) => Math.round(v * 1e4) / 1e4;
  p.c = { x: f(r.x), y: f(r.y), w: f(r.w), h: f(r.h) };
  p.z = 1;
  p.px = 0;
  p.py = 0;
}

/** Simpan laras satu bingkai dalam peta; yang paling lama dibuang bila melebihi had. */
export function remember(map, key, p) {
  delete map[key];
  map[key] = p;
  const keys = Object.keys(map);
  keys.slice(0, Math.max(0, keys.length - SIMPAN_MAX)).forEach((k) => { delete map[k]; });
  return map;
}

/**
 * Kawasan bukan putih dalam piksel RGBA (pecahan 0-1, dengan sedikit jarak tepi). null = halaman kosong atau dah hampir penuh.
 */
export function inkBox(px, w, h) {
  let x1 = w;
  let y1 = h;
  let x2 = -1;
  let y2 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (px[i] > 244 && px[i + 1] > 244 && px[i + 2] > 244) continue;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      if (y > y2) y2 = y;
    }
  }
  if (x2 < 0) return null;
  const m = Math.max(2, Math.round(Math.max(w, h) * 0.01));
  x1 = Math.max(0, x1 - m); y1 = Math.max(0, y1 - m);
  x2 = Math.min(w, x2 + 1 + m); y2 = Math.min(h, y2 + 1 + m);
  if ((x2 - x1) * (y2 - y1) > w * h * 0.92) return null;
  return { x: x1 / w, y: y1 / h, w: (x2 - x1) / w, h: (y2 - y1) / h };
}
