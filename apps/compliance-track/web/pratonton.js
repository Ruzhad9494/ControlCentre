// pratonton.js - pratonton skrin penuh Senarai Kerja dengan panel laras (sistem lama: Compliance-Track senarai/index.html).
// Setiap gambar boleh digerak (seret), dizum (roda / cubit / slider), dipotong (crop) dan ditukar tinggi kotak; IC ada palang
// "FOR OFFICIAL SITE WORK ONLY" yang boleh digerak, diputar, disalin. Laras diingat dalam pelayar ini sahaja (nombor sahaja,
// tiada gambar). Palang dibakar ke dalam gambar IC (kanvas), jadi ia tak boleh dibuang dari PDF.
import { el, clear, append } from '/shared/lib/escape.js';
import { icon, toast } from '/shared/ui/components.js';
import {
  FR_W_MM, FR_H_MIN, FR_H_MAX, Z_MIN, Z_MAX, WM_MAX,
  clamp, inkBox, getParams, layoutFrame, defaultBars, duplicateBar, pan, zoomTo, cropResize, applyCrop, remember,
} from '/compliance-track/laras.js';

const WM_TEXT = 'FOR OFFICIAL SITE WORK ONLY';
const IC_PX_PER_MM = 10;           // resolusi kanvas IC (254 dpi)
const IC_MAX_H = 1800;
const PDF_PX = 2400;               // sisi panjang halaman PDF yang dilukis: masih tajam selepas dipotong
const LS_ADJ = 'ct-sk-laras';
const LS_GAYA = 'ct-sk-palang';

function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storan penuh / tak tersedia */ } }

// ------------------------------------------------------------------ fail -> gambar
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('/shared/vendor/pdfjs/pdf.min.mjs')
      .then((m) => { m.GlobalWorkerOptions.workerSrc = '/shared/vendor/pdfjs/pdf.worker.min.mjs'; return m; })
      .catch((e) => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}

const canvasBlob = (c) => new Promise((resolve, reject) => { c.toBlob((b) => (b ? resolve(b) : reject(new Error('Gambar tidak dapat disediakan'))), 'image/jpeg', 0.92); });

/** Buang margin putih halaman PDF: IC / kad sijil yang kecil dalam halaman A4 jadi penuh bingkai, dan palang jatuh atas kad. */
function trimWhite(c) {
  const k = 400 / Math.max(c.width, c.height);
  const small = el('canvas');
  small.width = Math.max(1, Math.round(c.width * k));
  small.height = Math.max(1, Math.round(c.height * k));
  const g = small.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, 0, 0, small.width, small.height);
  const box = inkBox(g.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
  if (!box) return c;
  const out = el('canvas');
  out.width = Math.max(1, Math.round(box.w * c.width));
  out.height = Math.max(1, Math.round(box.h * c.height));
  out.getContext('2d').drawImage(c, Math.round(box.x * c.width), Math.round(box.y * c.height), out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Halaman pertama PDF (hingga maxPages) sebagai gambar JPEG. */
async function pdfToBlobs(bytes, maxPages) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, standardFontDataUrl: '/shared/vendor/pdfjs/standard_fonts/' }).promise;
  try {
    const out = [];
    for (let i = 1; i <= Math.min(maxPages, doc.numPages); i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PDF_PX / Math.max(base.width, base.height) });
      const c = el('canvas');
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, viewport }).promise;
      out.push(await canvasBlob(trimWhite(c)));
    }
    return out;
  } finally {
    doc.destroy().catch(() => {});
  }
}

function blobToImage(blob, urls) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format gambar ini tidak dapat dipaparkan. Muat naik semula sebagai JPG, PNG atau PDF.'));
    img.src = url;
  });
}

/** Fail dari getFile { mime, data(base64) } -> [<img>]. PDF dilukis (hingga maxPages). urls: blob URL untuk dibebaskan. */
export async function fileToImages(f, urls, maxPages = 1) {
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  const blobs = f.mime === 'application/pdf' ? await pdfToBlobs(bytes, maxPages) : [new Blob([bytes], { type: f.mime })];
  return Promise.all(blobs.map((b) => blobToImage(b, urls)));
}

/** IC depan + belakang sebelah-menyebelah. Pulang { img, fracs: pusat setiap sisi (pecahan lebar) }. */
export async function composeIc(parts, urls) {
  if (parts.length === 1) return { img: parts[0], fracs: [0.5] };
  const H = Math.min(IC_MAX_H, Math.max(...parts.map((i) => i.naturalHeight)));
  const ws = parts.map((i) => Math.round((i.naturalWidth * H) / i.naturalHeight));
  const gap = Math.round(H * 0.06);
  const c = el('canvas');
  c.width = ws.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, H);
  g.imageSmoothingQuality = 'high';
  let x = 0;
  const fracs = [];
  parts.forEach((img, i) => { g.drawImage(img, x, 0, ws[i], H); fracs.push((x + ws[i] / 2) / c.width); x += ws[i] + gap; });
  return { img: await blobToImage(await canvasBlob(c), urls), fracs };
}

/** Sistem lama: drawWatermark (kotak putih separa lutsinar, bingkai & teks merah). */
function drawWatermark(g, W, H, b) {
  const fs = (b.s / 100) * W;
  g.save();
  g.translate(b.x * W, b.y * H);
  g.rotate((b.r * Math.PI) / 180);
  g.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const bw = g.measureText(WM_TEXT).width + fs * 1.4;
  const bh = fs * 1.9;
  g.globalAlpha = b.o;
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(-bw / 2, -bh / 2, bw, bh);
  g.lineWidth = Math.max(2, fs * 0.12);
  g.strokeStyle = '#c1121f';
  g.strokeRect(-bw / 2, -bh / 2, bw, bh);
  g.fillStyle = '#c1121f';
  g.fillText(WM_TEXT, 0, fs * 0.04);
  g.restore();
}

// ------------------------------------------------------------------ bingkai
/** Bingkai kosong "Memuatkan...". key: pengenal laras (contoh "ic:VES007"); title: untuk tajuk panel. */
export function frame({ key, ic = false, title }) {
  const node = el('div', { class: 'slot fr is-wait' }, el('div', { class: 'wait' }, 'Memuatkan gambar...'));
  return { key, ic, title, node, p: null, img: null };
}

export function setMissing(fr, text) {
  fr.p = null;
  fr.node.className = 'slot missing';
  fr.node.removeAttribute('style');
  clear(fr.node).append(el('div', { class: 'miss' }, text));
}

function render(fr) {
  const { p } = fr;
  const L = layoutFrame(p);
  fr.node.style.aspectRatio = `${FR_W_MM} / ${p.h}`;
  if (!fr.ic) {
    const pc = (v) => (v * 100) + '%';
    Object.assign(fr.win.style, { left: pc(L.x), top: pc(L.y / L.frameH), width: pc(L.w), height: pc(L.h / L.frameH) });
    Object.assign(fr.img.style, { width: pc(1 / p.c.w), height: pc(1 / p.c.h), left: pc(-p.c.x / p.c.w), top: pc(-p.c.y / p.c.h) });
    return;
  }
  const W = FR_W_MM * IC_PX_PER_MM;
  const H = Math.round(p.h * IC_PX_PER_MM);
  if (fr.canvas.width !== W) fr.canvas.width = W;
  if (fr.canvas.height !== H) fr.canvas.height = H;
  const g = fr.canvas.getContext('2d');
  const [iw, ih] = p.n;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(fr.img, p.c.x * iw, p.c.y * ih, p.c.w * iw, p.c.h * ih, L.x * W, L.y * W, L.w * W, L.h * W);
  if (p.wm.on) p.wm.bars.forEach((b) => drawWatermark(g, W, H, b));
}

// ------------------------------------------------------------------ pratonton
/**
 * Buka pratonton. pages: nod dokumen (#sk-print); frames: senarai frame() dalam dokumen; docName: nama fail PDF.
 * Pulang { setImage(fr, img, fracs), status(teks), ready(), closed(), close() }.
 */
export function openPreview({ pages, frames, docName, onClose }) {
  const adj = lsGet(LS_ADJ) || {};
  let gaya = lsGet(LS_GAYA);
  let sel = null;
  let mode = 'img';
  let bar = 0;
  let shut = false;
  const byNode = new Map(frames.map((f) => [f.node, f]));
  const oldTitle = document.title;
  const prevFocus = document.activeElement;

  // ---- bar atas
  const back = el('button', { class: 'sk-btn', type: 'button' }, icon('arrow-left'), 'Kembali');
  const status = el('span', { class: 'sk-status', role: 'status' });
  const print = el('button', { class: 'sk-btn go', type: 'button', disabled: true }, icon('printer'), 'Cetak / Simpan PDF');
  back.addEventListener('click', close);
  print.addEventListener('click', () => window.print());

  // ---- panel laras
  const range = (min, max, label) => el('input', { type: 'range', min, max, step: 1, 'aria-label': label });
  const btn = (text, on, cls = '') => el('button', { class: 'sk-btn ' + cls, type: 'button', onclick: on }, text);
  const r = {
    zoom: range(Z_MIN * 100, Z_MAX * 100, 'Zum'), h: range(FR_H_MIN, FR_H_MAX, 'Tinggi kotak'),
    s: range(10, 80, 'Saiz palang'), rot: range(-90, 90, 'Putar palang'), o: range(20, 100, 'Kelegapan palang'),
  };
  const title = el('strong');
  const hint = el('span', { class: 'sk-hint' });
  const hVal = el('span', { class: 'sk-val' });
  const modeImg = btn('Gerak gambar', () => { mode = 'img'; sync(); });
  const modeWm = btn('Gerak palang', () => { mode = 'wm'; sync(); });
  const wmOn = el('input', { type: 'checkbox' });
  const bars = el('span', { class: 'sk-seg', role: 'group', 'aria-label': 'Pilih palang' });
  const dup = btn('Duplikat palang', () => edit((p) => {
    if (p.wm.bars.length >= WM_MAX) return;
    p.wm.bars.push(duplicateBar(p.wm.bars[bar]));
    bar = p.wm.bars.length - 1;
    p.wm.on = true;
  }));
  const del = btn('Padam palang', () => edit((p) => { p.wm.bars.splice(bar, 1); }));
  const lab = (text, ...x) => el('label', null, text, ...x);
  const panel = el('div', { class: 'sk-panel', hidden: true, role: 'region', 'aria-label': 'Laras gambar' }, el('div', { class: 'in' },
    el('div', { class: 'rw' }, title, hint, btn('Tutup', () => select(null))),
    el('div', { class: 'rw' }, lab('Zum', r.zoom), lab('Tinggi kotak', r.h, hVal), btn('Potong (crop)', openCrop), btn('Reset', reset)),
    el('div', { class: 'rw ic' }, el('span', { class: 'sk-seg' }, modeImg, modeWm), lab('', wmOn, 'Palang aktif'), bars, dup, del),
    el('div', { class: 'rw ic' }, lab('Saiz', r.s), lab('Putar', r.rot), lab('Kelegapan', r.o), btn('Samakan gaya palang pada semua IC', samakan))));

  const scroll = el('div', { class: 'sk-scroll' }, pages);
  const root = el('div', { id: 'sk-view', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Pratonton Senarai Kerja' },
    el('div', { class: 'sk-bar' }, back, status, print), scroll, panel);

  // ---- simpan & lukis
  let timer = null;
  const persist = () => { clearTimeout(timer); timer = setTimeout(() => lsSet(LS_ADJ, adj), 250); };
  function changed(fr) {
    render(fr);
    remember(adj, fr.key, fr.p);
    persist();
    if (fr === sel) sync();
  }
  function edit(fn) { if (sel && sel.p) { fn(sel.p, sel); changed(sel); } }
  const onRange = (input, fn) => input.addEventListener('input', () => edit((p) => fn(p, Number(input.value))));
  onRange(r.zoom, (p, v) => zoomTo(p, v / 100));
  onRange(r.h, (p, v) => { p.h = clamp(v, FR_H_MIN, FR_H_MAX); });
  onRange(r.s, (p, v) => { if (p.wm.bars[bar]) p.wm.bars[bar].s = v / 10; });
  onRange(r.rot, (p, v) => { if (p.wm.bars[bar]) p.wm.bars[bar].r = v; });
  onRange(r.o, (p, v) => { if (p.wm.bars[bar]) p.wm.bars[bar].o = v / 100; });
  wmOn.addEventListener('change', () => edit((p) => { p.wm.on = wmOn.checked; }));

  function fresh(fr, saved) {
    fr.p = getParams(saved, [fr.img.naturalWidth || 1, fr.img.naturalHeight || 1], { ic: fr.ic, gaya });
    if (fr.ic && !fr.p.wm.bars) fr.p.wm.bars = defaultBars(fr.p, fr.fracs, gaya);
  }
  function reset() {
    if (!sel || !sel.p) return;
    fresh(sel, null);
    bar = 0;
    render(sel);
    delete adj[sel.key];
    persist();
    sync();
  }
  /** Samakan GAYA (saiz, putaran, kelegapan, aktif). Kedudukan dan bilangan palang setiap IC tak diubah. */
  function samakan() {
    const b = sel && sel.p && sel.p.wm.bars[bar];
    if (!b) return;
    gaya = { on: sel.p.wm.on, s: b.s, r: b.r, o: b.o };
    lsSet(LS_GAYA, gaya);
    frames.filter((f) => f.ic && f.p).forEach((f) => {
      f.p.wm.on = gaya.on;
      f.p.wm.bars.forEach((x) => { x.s = gaya.s; x.r = gaya.r; x.o = gaya.o; });
      changed(f);
    });
    toast('Gaya palang disamakan pada semua IC dalam dokumen ini.', 'success');
  }

  // ---- pilih & panel
  function select(fr) {
    if (sel === fr) return;
    if (sel) { sel.node.classList.remove('sel'); if (sel.ring) sel.ring.hidden = true; }
    sel = fr;
    bar = 0;
    if (fr) fr.node.classList.add('sel');
    sync();
    // Panel baru muncul boleh menutup gambar yang dipilih di bahagian bawah skrin
    if (fr) fr.node.scrollIntoView({ block: 'nearest' });
  }
  function sync() {
    panel.hidden = !sel;
    if (!sel) return;
    const { p, ic } = sel;
    panel.classList.toggle('no-ic', !ic);
    title.textContent = sel.title;
    r.zoom.value = Math.round(p.z * 100);
    r.h.value = Math.round(p.h);
    hVal.textContent = Math.round(p.h) + ' mm';
    hint.textContent = ic && mode === 'wm' ? 'Seret untuk gerak palang (yang terdekat dipilih) · roda tetikus / cubit untuk zum gambar' : 'Seret untuk gerak gambar · roda tetikus / cubit untuk zum';
    if (!ic) return;
    const list = p.wm.bars;
    bar = clamp(bar, 0, Math.max(0, list.length - 1));
    const b = list[bar];
    modeImg.classList.toggle('on', mode === 'img');
    modeWm.classList.toggle('on', mode === 'wm');
    wmOn.checked = p.wm.on;
    if (bars.childElementCount !== list.length) {
      clear(bars).append(...list.map((_, i) => btn('Palang ' + (i + 1), () => { bar = i; sync(); })));
    }
    [...bars.children].forEach((x, i) => { x.classList.toggle('on', i === bar); x.setAttribute('aria-pressed', String(i === bar)); });
    dup.textContent = list.length ? 'Duplikat palang' : 'Tambah palang';
    dup.disabled = list.length >= WM_MAX;
    del.disabled = !b;
    [r.s, r.rot, r.o].forEach((x) => { x.disabled = !b; });
    if (b) { r.s.value = Math.round(b.s * 10); r.rot.value = Math.round(b.r); r.o.value = Math.round(b.o * 100); }
    // Penanda palang terpilih (skrin sahaja, tak dicetak)
    if (!sel.ring) { sel.ring = el('div', { class: 'wm-ring' }); sel.node.append(sel.ring); }
    sel.ring.hidden = !(b && p.wm.on);
    if (b) Object.assign(sel.ring.style, { left: b.x * 100 + '%', top: b.y * 100 + '%' });
  }

  // ---- seret / roda / cubit / papan kekunci
  const pts = new Map();
  let drag = null;
  let pinch = null;
  const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const frameOf = (e) => { const n = e.target.closest?.('.fr'); const fr = n && byNode.get(n); return fr && fr.p ? fr : null; };

  pages.addEventListener('pointerdown', (e) => {
    const fr = frameOf(e);
    if (!fr || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const already = sel === fr;
    select(fr);
    if (e.pointerType === 'touch' && !already) return;   // sentuhan pertama pilih sahaja: halaman masih boleh diskrol
    if (mode === 'wm' && fr.ic && !pts.size) {
      const rc = fr.node.getBoundingClientRect();
      const d = fr.p.wm.bars.map((b) => Math.hypot(b.x * rc.width - (e.clientX - rc.left), b.y * rc.height - (e.clientY - rc.top)));
      if (d.length) bar = d.indexOf(Math.min(...d));
      sync();
    }
    try { fr.node.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
    drag = fr;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) pinch = { d: gap(), z: fr.p.z };
    e.preventDefault();
  });
  pages.addEventListener('pointermove', (e) => {
    if (!drag || !pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    const rc = drag.node.getBoundingClientRect();
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinch) zoomTo(drag.p, (pinch.z * gap()) / pinch.d);
    else if (pts.size === 1 && mode === 'wm' && drag.ic) {
      const b = drag.p.wm.bars[bar];
      if (!b) return;
      b.x = clamp(b.x + dx / rc.width, 0, 1);
      b.y = clamp(b.y + dy / rc.height, 0, 1);
    } else if (pts.size === 1) pan(drag.p, dx / rc.width, dy / rc.width);
    changed(drag);
  });
  const up = (e) => { pts.delete(e.pointerId); pinch = null; if (!pts.size) drag = null; };
  pages.addEventListener('pointerup', up);
  pages.addEventListener('pointercancel', up);
  pages.addEventListener('wheel', (e) => {
    const fr = frameOf(e);
    if (!fr || fr !== sel) return;                       // roda pada gambar yang tak dipilih = skrol biasa
    e.preventDefault();
    zoomTo(fr.p, fr.p.z * Math.exp(-e.deltaY * 0.0015));
    changed(fr);
  }, { passive: false });
  scroll.addEventListener('click', (e) => { if (!e.target.closest('.fr')) select(null); });
  pages.addEventListener('keydown', (e) => {
    const fr = frameOf(e);
    if (!fr) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Enter' || e.key === ' ') select(fr);
    else if (step && fr === sel) pan(fr.p, step[0] * 0.01, step[1] * 0.01);
    else if ((e.key === '+' || e.key === '=') && fr === sel) zoomTo(fr.p, fr.p.z * 1.08);
    else if (e.key === '-' && fr === sel) zoomTo(fr.p, fr.p.z / 1.08);
    else return;
    e.preventDefault();
    changed(fr);
  });

  // ---- potong (crop)
  let crop = null;
  function openCrop() {
    if (!sel || !sel.p || crop) return;
    const fr = sel;
    let box = { ...fr.p.c };
    let held = null;
    const mask = el('div', { class: 'mask' });
    const rect = el('div', { class: 'rect' }, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => el('i', { dataset: { h } })));
    const wrap = el('div', { class: 'wrap' }, el('img', { src: fr.img.src, alt: '', draggable: 'false' }), el('div', { class: 'clip' }, mask), rect);
    const paint = () => [mask, rect].forEach((n) => Object.assign(n.style, { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%' }));
    rect.addEventListener('pointerdown', (e) => {
      held = { h: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, r0: { ...box } };
      try { rect.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
      e.preventDefault();
    });
    rect.addEventListener('pointermove', (e) => {
      if (!held) return;
      const rc = wrap.getBoundingClientRect();
      box = cropResize(held.h, (e.clientX - held.x) / rc.width, (e.clientY - held.y) / rc.height, held.r0);
      paint();
    });
    const drop = () => { held = null; };
    rect.addEventListener('pointerup', drop);
    rect.addEventListener('pointercancel', drop);
    const ok = btn('Guna potongan', () => {
      applyCrop(fr.p, box);
      closeCrop();
      changed(fr);
    }, 'go');
    crop = el('div', { class: 'sk-crop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Potong gambar' }, el('div', { class: 'cbox' },
      el('div', { class: 'sk-hint' }, 'Seret kotak atau pemegangnya untuk memotong. Bahagian gelap akan dibuang.'),
      el('div', { class: 'stage' }, wrap),
      el('div', { class: 'rw' }, btn('Reset potongan', () => { box = { x: 0, y: 0, w: 1, h: 1 }; paint(); }), el('span', { class: 'sp' }), btn('Batal', closeCrop), ok)));
    paint();
    root.append(crop);
    ok.focus();
  }
  function closeCrop() { if (crop) { crop.remove(); crop = null; } }

  // ---- buka / tutup
  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (crop) closeCrop(); else if (sel) select(null); else close();
  }
  function close() {
    if (shut) return;
    shut = true;
    if (timer) { clearTimeout(timer); lsSet(LS_ADJ, adj); }
    root.remove();
    document.body.classList.remove('sk-open');
    document.title = oldTitle;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', close);
    if (prevFocus && prevFocus.isConnected) prevFocus.focus();
    onClose && onClose();
  }
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', close);
  document.title = docName;                              // nama fail cadangan bila "Save as PDF"
  document.body.classList.add('sk-open');
  document.body.append(root);
  back.focus();

  return {
    close,
    closed: () => shut,
    status: (t) => { status.textContent = t; },
    ready: () => { print.disabled = false; },
    setImage(fr, img, fracs) {
      if (shut) return;
      fr.img = img;
      fr.fracs = fracs;
      fr.node.className = 'slot fr';
      fr.node.tabIndex = 0;
      fr.node.setAttribute('role', 'button');
      fr.node.setAttribute('aria-label', 'Laras ' + fr.title);
      clear(fr.node);
      if (fr.ic) { fr.canvas = el('canvas'); append(fr.node, fr.canvas); } else { fr.win = el('div', { class: 'win' }, img); append(fr.node, fr.win); }
      fresh(fr, adj[fr.key]);
      render(fr);
    },
  };
}
