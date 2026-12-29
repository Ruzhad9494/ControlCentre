// pdf.js - F-95 / DBD modul 7: PDF A4 landscape ikut susunan borang kertas, dijana dalam browser dari rekod yang dikunci.
// Main substation > satu muka setiap station > transformer (2 semuka) > laluan kabel, fire alarm, inspection summary > lampiran.
// Pilihan dipilih = tebal dalam kotak. Sel yang tak diukur = kelabu berpangkah. Tiada garisan melintang pada status.
import { loadJsPdf, logoDataUrl } from '/shared/lib/pdfreport.js';
import { formatDate } from '/shared/lib/format.js';
import { downloadBytes } from '/shared/ui/fileviewer.js';
import { buatKatalog } from './fields.js';
import { jalurOil, KOD_LABEL } from './rules.js';
import { namaFoto } from './list.js';

const M = 10;                         // margin
const BAWAH = 24;                     // ruang footer
const HITAM = [20, 26, 40], KELABU = [214, 219, 227], KEPALA = [226, 233, 244], MERAH = [255, 232, 233];
const latin = (s) => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '?');

export async function muatTurunPdf(app, r) {
  const { bytes, nama } = await binaPdf(app, r);
  downloadBytes(bytes, 'application/pdf', nama);
}

export async function binaPdf(app, r) {
  const [J, logo] = await Promise.all([loadJsPdf(), logoDataUrl()]);
  const doc = new J({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const c = r.config, by = Object.fromEntries(buatKatalog(c).map((f) => [f.key, f]));
  const tanda = new Set(r.tanda.map((t) => t.key));
  let y = 0;

  function muka(bahagian, baharu = true) {
    if (baharu) doc.addPage();
    if (logo) doc.addImage(logo, 'PNG', M, 6, 13, 12);
    doc.setTextColor(...HITAM);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text('ELECTRICAL CHARGEMAN ROUTINE WEEKLY CHECKLIST', W / 2, 11, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(latin([r.plant.nama || r.plant_code, r.plant.kapasiti].filter(Boolean).join(' - ')), W / 2, 16, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.text(latin(bahagian), W - M, 11, { align: 'right' });
    doc.setDrawColor(...HITAM); doc.setLineWidth(0.4); doc.line(M, 20, W - M, 20);
    y = 24;
  }
  function tajuk(t) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...HITAM); doc.text(latin(t), M, y + 2.5); y += 4; }

  /** Sel untuk satu medan. */
  function sel(key) {
    const f = by[key];
    if (!f) return { content: '', pangkah: true, styles: { fillColor: KELABU } };
    const d = r.data[key] || {}, styles = tanda.has(key) ? { fillColor: MERAH } : {};
    if (f.spare) return { content: 'Spare', styles: { fillColor: KELABU, textColor: [110, 118, 132], halign: 'center' } };
    if (d.x) return { content: 'Tak diambil *', styles: { ...styles, fontStyle: 'italic', halign: 'center' } };
    if (f.jenis === 'pilih') return selPilih(f.pilihan, d.v, styles);
    return { content: d.v === undefined ? '' : String(d.v), styles: { ...styles, halign: 'center', fontStyle: 'bold' } };
  }
  /** Sel pilihan dilukis sendiri, jadi lebar minimum mesti diberi (teks terpanjang + kotak). */
  function selPilih(pilihan, v, styles = {}) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.6);
    return { content: '', pilihan, v, styles: { ...styles, minCellHeight: pilihan.length * 3.7 + 1.2, minCellWidth: Math.max(...pilihan.map((p) => doc.getTextWidth(latin(p)))) + 3 } };
  }
  const nota = (key) => latin(r.data[key]?.c || '');

  function jadual(head, body, opt = {}) {
    doc.autoTable({
      head: Array.isArray(head[0]) ? head : [head], body, startY: y, theme: 'grid', margin: { left: opt.x ?? M, right: M, top: 24, bottom: BAWAH }, tableWidth: opt.w ?? W - 2 * M,
      styles: { font: 'helvetica', fontSize: opt.font ?? 7.2, cellPadding: 0.9, lineColor: [90, 98, 112], lineWidth: 0.15, textColor: HITAM, valign: 'middle', overflow: 'linebreak' },
      headStyles: { fillColor: KEPALA, textColor: HITAM, fontStyle: 'bold', halign: 'center', fontSize: opt.font ?? 7.2 }, columnStyles: opt.kolum || {}, rowPageBreak: 'avoid',
      didDrawCell: (h) => lukisSel(h.cell),
      didDrawPage: (h) => { if (h.pageNumber > 1 && opt.bahagian) { const s = y; muka(opt.bahagian, false); y = s; } },
    });
    y = doc.lastAutoTable.finalY + (opt.jarak ?? 3);
  }
  function lukisSel(cell) {
    const q = cell.raw;
    if (!q || typeof q !== 'object') return;
    if (q.pangkah) { doc.setDrawColor(150, 158, 172); doc.setLineWidth(0.15); doc.line(cell.x, cell.y, cell.x + cell.width, cell.y + cell.height); doc.line(cell.x + cell.width, cell.y, cell.x, cell.y + cell.height); }
    if (!q.pilihan) return;
    const n = q.pilihan.length, cx = cell.x + cell.width / 2, awal = cell.y + (cell.height - n * 3.7) / 2;
    q.pilihan.forEach((p, i) => {
      const dipilih = q.v === p, ty = awal + i * 3.7 + 2.7;
      doc.setFont('helvetica', dipilih ? 'bold' : 'normal'); doc.setFontSize(6.6);
      doc.setTextColor(...(dipilih ? HITAM : [140, 147, 160]));
      doc.text(latin(p), cx, ty, { align: 'center' });
      if (dipilih) { const w = doc.getTextWidth(latin(p)) + 1.8; doc.setDrawColor(...HITAM); doc.setLineWidth(0.3); doc.rect(cx - w / 2, ty - 2.55, w, 3.4); }
    });
    doc.setTextColor(...HITAM);
  }

  // ---------------------------------------------------------------- muka 1: main substation
  muka('Main Substation', false);
  tajuk(c.switchgear.tajuk);
  jadual([
    [{ content: 'Feeder', rowSpan: 2 }, { content: 'Circuit Breaker Status', rowSpan: 2 }, { content: 'Panel Space Heater', rowSpan: 2 }, { content: 'Voltage Ind.', rowSpan: 2 }, { content: 'Protection Relay', rowSpan: 2, colSpan: 2 }, { content: 'Voltage (kV)', colSpan: 3 }, { content: 'Current (A)', colSpan: 3 }, { content: 'Power (MW)', rowSpan: 2 }, { content: 'CB Counter', rowSpan: 2 }, { content: 'Spring Charge', rowSpan: 2 }, { content: 'All MCB On', rowSpan: 2 }],
    ['R-Y', 'Y-B', 'B-R', 'R', 'Y', 'B'],
  ], c.switchgear.feeder.flatMap((f) => {
    const p = `swg.${f.id}.`, n = Math.max(f.relay.length, 1), S = (k) => ({ ...sel(p + k), rowSpan: n });
    const relay = (i) => (f.relay[i] ? [latin(f.relay[i]), sel(p + 'relay.' + f.relay[i])] : ['-', '-']);
    const baris = [[{ content: latin(f.label), rowSpan: n, styles: { fontStyle: 'bold' } }, S('cb'), S('heater'), S('vind'), ...relay(0), ...['v_ry', 'v_yb', 'v_br', 'i_r', 'i_y', 'i_b', 'mw', 'counter', 'spring', 'mcb'].map(S)]];
    for (let i = 1; i < n; i++) baris.push(relay(i));
    return baris;
  }), { kolum: { 0: { cellWidth: 40 } } });
  tajuk(c.charger.tajuk);
  const cas = ['chg.ac', ...Array.from({ length: c.charger.bilangan }, (_, i) => [`chg.${i + 1}.v`, `chg.${i + 1}.a`]).flat(), 'chg.mcb', 'chg.mode', 'chg.led', 'chg.batt'];
  const kepala = (keys) => keys.map((k) => latin(by[k].label + (by[k].unit && !by[k].oil ? ` (${by[k].unit})` : '')));
  jadual(kepala(cas), [cas.map(sel)]);
  tajuk('General Inspection');
  const tengah = Math.ceil(c.am.length / 2), am = (i) => (c.am[i] ? [String(i + 1), latin(c.am[i][1]), sel('am.' + c.am[i][0]), nota('am.' + c.am[i][0])] : ['', '', '', '']);
  jadual(['No', 'Item', 'Status', 'Comment', 'No', 'Item', 'Status', 'Comment'], Array.from({ length: tengah }, (_, i) => [...am(i), ...am(i + tengah)]),
    { kolum: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 48 }, 2: { cellWidth: 20 }, 4: { cellWidth: 8, halign: 'center' }, 5: { cellWidth: 48 }, 6: { cellWidth: 20 } }, bahagian: 'Main Substation' });

  // ---------------------------------------------------------------- satu muka setiap station
  for (const st of c.station) {
    const b = `stn.${st.id}.`, nm = st.label + (st.model ? ` - ${st.model}` : '');
    muka(nm);
    tajuk('MV Room - RMU');
    jadual(['RMU', 'CB Status', 'Disconnector', 'E/Switch', 'Voltage Ind.', 'Current (A)', 'Abnormality'], st.rmu.map((g) => [{ content: latin(g.label), styles: { fontStyle: 'bold' } }, ...['cb', 'ds', 'es', 'vind', 'amp'].map((k) => sel(`${b}rmu.${g.id}.${k}`)), nota(`${b}rmu.${g.id}.nota`)]), { kolum: { 0: { cellWidth: 34 }, 6: { cellWidth: 90 } }, jarak: 2 });
    const mv = ['sf6', 'sf6_bar', 'relay', 'mvroom'].map((k) => b + k);
    jadual(kepala(mv), [mv.map(sel)]);
    tajuk('LV Room - Main Switchboard');
    const lv = ['acb', 'trip', 'amp', 'spring', 'mcb', 'time', 'irr', 'kw', 'spd'];
    jadual(['Panel', ...kepala(lv.map((k) => `${b}lv.${st.panel[0].id}.${k}`))], st.panel.map((p) => [{ content: latin(p.label), styles: { fontStyle: 'bold' } }, ...lv.map((k) => sel(`${b}lv.${p.id}.${k}`))]), { kolum: { 0: { cellWidth: 34 } }, jarak: 2 });
    for (const p of st.panel.filter((x) => x.mccb.bilangan)) {
      const ids = Array.from({ length: p.mccb.bilangan }, (_, i) => p.mccb.awalan + (i + 1));
      const lebar = Math.min(17, ids.length);
      for (let i = 0; i < ids.length; i += lebar) {
        const k = ids.slice(i, i + lebar);
        const w = (W - 2 * M - 24) / lebar;
        jadual(['Inverter MCCB', ...k], [[{ content: latin(p.label), styles: { fontStyle: 'bold' } }, ...k.map((id) => sel(`${b}lv.${p.id}.mccb.${id}`))]], { font: 6.4, jarak: 2, w: 24 + w * k.length, kolum: Object.fromEntries([[0, { cellWidth: 24 }], ...k.map((_, j) => [j + 1, { cellWidth: w }])]), bahagian: nm });
      }
    }
  }

  // ---------------------------------------------------------------- transformer: dua semuka
  for (let i = 0; i < c.station.length; i += 2) {
    muka('Transformer');
    for (const st of c.station.slice(i, i + 2)) {
      const b = `stn.${st.id}.tx.`;
      tajuk(`${st.label} - Transformer${st.tx?.kva ? ` ${st.tx.kva} kVA` : ''}`);
      const atas = y, lebar = W - 2 * M - 72;
      jadual(['Time', 'Weather', 'Oil Temp. semasa / maks (\u00B0C)', 'Oil Level', 'Silica gel', 'Tap Position'], [[sel(b + 'time'), sel(b + 'cuaca'),
        { ...sel(b + 'temp'), content: [b + 'temp', b + 'temp_max'].map((k) => r.data[k]?.v ?? '-').join(' / ') }, sel(b + 'level'), sel(b + 'silica'), sel(b + 'tap')]], { w: lebar, jarak: 0 });
      jadual(['Breather', 'Buchholz', 'Cable Box', 'Sign Of Leaks'], [['breather', 'buchholz', 'cablebox', 'leak'].map((k) => sel(b + k))], { w: lebar, jarak: 0 });
      jadual(['Abnormality'], [[{ content: nota(b + 'nota'), styles: { minCellHeight: 14 } }]], { w: lebar, jarak: 0 });
      grafOil(st, M + lebar + 6, atas, 66, 52);
      y = Math.max(y, atas + 56) + 6;
    }
  }
  function grafOil(st, x, ya, w, h) {
    const b = `stn.${st.id}.tx.`, T = r.data[b + 'temp']?.v, L = r.data[b + 'level']?.v;
    const px = x + 8, py = ya + 4, pw = w - 10, ph = h - 13, X = (t) => px + (Math.min(Math.max(t, 0), 100) / 100) * pw, Y = (v) => py + ph - (v / 10) * ph;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6); doc.setTextColor(...HITAM);
    const j0 = jalurOil(c, 0), j1 = jalurOil(c, 100);
    if (j0) { doc.setFillColor(214, 236, 221); doc.lines([[pw, Y(j1.min) - Y(j0.min)], [0, Y(j1.max) - Y(j1.min)], [-pw, Y(j0.max) - Y(j1.max)]], px, Y(j0.min), [1, 1], 'F', true); }
    doc.setLineWidth(0.1); doc.setDrawColor(190, 197, 208);
    for (let v = 0; v <= 10; v += 2) { doc.line(px, Y(v), px + pw, Y(v)); doc.text(String(v), px - 1.5, Y(v) + 1, { align: 'right' }); }
    for (let t = 0; t <= 100; t += 20) { doc.line(X(t), py, X(t), py + ph); doc.text(String(t), X(t), py + ph + 3, { align: 'center' }); }
    doc.setLineWidth(0.25); doc.setDrawColor(...HITAM); doc.rect(px, py, pw, ph);
    if (typeof T === 'number' && typeof L === 'number') { doc.setFillColor(11, 79, 230); doc.circle(X(T), Y(L), 1.1, 'F'); }
    doc.text('Oil temperature (\u00B0C)', px + pw / 2, py + ph + 6, { align: 'center' });
    doc.text('Oil level' + (j0 && !j0.aktif ? ' - jalur anggaran' : ''), px, py - 1);
  }

  // ---------------------------------------------------------------- laluan kabel, fire alarm, inspection summary
  const akhir = 'Cable Route, Fire Alarm & Summary';
  muka(akhir);
  tajuk('Cable Route: ' + c.laluan_kabel.label);
  jadual(c.laluan_kabel.item.map((a) => latin(a[1])), [c.laluan_kabel.item.map((a) => sel('kabel.' + a[0]))]);
  tajuk('Fire Alarm Panel');
  const fap = Object.keys(by).filter((k) => k.startsWith('fap.'));
  jadual(kepala(fap), [fap.map(sel)]);
  tajuk('Inspection Summary');
  const isu = r.isu.length ? r.isu.map((i, n) => [String(n + 1), selPilih(['New', 'Existing'], i.jenis), latin(i.butiran + (i.catatan ? `\nMinggu ini: ${i.catatan}` : '')), i.criticality, i.status, i.issue_id]) : [['-', '-', 'Tiada isu', '-', '-', '-']];
  jadual(['No', 'New / Existing', 'Issue', 'Criticality', 'Status', 'ID'], isu, { kolum: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 22 }, 3: { cellWidth: 20, halign: 'center' }, 4: { cellWidth: 26, halign: 'center' }, 5: { cellWidth: 38, halign: 'center' } }, bahagian: akhir });

  // ---------------------------------------------------------------- lampiran
  if (r.tanda.length) {
    muka('Lampiran: catatan');
    jadual(['No', 'Medan', 'Jenis', 'Nilai', 'Had / lepas', 'Catatan'], r.tanda.map((t, i) => [String(i + 1), latin(t.label), KOD_LABEL[t.kod], latin(t.nilai || '-'), latin(t.had || '-'), latin(t.catatan)]),
      { font: 8, kolum: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 88 }, 2: { cellWidth: 28 }, 3: { cellWidth: 20 }, 4: { cellWidth: 36 } }, bahagian: 'Lampiran: catatan' });
  }
  const gambar = [];
  for (const f of r.foto) {
    try { gambar.push({ nama: namaFoto(r, f), url: 'data:image/jpeg;base64,' + (await app.call('getFile', { photo_id: f.photo_id })).data }); } catch { gambar.push({ nama: namaFoto(r, f) + ' (gambar gagal dimuat)' }); }
  }
  const gw = (W - 2 * M - 12) / 3, gh = (H - 24 - BAWAH - 10) / 2;
  gambar.forEach((g, i) => {
    if (i % 6 === 0) muka('Lampiran: gambar');
    const x = M + (i % 3) * (gw + 6), ya = 24 + Math.floor((i % 6) / 3) * (gh + 6), ih = gh - 6;
    doc.setDrawColor(190, 197, 208); doc.setLineWidth(0.2); doc.rect(x, ya, gw, ih);
    if (g.url) { const p = doc.getImageProperties(g.url), s = Math.min((gw - 1) / p.width, (ih - 1) / p.height); doc.addImage(g.url, 'JPEG', x + (gw - p.width * s) / 2, ya + (ih - p.height * s) / 2, p.width * s, p.height * s); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...HITAM);
    doc.text(doc.splitTextToSize(latin(g.nama), gw)[0], x, ya + ih + 3.5);
  });

  // ---------------------------------------------------------------- footer semua muka
  const n = doc.internal.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const fy = H - 18, L = [[`Week: ${r.minggu}`, 26], [`Date: ${formatDate(r.tarikh)}`, 42], [`Chargeman In-Charge: ${latin(r.pic)}`, 98], [`Witnessed By: ${latin(r.saksi || '-')}`, 81], [`Page ${i} of ${n}`, 30]];
    doc.setDrawColor(...HITAM); doc.setLineWidth(0.2); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...HITAM);
    let x = M;
    for (const [t, w] of L) { doc.rect(x, fy, w, 7); doc.text(doc.splitTextToSize(t, w - 3)[0], x + 1.5, fy + 4.6); x += w; }
    doc.setFontSize(6.5); doc.setTextColor(120, 128, 142);
    doc.text(`${r.checklist_id} | versi ${r.papar_versi}${r.papar_versi !== r.versi ? ` (versi semasa: ${r.versi})` : ''}`, M, H - 7.5);
    if (r.tanda.some((t) => t.kod === 'TAK_DIAMBIL')) doc.text('* Bacaan tak dapat diambil. Sebab dalam lampiran.', W / 2, H - 7.5, { align: 'center' });
    doc.text('\u00A9 Copyright by Voltake Core', W - M, H - 7.5, { align: 'right' });
  }
  return { bytes: new Uint8Array(doc.output('arraybuffer')), nama: `Checklist_${r.plant_code}_${r.tahun}-W${String(r.minggu).padStart(2, '0')}_v${r.papar_versi}.pdf`, muka: n };
}
