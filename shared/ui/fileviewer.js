// shared/ui/fileviewer.js - papar fail (sijil PDF / gambar) TERUS dalam popup, dengan Muat turun serta-merta.
// PDF dilukis oleh pdf.js (Mozilla, Apache-2.0) yang dihos sendiri di /shared/vendor/pdfjs: berfungsi di telefon
// Android/iPhone (iframe PDF tak berfungsi di Android) dan patuh CSP (tiada CDN, isEvalSupported: false).
// Fail datang sebagai base64 dari Apps Script (tiada pautan Drive awam). Dimuat secara malas bila diperlukan.
import { el, clear } from '/shared/lib/escape.js';
import { icon, toast } from '/shared/ui/components.js';

const PDFJS = '/shared/vendor/pdfjs/pdf.min.mjs';
const WORKER = '/shared/vendor/pdfjs/pdf.worker.min.mjs';
const FONTS = '/shared/vendor/pdfjs/standard_fonts/';
let pdfjsP = null;

function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import(PDFJS)
      .then((m) => { m.GlobalWorkerOptions.workerSrc = WORKER; return m; })
      .catch((e) => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Muat turun terus (tanpa buka dahulu). */
export function downloadBytes(bytes, mime, nama) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = el('a', { href: url, download: nama || 'fail' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const isImage = (mime) => /^image\/(jpeg|png|webp|gif)$/.test(mime);

/**
 * openFileViewer({ title, mime, data (base64) | bytes, nama })
 * Gambar: dipapar terus. PDF: semua halaman dilukis, nombor halaman + zoom. Lain-lain (HEIC dll): butang muat turun.
 */
export function openFileViewer({ title, mime, data, bytes, nama }) {
  const buf = bytes || b64ToBytes(data);
  const url = URL.createObjectURL(new Blob([buf], { type: mime }));
  const prevFocus = document.activeElement;
  let closed = false;
  let pdfDoc = null;

  const dl = el('button', { class: 'fv-btn primary', type: 'button' }, icon('download'), el('span', { class: 'lbl' }, 'Muat turun'));
  dl.addEventListener('click', () => downloadBytes(buf, mime, nama));
  const tab = el('button', { class: 'fv-btn', type: 'button', title: 'Buka dalam tab baharu', 'aria-label': 'Buka dalam tab baharu' }, icon('external-link'));
  tab.addEventListener('click', () => { const w = window.open(url, '_blank', 'noopener'); if (!w) downloadBytes(buf, mime, nama); });
  const closeBtn = el('button', { class: 'fv-btn', type: 'button', 'aria-label': 'Tutup' }, icon('x'), el('span', { class: 'lbl' }, 'Tutup'));
  const body = el('div', { class: 'fv-body', tabindex: '0' });
  const box = el('div', { class: 'fv', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'fv-head' }, icon(mime === 'application/pdf' ? 'file-text' : 'image'), el('h2', null, title), dl, isImage(mime) || mime === 'application/pdf' ? tab : null, closeBtn),
    body);
  const backdrop = el('div', { class: 'fv-backdrop' }, box);

  function close() {
    if (closed) return;
    closed = true;
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (!document.querySelector('.modal-backdrop')) document.body.classList.remove('modal-open');
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (pdfDoc) pdfDoc.destroy().catch(() => {});
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.classList.add('modal-open');
  document.body.append(backdrop);
  closeBtn.focus();

  if (isImage(mime)) {
    body.classList.add('img');
    body.append(el('img', { src: url, alt: title }));
  } else if (mime === 'application/pdf') {
    renderPdf();
  } else {
    body.append(el('div', { class: 'fv-msg' }, 'Format ini (contoh HEIC) tak boleh dipapar dalam pelayar. Tekan Muat turun.'));
  }
  return { close };

  async function renderPdf() {
    const pages = el('div', { class: 'fv-pages' });
    const msg = el('div', { class: 'fv-msg' }, 'Memuatkan sijil...');
    const pageLbl = el('span', { class: 'num' }, '1 / 1');
    const zoomOut = el('button', { type: 'button', 'aria-label': 'Kecilkan' }, icon('minus'));
    const zoomIn = el('button', { type: 'button', 'aria-label': 'Besarkan' }, icon('plus'));
    const pill = el('div', { class: 'fv-pill', hidden: true }, el('span', null, 'Halaman'), pageLbl, el('span', { class: 'sep' }), zoomOut, zoomIn);
    body.append(msg, pages);
    box.append(pill);
    let zoom = 1;
    let token = 0;
    try {
      const pdfjs = await loadPdfjs();
      // pdf.js ambil alih buffer: beri salinan supaya Muat turun masih ada data asal
      pdfDoc = await pdfjs.getDocument({ data: buf.slice(), isEvalSupported: false, standardFontDataUrl: FONTS }).promise;
      if (closed) { pdfDoc.destroy(); return; }
      msg.remove();
      pill.hidden = false;
      const draw = async () => {
        const my = ++token;
        const w = Math.max(240, body.clientWidth - 32);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let i = 1; i <= pdfDoc.numPages; i++) {
          if (closed || my !== token) return;
          const page = await pdfDoc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (w / base.width) * zoom });
          const c = el('canvas', { 'aria-label': `Halaman ${i}` });
          c.width = Math.floor(vp.width * dpr);
          c.height = Math.floor(vp.height * dpr);
          c.style.width = Math.floor(vp.width) + 'px';
          c.style.height = Math.floor(vp.height) + 'px';
          await page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
          if (i === 1) clear(pages).append(c); else pages.append(c);
        }
        syncPage();
      };
      const syncPage = () => {
        const cs = [...pages.children];
        const top = body.scrollTop + 40;
        let n = 1;
        cs.forEach((c, i) => { if (c.offsetTop <= top) n = i + 1; });
        clear(pageLbl).append(`${n} / ${pdfDoc.numPages}`);
      };
      body.addEventListener('scroll', syncPage, { passive: true });
      zoomIn.addEventListener('click', () => { zoom = Math.min(3, zoom + 0.25); draw(); });
      zoomOut.addEventListener('click', () => { zoom = Math.max(0.5, zoom - 0.25); draw(); });
      await draw();
    } catch (e) {
      if (closed) return;
      clear(msg).append('Sijil tak dapat dipapar di sini. Tekan Muat turun untuk buka.');
      if (!msg.isConnected) body.prepend(msg);
      console.error('pdf.js', e);
    }
  }
}

/** Ambil fail dari API modul, kemudian papar. call = (action, payload) => Promise<{mime,nama,data}>. */
export async function viewRemoteFile(call, payload, title) {
  try {
    const f = await call('getFile', payload);
    return openFileViewer({ title, mime: f.mime, data: f.data, nama: f.nama });
  } catch (e) {
    if (e.status !== 401) toast(e.message, 'danger');
    return null;
  }
}

/** Muat turun terus tanpa buka. */
export async function downloadRemoteFile(call, payload) {
  try {
    const f = await call('getFile', payload);
    downloadBytes(b64ToBytes(f.data), f.mime, f.nama);
  } catch (e) {
    if (e.status !== 401) toast(e.message, 'danger');
  }
}
