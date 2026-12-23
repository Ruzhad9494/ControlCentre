// gambar.js - fail (gambar / PDF) -> gambar dalam pelayar. Dikongsi oleh alat potong (potong.js) dan pratonton Senarai Kerja.
import { el } from '/shared/lib/escape.js';
import { inkBox } from '/compliance-track/laras.js';

const PDF_PX = 2400;               // sisi panjang halaman PDF yang dilukis: masih tajam selepas dipotong

let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('/shared/vendor/pdfjs/pdf.min.mjs')
      .then((m) => { m.GlobalWorkerOptions.workerSrc = '/shared/vendor/pdfjs/pdf.worker.min.mjs'; return m; })
      .catch((e) => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}

export const canvasBlob = (c) => new Promise((resolve, reject) => { c.toBlob((b) => (b ? resolve(b) : reject(new Error('Gambar tidak dapat disediakan'))), 'image/jpeg', 0.92); });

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

/** Buka PDF. Pulang { n: bilangan muka, page(i): kanvas tanpa margin putih, close() }. */
export async function openPdf(bytes) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, standardFontDataUrl: '/shared/vendor/pdfjs/standard_fonts/' }).promise;
  return {
    n: doc.numPages,
    async page(i) {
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
      return trimWhite(c);
    },
    close() { doc.destroy().catch(() => {}); },
  };
}

async function pdfToBlobs(bytes, maxPages) {
  const pdf = await openPdf(bytes);
  try {
    const out = [];
    for (let i = 1; i <= Math.min(maxPages, pdf.n); i++) out.push(await canvasBlob(await pdf.page(i)));
    return Object.assign(out, { muka: pdf.n });
  } finally {
    pdf.close();
  }
}

export function blobToImage(blob, urls) {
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

/** Fail dari getFile { mime, data(base64) } -> [<img>] (+ .muka: bilangan muka fail asal). PDF dilukis (hingga maxPages). urls: blob URL untuk dibebaskan. */
export async function fileToImages(f, urls, maxPages = 1) {
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  const blobs = f.mime === 'application/pdf' ? await pdfToBlobs(bytes, maxPages) : [new Blob([bytes], { type: f.mime })];
  return Object.assign(await Promise.all(blobs.map((b) => blobToImage(b, urls))), { muka: blobs.muka || 1 });
}
