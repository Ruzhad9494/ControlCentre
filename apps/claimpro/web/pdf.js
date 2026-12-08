// Laporan PDF ClaimPro untuk dihantar kepada pengurusan atasan.
// Format DITIRU dari sistem lama (voltake-energy/claimpro index.html: exportAdminPDF / exportSingleAdminPDF):
//   tajuk biru "Laporan Terperinci Tuntutan Pekerja" (16pt, RGB 17,141,255), "Nama Pekerja", "Tarikh Janaan",
//   "Jumlah Kasar: RM x  |  Dibayar: RM y  |  Baki: RM z", jadual striped kepala biru
//   [ID / Tarikh, Tujuan / Kategori, Kasar, Dibayar, Baki, Status], satu muka surat setiap staf,
//   nama fail Laporan_Terperinci_HR_<YYYY-MM-DD>.pdf / Laporan_<Nama>_<YYYY-MM-DD>.pdf.
// Tambahan (diminta pemilik 20/11/2026): muka surat ringkasan di depan (ikut status, jenis, staf), gaya yang sama.
// Tarikh dipapar DD/MM/YYYY. Pustaka dihos sendiri (/shared/vendor), dimuat bila pengguna tekan PDF. TIADA emel staf.
// 08/12/2026: rupa diseragamkan dengan modul lain (logo rasmi, tajuk biru jenama, kaki "© Copyright by Voltake Core"
// + nombor halaman) melalui /shared/lib/pdfreport.js. Kandungan & lajur kekal ikut format lama.
import { formatDate } from '/shared/lib/format.js';
import { newReport, brandHeader, brandFooters, table, loadJsPdf } from '/shared/lib/pdfreport.js';
import { buildXlsx, XLSX_MIME } from '/shared/lib/xlsx.js';

export { loadJsPdf };

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Jumlah dibayar setiap tuntutan: diterima staf (Dibayar) atau bayaran direkod syarikat. Ditolak tak dikira. */
export function amounts(c) {
  if (c.status === 'Ditolak') return { kasar: c.amaun_rm, dibayar: 0, baki: 0, kira: false };
  const dibayar = c.status === 'Dibayar' ? Number(c.received_amount_rm ?? c.amaun_rm) : Number(c.bayar_jumlah_rm || 0);
  return { kasar: c.amaun_rm, dibayar: round2(dibayar), baki: round2(Math.max(0, c.amaun_rm - dibayar)), kira: true };
}

/** Ringkasan ikut staf (sistem lama: getGroupedData). */
export function groupByStaff(claims) {
  const map = new Map();
  for (const c of claims) {
    const key = `${c.staff_id}|${c.staff_name}`;
    if (!map.has(key)) map.set(key, { staff_id: c.staff_id, staff_name: c.staff_name, department: c.department, tuntutan: [], bilangan: 0, kasar: 0, dibayar: 0, baki: 0 });
    const g = map.get(key);
    const a = amounts(c);
    g.tuntutan.push(c);
    if (a.kira) { g.bilangan++; g.kasar = round2(g.kasar + a.kasar); g.dibayar = round2(g.dibayar + a.dibayar); g.baki = round2(g.baki + a.baki); }
  }
  return [...map.values()].sort((a, b) => b.kasar - a.kasar || a.staff_name.localeCompare(b.staff_name));
}

function totals(claims) {
  return claims.reduce((t, c) => {
    const a = amounts(c);
    if (a.kira) { t.bilangan++; t.kasar = round2(t.kasar + a.kasar); t.dibayar = round2(t.dibayar + a.dibayar); t.baki = round2(t.baki + a.baki); }
    return t;
  }, { bilangan: 0, kasar: 0, dibayar: 0, baki: 0 });
}

const RM = (n) => 'RM ' + Number(n || 0).toFixed(2);   // sistem lama: "RM " + toFixed(2)
const stamp = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const RIGHT = (...cols) => Object.fromEntries(cols.map((c) => [c, { halign: 'right' }]));
const byDateDesc = (a, b) => String(b.tarikh).localeCompare(String(a.tarikh)) || String(b.claim_id).localeCompare(String(a.claim_id));

/** Satu muka surat staf, kandungan sama seperti exportAdminPDF lama. */
function staffPage(doc, logo, g) {
  const y = brandHeader(doc, logo, { title: 'Laporan Terperinci Tuntutan Pekerja', lines: [
    `Nama Pekerja: ${g.staff_name}${g.staff_id ? ' (' + g.staff_id + ')' : ''}${g.department ? '  ·  ' + g.department : ''}`,
    `Tarikh Janaan: ${formatDate(new Date())}`,
    `Jumlah Kasar: ${RM(g.kasar)}  |  Dibayar: ${RM(g.dibayar)}  |  Baki: ${RM(g.baki)}`] });
  table(doc, {
    startY: y,
    head: [['ID / Tarikh', 'Tujuan / Kategori', 'Kasar', 'Dibayar', 'Baki', 'Status']],
    body: [...g.tuntutan].sort(byDateDesc).map((c) => {
      const a = amounts(c);
      return [`${c.claim_id}\n${formatDate(c.tarikh)}`, c.keterangan || c.jenis, RM(a.kasar), RM(a.dibayar), RM(a.baki), c.status];
    }),
    columnStyles: { ...RIGHT(2, 3, 4), 5: { halign: 'center' } },
  });
}

/**
 * Laporan penuh: muka surat ringkasan + satu muka surat setiap staf (sistem lama: exportAdminPDF).
 * opts: { claims, tempoh, penapis: [teks], oleh, terpotong }
 */
export async function exportReportPdf({ claims, tempoh, penapis = [], oleh, terpotong }) {
  const { doc, logo } = await newReport();
  const groups = groupByStaff(claims);
  const t = totals(claims);
  let y = brandHeader(doc, logo, { title: 'Laporan Tuntutan Pekerja', lines: [
    `Tempoh (tarikh perbelanjaan): ${tempoh}`,
    `Tarikh Janaan: ${formatDate(new Date())}   Disediakan oleh: ${oleh}`,
    `Bilangan: ${t.bilangan}  |  Jumlah Kasar: ${RM(t.kasar)}  |  Dibayar: ${RM(t.dibayar)}  |  Baki: ${RM(t.baki)}`,
    penapis.length ? `Penapis: ${penapis.join(', ')}` : '',
    terpotong ? 'Nota: lebih 2,000 tuntutan; hanya 2,000 pertama dimasukkan.' : ''] });
  const byStatus = {};
  const byJenis = {};
  claims.forEach((c) => {
    (byStatus[c.status] ||= { n: 0, rm: 0 }).n++;
    byStatus[c.status].rm = round2(byStatus[c.status].rm + c.amaun_rm);
    if (c.status === 'Ditolak') return;
    (byJenis[c.jenis] ||= { n: 0, rm: 0 }).n++;
    byJenis[c.jenis].rm = round2(byJenis[c.jenis].rm + c.amaun_rm);
  });
  y = table(doc, { startY: y, head: [['Status', 'Bilangan', 'Jumlah']], tableWidth: 110, columnStyles: RIGHT(1, 2),
    body: ['Dihantar', 'Lulus', 'Dibayar', 'Ditolak'].filter((s) => byStatus[s]).map((s) => [s + (s === 'Ditolak' ? ' (tidak dikira)' : ''), byStatus[s].n, RM(byStatus[s].rm)]) });
  y = table(doc, { startY: y + 6, head: [['Jenis tuntutan', 'Bilangan', 'Jumlah']], tableWidth: 110, columnStyles: RIGHT(1, 2),
    body: Object.entries(byJenis).sort((a, b) => b[1].rm - a[1].rm).map(([j, v]) => [j, v.n, RM(v.rm)]) });
  table(doc, { startY: y + 6,
    head: [['Nama Pekerja', 'No. Pekerja', 'Department', 'Bil.', 'Kasar', 'Dibayar', 'Baki']],
    columnStyles: RIGHT(3, 4, 5, 6),
    body: groups.map((g) => [g.staff_name, g.staff_id || '-', g.department || '-', g.bilangan, RM(g.kasar), RM(g.dibayar), RM(g.baki)]) });
  for (const g of groups) { doc.addPage(); staffPage(doc, logo, g); }
  brandFooters(doc, 'Laporan Tuntutan Pekerja');
  doc.save(`Laporan_Terperinci_HR_${stamp()}.pdf`);
}

/** Satu staf sahaja (sistem lama: exportSingleAdminPDF). */
export async function exportStaffPdf({ claims }) {
  const g = groupByStaff(claims)[0];
  if (!g) throw new Error('Tiada tuntutan untuk staf ini.');
  const { doc, logo } = await newReport();
  staffPage(doc, logo, g);
  brandFooters(doc, 'Laporan Tuntutan Pekerja');
  doc.save(`Laporan_${String(g.staff_name).replace(/\s+/g, '_')}_${stamp()}.pdf`);
}

/** Semakan pukal bayaran (ikut "Semakan Pukal HR" sistem lama): satu baris setiap staf. groups dari groupByStaff. */
export async function exportPayPdf({ groups, tempoh, tab, oleh }) {
  const { doc, logo } = await newReport();
  const t = groups.reduce((a, g) => ({ n: a.n + g.bilangan, k: round2(a.k + g.kasar), d: round2(a.d + g.dibayar), b: round2(a.b + g.baki) }), { n: 0, k: 0, d: 0, b: 0 });
  const y = brandHeader(doc, logo, { title: 'Semakan Pukal Bayaran Tuntutan', lines: [
    `Tempoh (tarikh perbelanjaan): ${tempoh}   ·   Paparan: ${tab}`,
    `Tarikh Janaan: ${formatDate(new Date())}   Disediakan oleh: ${oleh}`,
    `Staf: ${groups.length}  |  Tuntutan: ${t.n}  |  Kasar: ${RM(t.k)}  |  Dibayar: ${RM(t.d)}  |  Baki: ${RM(t.b)}`] });
  table(doc, { startY: y,
    head: [['Nama Pekerja', 'No. Pekerja', 'Bil.', 'Kasar', 'Dibayar', 'Baki', 'Status']],
    columnStyles: { ...RIGHT(2, 3, 4, 5), 6: { halign: 'center' } },
    body: groups.map((g) => [g.staff_name, g.staff_id || '-', g.bilangan, RM(g.kasar), RM(g.dibayar), RM(g.baki), payStatus(g).label]),
    foot: [['JUMLAH', '', t.n, RM(t.k), RM(t.d), RM(t.b), '']],
    footStyles: { fillColor: [230, 238, 252], textColor: [15, 27, 51], fontStyle: 'bold', halign: 'right' } });
  brandFooters(doc, 'Semakan Pukal Bayaran');
  doc.save(`Semakan_Pukal_Bayaran_${stamp()}.pdf`);
}

/** Status bayaran satu kumpulan/tuntutan: Selesai / Separa / Belum dibayar. */
export function payStatus({ dibayar, baki }) {
  if (baki <= 0.004) return { key: 'selesai', label: 'Selesai', kind: 'success' };
  if (dibayar > 0.004) return { key: 'separa', label: 'Separa', kind: 'warning' };
  return { key: 'belum', label: 'Belum dibayar', kind: 'danger' };
}

/** Excel laporan: sheet Tuntutan (satu baris setiap tuntutan) + sheet Ringkasan staf. */
export function reportXlsx(claims) {
  const groups = groupByStaff(claims);
  const rows = [...claims].sort(byDateDesc).map((c) => {
    const a = amounts(c);
    return [c.claim_id, formatDate(c.tarikh), c.staff_name, c.staff_id || '', c.department || '', c.jenis, c.keterangan || '', round2(a.kasar), round2(a.dibayar), round2(a.baki), c.status,
      c.approved_by_name || '', c.approved_at ? formatDate(c.approved_at) : '', c.bayar_tarikh ? formatDate(c.bayar_tarikh) : '', c.received_date ? formatDate(c.received_date) : '', c.sah_auto ? 'Ya' : '', c.beza_bayaran ? 'Ya' : ''];
  });
  return buildXlsx([
    { name: 'Tuntutan', columns: [['ID Tuntutan', 16], ['Tarikh', 11], ['Nama Pekerja', 24], ['No. Pekerja', 11], ['Department', 13], ['Jenis', 16], ['Keterangan', 36], ['Kasar (RM)', 12], ['Dibayar (RM)', 12], ['Baki (RM)', 12], ['Status', 10],
      ['Diluluskan oleh', 20], ['Tarikh lulus', 12], ['Tarikh bayar syarikat', 14], ['Tarikh terima staf', 14], ['Disahkan automatik', 12], ['Beza bayaran', 10]].map(([header, width]) => ({ header, width })), rows },
    { name: 'Ringkasan staf', columns: [['Nama Pekerja', 26], ['No. Pekerja', 12], ['Department', 14], ['Bil. tuntutan', 12], ['Kasar (RM)', 13], ['Dibayar (RM)', 13], ['Baki (RM)', 13]].map(([header, width]) => ({ header, width })),
      rows: groups.map((g) => [g.staff_name, g.staff_id || '', g.department || '', g.bilangan, g.kasar, g.dibayar, g.baki]) },
  ]);
}
export { XLSX_MIME };

/** CSV format sistem lama (exportAdminCSV / exportSingleAdminCSV): satu baris setiap tuntutan + baris JUMLAH KESELURUHAN setiap staf. */
export function oldFormatCsv(claims, { single = false } = {}) {
  const q = (v) => {
    let x = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(x)) x = "'" + x;        // elak formula injection dalam Excel
    return '"' + x.replace(/"/g, '""') + '"';
  };
  let out = 'Nama Pekerja,ID Tuntutan,Tarikh,Kategori/Tujuan,Kasar (RM),Dibayar (RM),Baki (RM),Status\n';
  for (const g of groupByStaff(claims)) {
    const rows = [...g.tuntutan].sort((a, b) => String(b.tarikh).localeCompare(String(a.tarikh)) || String(b.claim_id).localeCompare(String(a.claim_id)));
    for (const c of rows) {
      const a = amounts(c);
      out += [q(g.staff_name), q(c.claim_id), q(formatDate(c.tarikh)), q(c.keterangan || c.jenis), a.kasar.toFixed(2), a.dibayar.toFixed(2), a.baki.toFixed(2), q(c.status)].join(',') + '\n';
    }
    out += [q(g.staff_name), q('JUMLAH KESELURUHAN'), q(''), q(''), q(g.kasar.toFixed(2)), q(g.dibayar.toFixed(2)), q(g.baki.toFixed(2)), q('')].join(',') + '\n' + (single ? '' : '\n');
  }
  return out;
}
