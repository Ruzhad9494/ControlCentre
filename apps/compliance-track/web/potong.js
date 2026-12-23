// potong.js - alat potong 4 bucu: pilih kawasan kad / dokumen, buang latar, luruskan. Dipakai masa muat naik (common.js) dan
// dalam pratonton Senarai Kerja (pratonton.js). Kiraan dalam kad.js; semua dalam pelayar, gambar tak dihantar ke servis luar.
import { el, clear } from '/shared/lib/escape.js';
import { icon, toast } from '/shared/ui/components.js';
import { prepareFile, toBase64, MAX_BYTES } from '/shared/lib/fileprep.js';
import { openPdf, canvasBlob } from '/compliance-track/gambar.js';
import { KAD, PENUH, isFull, detectCard, dragQuad, outSize, turnOf, turnPoint, turnQuad, warp } from '/compliance-track/kad.js';

const SUMBER_MAX = 2600;           // sisi panjang gambar kerja: cukup tajam, masih ringan untuk telefon
const KESAN_PX = 320;
const HASIL_MAX = 1600;            // sama dengan shared/lib/fileprep.js
const sizeOf = (s) => [s.naturalWidth || s.width, s.naturalHeight || s.height];

/** Lukis sumber (img / canvas / bitmap) ke kanvas baharu, sisi panjang <= max, dipusing t x 90 darjah ikut jam. */
function toCanvas(src, max, t = 0) {
  const [w, h] = sizeOf(src);
  const k = Math.min(1, max / Math.max(w, h));
  const W = Math.max(1, Math.round(w * k));
  const H = Math.max(1, Math.round(h * k));
  const c = el('canvas');
  c.width = t % 2 ? H : W;
  c.height = t % 2 ? W : H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.rotate((t * Math.PI) / 2);
  g.drawImage(src, -W / 2, -H / 2, W, H);
  return c;
}
const pixels = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);

/** Kesan bucu kad secara automatik. null = tepi tak jelas. */
export function autoQuad(src) {
  const c = toCanvas(src, KESAN_PX);
  const r = detectCard(pixels(c).data, c.width, c.height);
  return r && r.q;
}

/** Gambar yang nisbahnya tepat kad = hasil alat ini: tak perlu dipotong lagi. */
export function sudahBersih(src) {
  const [w, h] = sizeOf(src);
  return Math.abs(Math.max(w, h) / Math.min(w, h) / KAD - 1) < 0.002;
}

/** Potong ikut q (pecahan sumber) dan luruskan. Pulang kanvas. */
export function cutCanvas(src, q, { max = HASIL_MAX, kad = false } = {}) {
  const c = toCanvas(src, SUMBER_MAX);
  const [w, h] = sizeOf(src);
  const o = outSize(q, w, h, { max, kad });
  const s = pixels(c);
  const out = el('canvas');
  out.width = o.w;
  out.height = o.h;
  const g = out.getContext('2d');
  const d = g.createImageData(o.w, o.h);
  warp(s.data, c.width, c.height, q, d.data, o.w, o.h, o.bulat);
  g.putImageData(d, 0, 0);
  return out;
}

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, cls) => { const n = document.createElementNS(NS, tag); n.setAttribute('class', cls); return n; };
const PEMEGANG = [[0, 'Bucu kiri atas'], [1, 'Bucu kanan atas'], [2, 'Bucu kanan bawah'], [3, 'Bucu kiri bawah'], ['n', 'Sisi atas'], ['e', 'Sisi kanan'], ['s', 'Sisi bawah'], ['w', 'Sisi kiri']];

/**
 * Buka alat potong. source: gambar / kanvas; q: potongan sedia ada; auto: kesan bucu bila dibuka; asal: teks butang "guna tanpa potong";
 * pdf: { n, page(i) } untuk pilih muka surat. Pulang Promise: null (batal) | { asal: true, source } | { q, source } (q null = gambar penuh).
 */
export function openCutter({ source, q = null, title, auto = false, asal = '', pdf = null }) {
  return new Promise((resolve) => {
    let [w, h] = sizeOf(source);
    let t = q ? turnOf(q, w, h) : 0;
    let box = turnQuad(q || PENUH, t);         // dalam koordinat paparan (selepas dipusing)
    let muka = 1;
    let held = null;
    let show = null;                            // kanvas yang dipapar
    const prevFocus = document.activeElement;

    const wrap = el('div', { class: 'wrap' });
    const gelap = svg('path', 'gelap');
    const garis = svg('polygon', 'garis');
    gelap.setAttribute('fill-rule', 'evenodd');
    const lapis = svg('svg', 'lapis');
    lapis.setAttribute('viewBox', '0 0 1000 1000');
    lapis.setAttribute('preserveAspectRatio', 'none');
    lapis.append(gelap, garis);
    const kanta = el('canvas', { class: 'kanta', width: 224, height: 224, hidden: true });
    const handles = PEMEGANG.map(([k, label]) => el('button', { class: 'h' + (typeof k === 'string' ? ' sisi' : ''), type: 'button', 'aria-label': label, dataset: { k } }));
    const stage = el('div', { class: 'stage' }, wrap);

    function paint() {
      const P = box.map(([x, y]) => [x * 1000, y * 1000]);
      const pts = P.map((p) => p.join(',')).join(' ');
      garis.setAttribute('points', pts);
      gelap.setAttribute('d', `M0 0H1000V1000H0Z M${P.map((p) => p.join(' ')).join('L')}Z`);
      handles.forEach((n, i) => {
        const [x, y] = i < 4 ? box[i] : [(box[i - 4][0] + box[(i - 3) % 4][0]) / 2, (box[i - 4][1] + box[(i - 3) % 4][1]) / 2];
        n.style.left = x * 100 + '%';
        n.style.top = y * 100 + '%';
      });
    }
    /** Kanta pembesar: jari menutup bucu yang sedang diseret. */
    function drawKanta(i) {
      kanta.hidden = i === null;
      if (i === null) return;
      const [x, y] = box[i];
      const g = kanta.getContext('2d');
      const r = show.width / wrap.clientWidth;
      const s = 40 * r;
      g.fillStyle = '#0F172A';
      g.fillRect(0, 0, 224, 224);
      g.drawImage(show, x * show.width - s / 2, y * show.height - s / 2, s, s, 0, 0, 224, 224);
      g.strokeStyle = '#38BDF8';
      g.lineWidth = 3;
      g.beginPath();
      [box[(i + 1) % 4], box[(i + 3) % 4]].forEach(([a, b]) => {
        g.moveTo(112, 112);
        g.lineTo(112 + ((a - x) * show.width * 224) / s, 112 + ((b - y) * show.height * 224) / s);
      });
      g.stroke();
      Object.assign(kanta.style, { left: x < 0.5 ? 'auto' : '-8px', right: x < 0.5 ? '-8px' : 'auto', top: '-8px' });
    }
    function fit() {
      if (!show) return;
      const k = Math.min((stage.clientWidth - 40) / show.width, (stage.clientHeight - 40) / show.height);
      wrap.style.width = Math.max(60, Math.floor(show.width * k)) + 'px';
      wrap.style.height = Math.max(60, Math.floor(show.height * k)) + 'px';
    }
    function redraw() {
      show = toCanvas(source, 1600, t);
      show.className = 'im';
      show.style.width = '100%';
      show.style.height = '100%';
      clear(wrap).append(show, lapis, ...handles, kanta);
      fit();
      paint();
    }
    function kesan(senyap) {
      const r = autoQuad(source);
      if (r) { box = turnQuad(r, t); susun(); paint(); } else if (!senyap) toast('Tepi kad tidak jelas. Seret 4 bucu sendiri.', 'warning');
      return Boolean(r);
    }
    /** Selepas dikesan / dipusing: bucu pertama = kiri atas pada paparan. */
    function susun() {
      const [pw, ph] = t % 2 ? [h, w] : [w, h];
      const k = turnOf(box, pw, ph);
      if (k) box = [0, 1, 2, 3].map((i) => box[(i + 4 - k) % 4]);
    }
    function putar() {
      t = (t + 1) % 4;
      box = box.map((p) => turnPoint(p, 1));
      susun();
      redraw();
    }

    // ---- seret
    wrap.addEventListener('pointerdown', (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      if (!k && e.target !== garis) return;
      held = { k: k === undefined ? 'all' : /\d/.test(k) ? Number(k) : k, x: e.clientX, y: e.clientY };
      try { wrap.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
      if (k) e.target.focus();
      if (typeof held.k === 'number') drawKanta(held.k);
      e.preventDefault();
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!held) return;
      const rc = wrap.getBoundingClientRect();
      box = dragQuad(box, held.k, (e.clientX - held.x) / rc.width, (e.clientY - held.y) / rc.height);
      held.x = e.clientX;
      held.y = e.clientY;
      paint();
      if (typeof held.k === 'number') drawKanta(held.k);
    });
    const drop = () => { held = null; drawKanta(null); };
    wrap.addEventListener('pointerup', drop);
    wrap.addEventListener('pointercancel', drop);
    wrap.addEventListener('keydown', (e) => {
      const k = e.target.dataset && e.target.dataset.k;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k || !step) return;
      e.preventDefault();
      box = dragQuad(box, /\d/.test(k) ? Number(k) : k, step[0] * 0.005, step[1] * 0.005);
      paint();
    });

    // ---- bar
    const btn = (ikon, text, on, cls = '') => el('button', { class: 'sk-btn ' + cls, type: 'button', onclick: on }, ikon ? icon(ikon) : null, text);
    const hasil = () => { const s = box.map((p) => turnPoint(p, 4 - t)); return { q: isFull(s) ? null : s, source }; };
    const ok = btn('check', 'Guna', () => tutup(hasil()), 'go');
    const mukaTeks = el('span', { class: 'sk-val' });
    const tukarMuka = async (n) => {
      if (n < 1 || n > pdf.n) return;
      try { source = await pdf.page(n); } catch { toast('Muka surat ini tidak dapat dipapar.', 'danger'); return; }
      muka = n;
      [w, h] = sizeOf(source);
      t = 0;
      box = PENUH;
      mukaTeks.textContent = `Muka ${muka}/${pdf.n}`;
      if (auto) kesan(true);
      redraw();
    };
    mukaTeks.textContent = pdf ? `Muka 1/${pdf.n}` : '';
    const pilihMuka = pdf && pdf.n > 1 ? [btn('chevron-left', 'Muka sebelum', () => tukarMuka(muka - 1)), mukaTeks, btn('chevron-right', 'Muka seterusnya', () => tukarMuka(muka + 1))] : null;
    const root = el('div', { class: 'ptg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Potong gambar' },
      el('div', { class: 'bar' }, el('strong', null, 'Potong: ' + title), el('span', { class: 'sk-hint' }, 'Seret 4 bucu ke bucu kad. Bahagian gelap dibuang dan gambar diluruskan.'), pilihMuka),
      stage,
      el('div', { class: 'bar' }, btn('image', 'Kesan tepi (auto)', () => kesan(false)), btn('refresh-cw', 'Putar 90°', putar), btn(null, 'Seluruh gambar', () => { box = PENUH; paint(); }), el('span', { class: 'sp' }),
        btn(null, 'Batal', () => tutup(null)), asal ? btn(null, asal, () => tutup({ asal: true, source })) : null, ok));

    // Tangkap pada window supaya Esc / Tab tak sampai ke borang atau pratonton di bawah
    function onKey(e) {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); tutup(null); return; }
      const f = [...root.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent !== null);
      const i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
    function tutup(r) {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', fit);
      window.removeEventListener('hashchange', batal);
      root.remove();
      if (prevFocus && prevFocus.isConnected) prevFocus.focus();
      resolve(r);
    }
    const batal = () => tutup(null);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', fit);
    window.addEventListener('hashchange', batal);
    if (auto && !q) kesan(true);
    document.body.append(root);
    redraw();
    ok.focus();
  });
}

// ------------------------------------------------------------------ muat naik
const TAK_BOLEH = 'Format gambar ini tidak dapat dibuka (contoh HEIC). Guna JPG, PNG atau PDF.';

async function hasilFail(r, nama, asal) {
  const c = r.q ? cutCanvas(r.source, r.q, { kad: asal.kad }) : toCanvas(r.source, HASIL_MAX);
  const blob = await canvasBlob(c);
  return { data: await toBase64(blob), blob, mime: blob.type, size: blob.size, nama: nama.replace(/\.\w+$/, '') + '.jpg', asal: { ...asal, source: r.source, q: r.q } };
}

/** Fail dipilih -> alat potong -> { data, blob, mime, size, nama, asal } sedia dimuat naik. null = batal. */
export async function pilihDanPotong(file, { title, pdf = true, kad = false }) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (file.size > (isPdf ? MAX_BYTES : 4 * MAX_BYTES)) throw new Error('Fail terlalu besar. Pilih fail yang lebih kecil (PDF maksimum 10MB).');
  if (!isPdf) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error(TAK_BOLEH); }
    const source = toCanvas(bmp, SUMBER_MAX);
    bmp.close();
    const r = await openCutter({ source, title, auto: true, asal: 'Guna tanpa potong' });
    return r && hasilFail(r.asal ? { source: r.source, q: null } : r, file.name, { kad });
  }
  let doc = null;
  let source;
  try {
    doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
    source = await doc.page(1);
  } catch {
    if (doc) doc.close();
    if (pdf) return prepareFile(file);          // PDF berkunci / pelik: hantar asal macam biasa
    throw new Error('PDF ini tidak dapat dibuka. Guna gambar JPG atau PNG.');
  }
  try {
    // Sijil PDF: fail asal (semua muka) dikekalkan kecuali pengguna memotong. IC: muka yang dipilih jadi gambar.
    const r = await openCutter({ source, title, auto: kad, asal: pdf ? 'Guna PDF asal' : 'Guna tanpa potong', pdf: doc });
    if (!r) return null;
    if (pdf && (r.asal || !r.q)) return prepareFile(file);
    return hasilFail(r.asal ? { source: r.source, q: null } : r, file.name, { kad });
  } finally {
    doc.close();
  }
}

/** Buka semula alat potong pada gambar asal yang sama. */
export async function potongSemula(p, { title }) {
  const r = await openCutter({ source: p.asal.source, q: p.asal.q, title, asal: 'Guna tanpa potong' });
  return r && hasilFail(r.asal ? { source: r.source, q: null } : r, p.nama, { kad: p.asal.kad });
}
