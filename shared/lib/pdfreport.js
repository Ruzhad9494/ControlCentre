// shared/lib/pdfreport.js - kepala & kaki laporan PDF rasmi untuk semua modul (satu rupa).
// Kepala: logo Voltake + tajuk biru jenama + baris maklumat. Kaki setiap halaman: "© Copyright by Voltake Core",
// nama laporan dan "Halaman i / n". jsPDF + autotable dihos sendiri (/shared/vendor), dimuat bila diperlukan.

const VENDOR = ['/shared/vendor/jspdf.umd.min.js', '/shared/vendor/jspdf.plugin.autotable.min.js'];
export const PDF_BLUE = [11, 79, 230];     // --primary #0B4FE6
export const PDF_INK = [15, 27, 51];       // --ink
export const PDF_MUTED = [90, 105, 130];
export const PDF_TABLE = {
  theme: 'striped',
  headStyles: { fillColor: PDF_BLUE, textColor: 255, fontStyle: 'bold' },
  alternateRowStyles: { fillColor: [244, 247, 252] },
  styles: { fontSize: 9, cellPadding: 2.6, textColor: [40, 48, 66], lineColor: [215, 222, 232] },
};

let loading = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Gagal memuat pustaka PDF. Semak sambungan dan cuba lagi.'));
    document.head.append(s);
  });
}

export function loadJsPdf() {
  if (!loading) {
    loading = (async () => {
      if (!(window.jspdf && window.jspdf.jsPDF)) for (const src of VENDOR) await loadScript(src);
      const J = window.jspdf && window.jspdf.jsPDF;
      if (!J || typeof new J().autoTable !== 'function') throw new Error('Pustaka PDF tidak lengkap.');
      return J;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

let logoP = null;
export function logoDataUrl() {
  if (!logoP) {
    logoP = fetch('/shared/ui/report-logo.png')
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b ? new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => res(null); f.readAsDataURL(b); }) : null))
      .catch(() => null);
  }
  return logoP;
}

/** jsPDF baharu + logo sedia. Pulang { doc, logo }. */
export async function newReport(opts = {}) {
  const [J, logo] = await Promise.all([loadJsPdf(), logoDataUrl()]);
  return { doc: new J({ unit: 'mm', format: 'a4', ...opts }), logo };
}

/**
 * Kepala laporan pada halaman semasa. lines: baris maklumat kecil di bawah tajuk.
 * Pulang Y untuk kandungan seterusnya.
 */
export function brandHeader(doc, logo, { title, lines = [], x = 14, y = 10 }) {
  const W = doc.internal.pageSize.getWidth();
  const tx = logo ? x + 19 : x;
  if (logo) doc.addImage(logo, 'PNG', x, y, 15, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...PDF_BLUE);
  doc.text(title, tx, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...PDF_MUTED);
  doc.text('Voltake Energy Services', tx, y + 11.5);
  let yy = y + 20;
  doc.setDrawColor(...PDF_BLUE);
  doc.setLineWidth(0.6);
  doc.line(x, y + 16, W - x, y + 16);
  doc.setFontSize(10);
  doc.setTextColor(...PDF_INK);
  for (const l of lines.filter(Boolean)) {
    const wrapped = doc.splitTextToSize(String(l), W - 2 * x);
    doc.text(wrapped, x, yy + 2);
    yy += 5.2 * wrapped.length;
  }
  return yy + 2;
}

/** Kaki pada SEMUA halaman (panggil sebelum save). */
export function brandFooters(doc, name) {
  const n = doc.internal.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    doc.setDrawColor(215, 222, 232);
    doc.setLineWidth(0.3);
    doc.line(10, H - 10, W - 10, H - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(130, 140, 160);
    doc.text('© Copyright by Voltake Core', 10, H - 6);
    if (name) doc.text(name, W / 2, H - 6, { align: 'center' });
    doc.text(`Halaman ${i} / ${n}`, W - 10, H - 6, { align: 'right' });
  }
}

/** autoTable dengan margin bawah untuk kaki. */
export function table(doc, opts) {
  doc.autoTable({ ...PDF_TABLE, ...opts, margin: { bottom: 16, ...(opts.margin || {}) },
    headStyles: { ...PDF_TABLE.headStyles, ...(opts.headStyles || {}) }, styles: { ...PDF_TABLE.styles, ...(opts.styles || {}) } });
  return doc.lastAutoTable.finalY;
}
