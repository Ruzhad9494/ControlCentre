// pratonton.js - pratonton skrin penuh Senarai Kerja dengan panel laras (sistem lama: Compliance-Track senarai/index.html).
// Setiap gambar boleh digerak (seret), dizum (roda / cubit / slider), dipotong pada 4 bucu (buang latar, potong.js) dan ditukar
// tinggi kotak. IC depan dan belakang ialah dua bingkai berasingan: laras satu tak mengubah yang satu lagi. IC ada palang
// "FOR OFFICIAL SITE WORK ONLY" yang boleh digerak, diputar, disalin. Laras diingat dalam pelayar ini sahaja (nombor sahaja,
// tiada gambar). Palang dibakar ke dalam gambar IC (kanvas), jadi ia tak boleh dibuang dari PDF.
import { el, clear, append } from '/shared/lib/escape.js';
import { icon, toast, confirmDialog } from '/shared/ui/components.js';
import { toBase64 } from '/shared/lib/fileprep.js';
import { blobToImage, canvasBlob } from '/compliance-track/gambar.js';
import { openCutter, cutCanvas, autoQuad, sudahBersih } from '/compliance-track/potong.js';
import { PENUH, isFull } from '/compliance-track/kad.js';
import {
  FR_W_MM, FR_SISI_MM, FR_H_MIN, FR_H_MAX, Z_MIN, Z_MAX, WM_MAX,
  clamp, getParams, layoutFrame, defaultBars, duplicateBar, pan, zoomTo, remember,
} from '/compliance-track/laras.js';

const WM_TEXT = 'FOR OFFICIAL SITE WORK ONLY';
const IC_PX_PER_MM = 10;           // resolusi kanvas IC (254 dpi)
const LS_ADJ = 'ct-sk-laras';
const LS_GAYA = 'ct-sk-palang';

function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storan penuh / tak tersedia */ } }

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
/** Bingkai kosong "Memuatkan...". key: pengenal laras (contoh "ic:VES007:depan"); title: untuk tajuk panel. fw: lebar (mm). ic: ada palang. kad: gambar kad ID-1. */
export function frame({ key, ic = false, kad = ic, title, fw = FR_W_MM }) {
  const node = el('div', { class: 'slot fr is-wait' }, el('div', { class: 'wait' }, 'Memuatkan gambar...'));
  return { key, ic, kad, title, fw, node, p: null, img: null, view: null, pair: null };
}

/** Kad dua muka (IC, NIOSH): bingkai depan + belakang sebelah-menyebelah. */
export function framePair(key, title, ic = false) {
  const a = frame({ key: key + ':depan', ic, kad: true, title: title + ' depan', fw: FR_SISI_MM });
  const b = frame({ key: key + ':belakang', ic, kad: true, title: title + ' belakang', fw: FR_SISI_MM });
  a.pair = b;
  return { a, b, node: el('div', { class: 'sk-ic' }, a.node, b.node) };
}

/** Satu gambar sahaja: bingkai depan jadi selebar halaman, bingkai belakang disembunyikan. */
export function setSolo(a, solo) {
  a.fw = solo ? FR_W_MM : FR_SISI_MM;
  a.pair.node.hidden = solo;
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
  fr.node.style.aspectRatio = `${p.fw} / ${p.h}`;
  if (!fr.ic) {
    const pc = (v) => (v * 100) + '%';
    Object.assign(fr.win.style, { left: pc(L.x), top: pc(L.y / L.frameH), width: pc(L.w), height: pc(L.h / L.frameH) });
    return;
  }
  const W = Math.round(p.fw * IC_PX_PER_MM);
  const H = Math.round(p.h * IC_PX_PER_MM);
  if (fr.canvas.width !== W) fr.canvas.width = W;
  if (fr.canvas.height !== H) fr.canvas.height = H;
  const g = fr.canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(fr.view, L.x * W, L.y * W, L.w * W, L.h * W);
  if (p.wm.on) p.wm.bars.forEach((b) => drawWatermark(g, W, H, b));
}

// ------------------------------------------------------------------ pratonton
/**
 * Buka pratonton. pages: nod dokumen (#sk-print); frames: senarai frame() dalam dokumen; docName: nama fail PDF.
 * fr.rekod { nama, hantar(fail) } + fr.medan: potongan boleh disimpan ke rekod staf (fail asal diganti). fr.kongsi: fail ini mengandungi
 * dua sisi kad, jadi kedua-dua sisi mesti disimpan serentak.
 * urls: blob URL untuk dibebaskan oleh pemanggil. Pulang { setImage(fr, img), setSatu(fr, img), status(teks), ready(), closed(), close() }.
 */
export function openPreview({ pages, frames, docName, urls, onClose }) {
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
  const semua = el('button', { class: 'sk-btn', type: 'button', disabled: true }, icon('image'), 'Buang latar semua kad');
  semua.addEventListener('click', buangSemua);
  const simpanSemua = el('button', { class: 'sk-btn', type: 'button', hidden: true }, icon('upload'), 'Simpan potongan');
  simpanSemua.addEventListener('click', () => simpan(belumSimpan()));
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
  const buang = btn('Buang latar', async () => { const fr = sel; if (fr && !(await buangLatar(fr))) toast('Tepi kad tidak jelas dalam gambar ini. Guna Potong (crop) dan seret 4 bucu.', 'warning'); });
  const simpanSatu = btn('Simpan ke rekod', () => simpan([sel]));
  const pisah = btn('Pisah 2 sisi', () => { const fr = sel; const dua = fr.pair.node.hidden; pisahkan(fr, dua); });
  const lab = (text, ...x) => el('label', null, text, ...x);
  const panel = el('div', { class: 'sk-panel', hidden: true, role: 'region', 'aria-label': 'Laras gambar' }, el('div', { class: 'in' },
    el('div', { class: 'rw' }, title, hint, btn('Tutup', () => select(null))),
    el('div', { class: 'rw' }, lab('Zum', r.zoom), lab('Tinggi kotak', r.h, hVal), buang, btn('Potong (crop)', potong), simpanSatu, pisah, btn('Reset', reset)),
    el('div', { class: 'rw ic' }, el('span', { class: 'sk-seg' }, modeImg, modeWm), lab('', wmOn, 'Palang aktif'), bars, dup, del),
    el('div', { class: 'rw ic' }, lab('Saiz', r.s), lab('Putar', r.rot), lab('Kelegapan', r.o), btn('Samakan gaya palang pada semua IC', samakan))));

  const scroll = el('div', { class: 'sk-scroll' }, pages);
  const root = el('div', { id: 'sk-view', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Pratonton Senarai Kerja' },
    el('div', { class: 'sk-bar' }, back, status, semua, simpanSemua, print), scroll, panel);

  // ---- simpan & lukis
  let timer = null;
  const persist = () => { clearTimeout(timer); timer = setTimeout(() => lsSet(LS_ADJ, adj), 250); };
  function changed(fr) {
    render(fr);
    remember(adj, fr.key, fr.p);
    persist();
    kira();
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

  async function fresh(fr, saved) {
    fr.p = getParams(saved, [fr.img.naturalWidth || 1, fr.img.naturalHeight || 1], { ic: fr.ic, gaya, fw: fr.fw });
    await siapkan(fr);
    if (fr.ic && !fr.p.wm.bars) fr.p.wm.bars = defaultBars(fr.p, gaya);
  }
  /** Gambar yang dipapar: asal, atau dipotong dan diluruskan ikut p.q. */
  async function siapkan(fr) {
    const old = fr.view;
    const { p } = fr;
    if (p.q) {
      const blob = await canvasBlob(cutCanvas(fr.img, p.q, { max: 1600, kad: fr.kad }));
      const img = await blobToImage(blob, urls);
      if (shut) return;
      fr.view = img;
    } else fr.view = fr.ic ? fr.img : fr.img.cloneNode();
    p.v = [fr.view.naturalWidth || p.n[0], fr.view.naturalHeight || p.n[1]];
    if (fr.win) clear(fr.win).append(fr.view);
    if (old && old !== fr.img && old.src !== fr.img.src) URL.revokeObjectURL(old.src);
  }
  /** Potongan baharu: kedudukan segar di tengah. q null = gambar penuh. */
  async function setCut(fr, q) {
    Object.assign(fr.p, { q: q && !isFull(q) ? q : null, z: 1, px: 0, py: 0 });
    await siapkan(fr);
    if (!shut) changed(fr);
  }
  async function buangLatar(fr) {
    const q = autoQuad(fr.img);
    if (q) await setCut(fr, q);
    return Boolean(q);
  }
  async function buangSemua() {
    semua.disabled = true;
    const list = frames.filter((f) => f.kad && f.p && !f.node.hidden && !f.p.q && !sudahBersih(f.img));
    let gagal = 0;
    for (let i = 0; i < list.length && !shut; i++) {
      semua.lastChild.textContent = `Memproses ${i + 1}/${list.length}...`;
      await new Promise((ok) => { setTimeout(ok, 0); });   // beri pelayar masa melukis
      // Satu gambar untuk kedua-dua sisi: potongan automatik hanya nampak satu kad, jadi biar pengguna yang potong
      if (list[i].satu || !(await buangLatar(list[i]))) gagal++;
    }
    if (shut) return;
    semua.lastChild.textContent = 'Buang latar semua kad';
    semua.disabled = false;
    if (!list.length) toast('Semua gambar kad sudah dipotong.', 'info');
    else toast(`${list.length - gagal} gambar kad dipotong${gagal ? `, ${gagal} perlu dipotong sendiri (tepi tidak jelas, atau dua sisi dalam satu gambar)` : ''}. Semak sebelum cetak.`, gagal ? 'warning' : 'success');
  }
  // ---- simpan potongan ke rekod staf (fail asal dalam Drive diganti, jadi semua orang dapat gambar bersih)
  let menyimpan = false;
  const bolehSimpan = (f) => Boolean(f && f.rekod && f.p && f.p.q && !f.node.hidden);
  const belumSimpan = () => frames.filter(bolehSimpan);
  function kira() {
    const n = belumSimpan().length;
    simpanSemua.hidden = !n && !menyimpan;
    if (!menyimpan) simpanSemua.lastChild.textContent = `Simpan potongan ke rekod (${n})`;
  }
  /** Kumpulan mengikut rekod: dua sisi IC staf yang sama dihantar dalam satu permintaan. */
  function kumpul(list) {
    const out = new Map();
    for (const f of list) {
      const g = out.get(f.rekod) || new Set();
      g.add(f);
      const a = f.kongsi || f;
      if (f.kongsi && !a.pair.node.hidden) { g.add(a); g.add(a.pair); }
      out.set(f.rekod, g);
    }
    return [...out].map(([rekod, g]) => ({ rekod, fr: [...g] }));
  }
  async function simpan(list) {
    if (menyimpan || !list.length) return;
    const kerja = kumpul(list);
    // Gambar dua sisi yang dipisah: sisi yang belum dipotong masih mengandungi kedua-dua sisi
    const separuh = kerja.find((k) => k.fr.some((f) => f.kongsi && f.kongsi.satu && !f.kongsi.pair.node.hidden && !f.p.q));
    if (separuh) { toast(`${separuh.rekod.nama}: potong depan dan belakang dahulu, kemudian simpan.`, 'warning'); return; }
    const tunggal = kerja.filter((k) => k.fr.some((f) => f.satu && f.pair.node.hidden)).map((k) => k.rekod.nama);
    const n = kerja.reduce((x, k) => x + k.fr.length, 0);
    const teks = `${n} gambar (${kerja.map((k) => k.rekod.nama).join(', ')}) akan menggantikan fail asal dalam rekod. Fail asal masuk trash Drive dan boleh dipulihkan dalam 30 hari.`
      + (tunggal.length ? ` Perhatian: ${tunggal.join(', ')} ada satu gambar sahaja. Jika gambar itu mengandungi dua sisi, batal dan tekan "Pisah 2 sisi" dahulu supaya sisi belakang tidak hilang.` : '');
    if (!(await confirmDialog('Simpan potongan ke rekod?', teks, { okLabel: 'Simpan' })) || shut) return;
    menyimpan = true;
    [simpanSemua, simpanSatu, semua].forEach((b) => { b.disabled = true; });
    const gagal = [];
    let siap = 0;
    for (const { rekod, fr } of kerja) {
      if (shut) break;
      siap++;
      simpanSemua.lastChild.textContent = `Menyimpan ${siap}/${kerja.length}...`;
      try {
        const q0 = fr.map((f) => f.p.q);
        const blobs = [];
        for (const f of fr) blobs.push(await canvasBlob(cutCanvas(f.img, f.p.q || PENUH, { max: 1600, kad: f.kad })));
        const fail = {};
        for (let i = 0; i < fr.length; i++) fail[fr[i].satu && fr[i].pair.node.hidden ? fr[i].medanSatu : fr[i].medan] = { data: await toBase64(blobs[i]) };
        await rekod.hantar(fail);
        for (let i = 0; i < fr.length && !shut; i++) await selepasSimpan(fr[i], blobs[i], q0[i]);
      } catch (e) {
        if (e.status === 401) break;
        gagal.push(`${rekod.nama}: ${e.message}`);
      }
    }
    menyimpan = false;
    if (shut) return;
    [simpanSemua, semua].forEach((b) => { b.disabled = false; });
    kira();
    sync();
    if (gagal.length) toast('Tidak disimpan: ' + gagal.join('; '), 'danger'); else toast('Potongan disimpan ke rekod staf.', 'success');
  }
  /** Gambar bersih jadi gambar asal bingkai; zum, kedudukan dan palang kekal. */
  async function selepasSimpan(fr, blob, q) {
    if (fr.kongsi) {
      const a = fr.kongsi;
      delete adj[a.key + ':2'];
      a.satu = false;
      fr.kongsi = null;
    }
    if (fr.p.q !== q) return;                             // dipotong semula semasa menyimpan: kekalkan yang baharu
    fr.img = await blobToImage(blob, urls);
    if (shut) return;
    fr.p.n = [fr.img.naturalWidth, fr.img.naturalHeight];
    fr.p.q = null;
    await siapkan(fr);
    if (!shut) changed(fr);
  }
  async function potong() {
    if (!sel || !sel.p) return;
    const fr = sel;
    const r = await openCutter({ source: fr.img, q: fr.p.q, title: fr.title, kad: fr.kad });
    if (r && !shut) await setCut(fr, r.q);
  }
  /** Satu fail yang ada kedua-dua sisi IC: papar dalam dua bingkai supaya setiap sisi dipotong sendiri. */
  async function pisahkan(fr, dua) {
    setSolo(fr, !dua);
    if (dua) adj[fr.key + ':2'] = 1; else { delete adj[fr.key + ':2']; delete adj[fr.pair.key]; }
    if (dua) await pasang(fr.pair, fr.img);
    await fresh(fr, null);
    if (shut) return;
    changed(fr);
    if (dua) toast('Sekarang potong setiap sisi: pilih gambar, kemudian Potong (crop).', 'info');
  }
  async function reset() {
    if (!sel || !sel.p) return;
    const fr = sel;
    await fresh(fr, null);
    if (shut) return;
    bar = 0;
    render(fr);
    delete adj[fr.key];
    persist();
    kira();
    sync();
  }
  /** Samakan GAYA (saiz, putaran, kelegapan, aktif). Kedudukan dan bilangan palang setiap IC tak diubah. */
  function samakan() {
    const b = sel && sel.p && sel.p.wm.bars[bar];
    if (!b) return;
    gaya = { on: sel.p.wm.on, s: (b.s * sel.p.fw) / FR_W_MM, r: b.r, o: b.o };   // s relatif kepada lebar penuh
    lsSet(LS_GAYA, gaya);
    frames.filter((f) => f.ic && f.p).forEach((f) => {
      f.p.wm.on = gaya.on;
      f.p.wm.bars.forEach((x) => { x.s = clamp((gaya.s * FR_W_MM) / f.p.fw, 1, 8); x.r = gaya.r; x.o = gaya.o; });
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
    simpanSatu.hidden = !sel.rekod;
    simpanSatu.disabled = menyimpan || !bolehSimpan(sel);
    pisah.hidden = !(sel.pair && sel.satu);
    if (sel.pair) pisah.textContent = sel.pair.node.hidden ? 'Pisah 2 sisi' : 'Gabung semula';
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

  // ---- buka / tutup
  function onKey(e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;   // dialog pengesahan di atas dah kendalikan Esc
    e.preventDefault();
    if (sel) select(null); else close();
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
  async function pasang(fr, img) {
    if (shut) return;
    fr.img = img;
    fr.view = null;
    fr.canvas = fr.ic ? el('canvas') : null;
    fr.win = fr.ic ? null : el('div', { class: 'win' });
    await fresh(fr, adj[fr.key]);
    if (shut) return;
    fr.ring = null;
    fr.node.className = 'slot fr';
    fr.node.tabIndex = 0;
    fr.node.setAttribute('role', 'button');
    fr.node.setAttribute('aria-label', 'Laras ' + fr.title);
    append(clear(fr.node), fr.canvas || fr.win);
    render(fr);
    kira();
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
    ready: () => { print.disabled = false; semua.disabled = !frames.some((f) => f.kad && f.p); },
    setImage: pasang,
    /** Hanya satu gambar: bingkai penuh, atau dua sisi jika pernah dipisahkan. */
    async setSatu(fr, img) {
      const dua = Boolean(adj[fr.key + ':2']);
      fr.satu = true;
      setSolo(fr, !dua);
      await pasang(fr, img);
      if (dua) await pasang(fr.pair, img);
    },
  };
}
