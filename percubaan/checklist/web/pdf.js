// pdf.js - F-95 / DBD modul 7: PDF A4 landscape ikut susunan borang kertas, dijana dalam browser dari rekod yang dikunci.
// Muka 1 main substation, satu muka setiap station, transformer (2 semuka) dan graf, kemudian laluan kabel, fire alarm dan summary. Lampiran selepas itu.
// MCCB: status dipilih tebal dalam kotak (DBD 7), tiada garisan melintang. Sel yang tak diukur kelabu berpalang. Sel bertanda merah muda.
import { loadJsPdf, logoDataUrl } from '/shared/lib/pdfreport.js';
import { formatDate } from '/shared/lib/format.js';
import { downloadBytes } from '/shared/ui/fileviewer.js';
import { buatKatalog } from './fields.js';
import { dalamGraf } from './grafoil.js';
import { jalurOil, KOD_LABEL } from './rules.js';
import { namaFoto, susunFoto } from './list.js';

const M = 20;                         // margin kiri/kanan
const ATAS = 28;                      // mula kandungan
const BAWAH = 17;                     // ruang footer
const HITAM = [20, 26, 40], KELABU = [196, 201, 209], KEPALA = [208, 231, 252], MERAH = [255, 226, 228], LABEL = [238, 243, 249];
const SYARIKAT = { nama: 'VOLTAKE ENERGY SERVICES SDN BHD', baris: ['No.22 and 22-1, LORONG JAWI RIA 1, TAMAN JAWI RIA, 14200', 'PULAU PINANG', 'EMAIL: admin@voltake.com  PHONE: 04-582 4911'] };
const latin = (s) => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '?');
const besar = (s) => latin(s).toUpperCase();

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

  function muka(baharu = true) {
    if (baharu) doc.addPage();
    doc.setTextColor(...HITAM);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
    doc.text(['ELECTRICAL CHARGEMAN', 'ROUTINE WEEKLY CHECKLIST', besar([r.plant.nama || r.plant_code, r.plant.kapasiti].filter(Boolean).join(' - '))], M + 2, 10.5);
    doc.setFontSize(12); doc.text(SYARIKAT.nama, W - M - 22, 10.5, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8);
    doc.text(SYARIKAT.baris, W - M - 22 - 76.5, 14.2);
    doc.setDrawColor(150, 158, 172); doc.setLineWidth(0.6); doc.line(W - M - 20, 6, W - M - 20, 22);
    if (logo) doc.addImage(logo, 'PNG', W - M - 17.5, 5.5, 17.5, 16.2);
    y = ATAS;
  }
  const muat = (tinggi) => { if (y + tinggi > H - BAWAH) muka(); };
  function tajuk(t, saiz = 11) { doc.setFont('helvetica', 'bold'); doc.setFontSize(saiz); doc.setTextColor(...HITAM); doc.text(latin(t), M, y + 1.5); y += 3.6; }
  function kaki(...teks) {
    const t = teks.filter(Boolean);
    if (!t.length) return;
    doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5); doc.setTextColor(...HITAM);
    t.forEach((x, i) => doc.text(latin(x), M + 2 + i * 95, y - 0.4));
    y += 3;
  }

  /** Teks nilai satu medan, tanpa hiasan. */
  function nilai(key) {
    const d = r.data[key] || {};
    return d.x ? 'Tak diambil *' : d.v === undefined ? '' : latin(d.v);
  }
  const merah = (...k) => (k.some((x) => tanda.has(x)) ? { fillColor: MERAH } : {});
  /** Sel satu medan. Medan yang tak wujud dalam config = petak kelabu berpalang, macam borang asal. */
  function sel(key, unit = '') {
    if (!by[key]) return { content: '', palang: true, styles: { fillColor: KELABU } };
    const v = nilai(key);
    return { content: v && unit && !r.data[key].x ? `${v} ${unit}` : v, styles: { halign: 'center', ...merah(key) } };
  }
  const label = (t, lebih = {}) => ({ content: latin(t), styles: { fontStyle: 'bold', halign: 'left', fillColor: LABEL, ...lebih } });
  const nota = (key) => latin(r.data[key]?.c || '');

  function jadual(head, body, opt = {}) {
    doc.autoTable({
      head: head ? [head] : [], body, startY: y, theme: 'grid', margin: { left: M, right: M, top: ATAS, bottom: BAWAH }, tableWidth: W - 2 * M,
      styles: { font: 'helvetica', fontSize: opt.font ?? 8, cellPadding: { horizontal: 1.4, vertical: opt.padat ?? 1.2 }, lineColor: HITAM, lineWidth: 0.2, textColor: HITAM, valign: 'middle', overflow: 'linebreak', minCellHeight: opt.tinggi ?? 0 },
      headStyles: { fillColor: KEPALA, textColor: HITAM, fontStyle: 'bold', halign: 'left', fontSize: 7.6, minCellHeight: 0 }, columnStyles: opt.kolum || {}, rowPageBreak: 'avoid',
      didDrawCell: (h) => lukisSel(h.cell),
      didDrawPage: (h) => { if (h.pageNumber > 1) { const s = y; muka(false); y = s; } },
    });
    y = doc.lastAutoTable.finalY + (opt.jarak ?? 7);
  }
  function lukisSel(cell) {
    const q = cell.raw;
    if (!q || typeof q !== 'object') return;
    if (q.palang) { doc.setDrawColor(90, 98, 112); doc.setLineWidth(0.2); doc.line(cell.x, cell.y + cell.height, cell.x + cell.width, cell.y); }
    if (q.tik !== undefined) {
      const x = cell.x + cell.width / 2, t = cell.y + cell.height / 2;
      doc.setDrawColor(...(q.tik ? HITAM : [176, 0, 16])); doc.setLineWidth(0.5);
      if (q.tik) { doc.line(x - 1.6, t, x - 0.5, t + 1.3); doc.line(x - 0.5, t + 1.3, x + 1.8, t - 1.5); } else { doc.line(x - 1.3, t - 1.3, x + 1.3, t + 1.3); doc.line(x - 1.3, t + 1.3, x + 1.3, t - 1.3); }
    }
    if (q.mccb) {
      const ty = cell.y + cell.height / 2 + 0.9;
      let x = cell.x + 1.2;
      doc.setFontSize(6.6); doc.setTextColor(...HITAM);
      const tulis = (t, dipilih, malap) => {
        doc.setFont('helvetica', dipilih ? 'bold' : 'normal'); doc.setTextColor(...(malap ? [130, 138, 152] : HITAM));
        doc.text(t, x, ty);
        const w = doc.getTextWidth(t);
        if (dipilih) { doc.setDrawColor(...HITAM); doc.setLineWidth(0.3); doc.rect(x - 0.6, ty - 2.45, w + 1.2, 3.3); }
        x += w + 1.5;
      };
      tulis(q.mccb + ' -');
      if (q.x) tulis('Tak diambil *');
      else ['On', 'Off', 'Trip', 'Spare'].forEach((p) => tulis(p, q.v === p, q.v !== p));
    }
  }

  // ---------------------------------------------------------------- muka 1: main substation
  muka(false);
  tajuk(besar(c.switchgear.tajuk));
  jadual(['Feeder', 'Circuit\nBreaker Status', 'Panel\nSpace Heater', 'Voltage\nInd.', 'Protection\nRelay', 'Voltage (kV)', 'Current (A)', 'Power (MW)', 'Circuit\nBreaker\nCounter', 'Spring\nCharge', 'All MCB On\n-Control\nCompartment-'],
    c.switchgear.feeder.map((f) => {
      const p = `swg.${f.id}.`, S = (k) => sel(p + k);
      const fasa = (l) => ({ content: l.map(([k, n]) => `${n} : ${nilai(p + k) || '-'}`).join('\n\n'), styles: merah(...l.map(([k]) => p + k)) });
      return [label(besar(f.label)), S('cb'), S('heater'), S('vind'),
        { content: f.relay.map((m) => `${latin(m)}:\n${nilai(p + 'relay.' + m) || '-'}`).join('\n\n'), styles: merah(...f.relay.map((m) => p + 'relay.' + m)) },
        fasa([['v_ry', 'RY'], ['v_yb', 'YB'], ['v_br', 'BR']]), fasa([['i_r', 'R'], ['i_y', 'Y'], ['i_b', 'B']]), S('mw'), S('counter'), S('spring'), S('mcb')];
    }), { kolum: { 0: { cellWidth: 34 }, 4: { cellWidth: 24 }, 5: { cellWidth: 25 }, 6: { cellWidth: 24 } }, tinggi: 24, jarak: 3.4 });
  const vk = c.had?.volt_kv;
  if (vk) { const n = (vk.min + vk.max) / 2; kaki(`Voltage Fluctuation Under Normal Condition = ${+n.toFixed(2)} kV (+/-${+(((vk.max - vk.min) / 2 / n) * 100).toFixed(1)}%)`, `Max Voltage = ${vk.max} kV`, `Min Voltage = ${vk.min} kV`); }
  y += 3;
  tajuk(besar(c.charger.tajuk));
  const cas = Array.from({ length: c.charger.bilangan }, (_, i) => i + 1);
  jadual(['Ac Supply Voltage\nV-Ac', ...cas.flatMap((n) => [`Charger ${n} Voltage\nV-Dc`, `Charger ${n}\nCurrent`]), 'All AC/DC MCB\nClosed', 'Boost/Float', 'Charger Led Test', 'Battery Condition'],
    [[sel('chg.ac', 'V-ac'), ...cas.flatMap((n) => [sel(`chg.${n}.v`, 'V-dc'), sel(`chg.${n}.a`, 'A-dc')]), sel('chg.mcb'), sel('chg.mode'), sel('chg.led'), sel('chg.batt')]], { tinggi: 7, jarak: 3.4 });
  kaki(c.charger.float_vdc && `DC Float Voltage = ${c.charger.float_vdc} Vdc`, c.charger.boost_vdc && `Boost Voltage = ${c.charger.boost_vdc} Vdc`);
  y += 3;
  tajuk('GENERAL INSPECTION AT MAIN SUBSTATION');
  const nAm = Math.ceil(c.am.length / 3);
  const am = (i) => {
    if (!c.am[i]) return ['', '', ''];
    const k = 'am.' + c.am[i][0], d = r.data[k] || {};
    return [label(c.am[i][1]), { content: d.x ? 'Tak diambil *' : nota(k), styles: { fontSize: 7, ...merah(k) } }, { content: '', ...(d.v ? { tik: d.v === 'OK' } : {}), styles: merah(k) }];
  };
  const lajurAm = {}; [0, 1, 2].forEach((i) => { lajurAm[i * 3] = { cellWidth: 42 }; lajurAm[i * 3 + 2] = { cellWidth: 8 }; });
  jadual([0, 1, 2].flatMap(() => ['Description', 'Comment', { content: 'OK', styles: { halign: 'center', cellPadding: 0.5 } }]), Array.from({ length: nAm }, (_, i) => [0, 1, 2].flatMap((b) => am(i + b * nAm))), { kolum: lajurAm, tinggi: 7.4 });

  // ---------------------------------------------------------------- satu muka setiap station
  for (const st of c.station) {
    const b = `stn.${st.id}.`;
    muka();
    tajuk(`SMART TRANSFORMER STATION : ${besar([st.model, st.label].filter(Boolean).join(' - '))}`);
    y += 2.5;
    tajuk('33 KV RING MAIN UNIT');
    const sf = c.had?.sf6_bar, bar = nilai(b + 'sf6_bar');
    const mv = [['SF6 Pressure' + (sf ? `\n(normal ${sf.min}~${sf.max}bar)` : ''), { ...sel(b + 'sf6'), content: nilai(b + 'sf6') + (bar && by[b + 'sf6_bar'] && !r.data[b + 'sf6_bar'].x ? ` (${bar} bar)` : ''), styles: { halign: 'center', ...merah(b + 'sf6', b + 'sf6_bar') } }], ['Protection Relay OCEF', sel(b + 'relay')], ['MV Room Status', sel(b + 'mvroom')]];
    jadual(['Feeder', 'CB\nStatus', 'Disconnector\nStatus', 'E/Switch\nStatus', 'Voltage\nInd.', 'Current\nA', 'Description', 'Status/\nReading', 'Visual Inspection for Any\nAbnormalities'],
      Array.from({ length: Math.max(st.rmu.length, mv.length) }, (_, i) => {
        const g = st.rmu[i];
        return [...(g ? [label(g.label), ...['cb', 'ds', 'es', 'vind', 'amp'].map((k) => sel(`${b}rmu.${g.id}.${k}`))] : Array(6).fill('')), ...(mv[i] ? [label(mv[i][0]), mv[i][1]] : ['', '']), g ? nota(`${b}rmu.${g.id}.nota`) : ''];
      }), { kolum: { 0: { cellWidth: 30 }, 6: { cellWidth: 40 }, 7: { cellWidth: 27 }, 8: { cellWidth: 56 } }, tinggi: 9.6, jarak: 6 });
    tajuk('LV MSB INSPECTION');
    jadual(['Panel', 'Air Circuit Breaker\nStatus', 'Air Circuit Breaker\nElectronic Trip Unit Status', 'ACB Current Reading\nElectronic Trip Unit', 'Spring\nCharge', 'All MCB ON\n-Control Compartment-'],
      st.panel.map((p) => { const k = `${b}lv.${p.id}.`; return [label(p.label), sel(k + 'acb'), sel(k + 'trip'), sel(k + 'amp', 'A'), sel(k + 'spring'), sel(k + 'mcb')]; }), { kolum: { 0: { cellWidth: 30 } }, tinggi: 6.4, jarak: 4 });
    // Grid MCCB: 4 lajur menurun; baki di lajur kanan dan petak kosong dikelabukan, sama seperti borang asal
    const kol = { 0: { cellWidth: 24 }, 1: { cellWidth: 26 }, 2: { cellWidth: 26 }, 3: { cellWidth: 33 } };
    st.panel.forEach((p, n) => {
      const k = `${b}lv.${p.id}.`, q = p.mccb, asas = Math.floor(q.bilangan / 4), lebih = q.bilangan % 4, baris = Math.max(asas + (lebih ? 1 : 0), 3);
      const lajur = []; let m = 0;
      for (let j = 0; j < 4; j++) { const isi = asas + (j >= 4 - lebih ? 1 : 0); lajur.push(Array.from({ length: isi }, () => q.awalan + ++m)); }
      const petak = (id) => {
        if (!id) return { content: '', palang: true, styles: { fillColor: KELABU } };
        const key = `${k}mccb.${id}`, d = r.data[key] || {};
        return { content: '', mccb: latin(id), v: by[key].spare ? 'Spare' : d.v, x: !!d.x, styles: by[key].spare ? { fillColor: [226, 230, 236] } : merah(key) };
      };
      const kiri = (x) => ({ ...x, rowSpan: baris });
      muat(baris * 5.7 + (n ? 0 : 8));
      const kepala = ['Panel', 'Time/ Irradiance', 'Power (kW)\n-Reading at SCADA-', 'Surge Protective Device\n-SPD-', { content: 'Inverter MCCB Status', colSpan: 4 }];
      jadual(n && y > ATAS + 1 ? null : kepala, Array.from({ length: baris }, (_, i) => [
        ...(i ? [] : [kiri(label(p.label)), kiri({ content: `Time: ${nilai(k + 'time') || '-'}\n\nIrradiance: ${nilai(k + 'irr') ? nilai(k + 'irr') + (r.data[k + 'irr'].x ? '' : ' W/m\u00B2') : '-'}`, styles: merah(k + 'time', k + 'irr') }), kiri(sel(k + 'kw')), kiri(sel(k + 'spd'))]),
        ...lajur.map((l) => petak(l[i]))]), { kolum: kol, tinggi: 5.7, padat: 0.4, jarak: n === st.panel.length - 1 ? 3.4 : 0 });
    });
    if (st.inverter_vac) kaki(`Inverter Nominal Output Voltage = ~${st.inverter_vac}Vac`);
  }

  // ---------------------------------------------------------------- transformer: dua semuka, satu graf
  for (let i = 0; i < c.station.length; i += 2) {
    const dua = c.station.slice(i, i + 2);
    muka();
    for (const st of dua) {
      const b = `stn.${st.id}.tx.`;
      tajuk(besar(`${st.tx?.kva ? st.tx.kva + ' kVA ' : ''}Power Transformer - ${st.label}`));
      const pisah = (x, y2, s) => [nilai(b + x), nilai(b + y2)].map((v) => v || '-').join(s);
      jadual(['Time / Weather', 'Tx Oil\nTemperature', 'Oil Level', 'Silica gel\ndecolorization', 'Tx Breather', 'Buchholz Relay', 'Sign Of Leaks', 'Tap Position', 'Cable Box', 'Visual Inspection For\nAny Abnormalities'],
        [[{ content: pisah('time', 'cuaca', ' / '), styles: { halign: 'center', ...merah(b + 'time', b + 'cuaca') } }, { content: pisah('temp', 'temp_max', ' / ') + ' \u00B0C', styles: { halign: 'center', ...merah(b + 'temp', b + 'temp_max') } },
          ...['level', 'silica', 'breather', 'buchholz', 'leak', 'tap', 'cablebox'].map((k) => sel(b + k)), nota(b + 'nota')]], { kolum: { 9: { cellWidth: 46 } }, tinggi: 10, jarak: 9 });
    }
    muat(82);
    grafOil(dua, M, y, 98, 80);
  }
  /** Graf conservator ikut plat pada borang: suhu -40 hingga 100, level 0 hingga 10, jalur berlorek dan garis tengah. */
  function grafOil(dua, x, ya, w, h) {
    const px = x + 9, py = ya + 13, pw = w - 14, ph = h - 21, T0 = -40;
    const X = (t) => px + ((Math.min(Math.max(t, T0), 100) - T0) / (100 - T0)) * pw, Y = (v) => py + ph - (Math.min(Math.max(v, 0), 10) / 10) * ph;
    doc.setDrawColor(...HITAM); doc.setLineWidth(0.25); doc.rect(x, ya, w, h);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...HITAM);
    doc.text(['Conservator oil-temperature & oil-level', 'curve'], x + w / 2, ya + 5, { align: 'center' });
    const o = c.had?.oil_level, j0 = jalurOil(c, 0);
    if (o && j0) {
      const garis = (g, tebal, warna) => { // garis y = c + m.t dipotong pada bingkai 0 hingga 10
        const m = o.kecerunan, a = Math.max(T0, m > 0 ? -g / m : T0), z = Math.min(100, m > 0 ? (10 - g) / m : 100);
        if (z > a) { doc.setLineWidth(tebal); doc.setDrawColor(...warna); doc.line(X(a), Y(g + m * a), X(z), Y(g + m * z)); }
      };
      doc.setFillColor(226, 240, 230);
      for (let t = T0; t < 100; t += 0.5) { const lo = Math.max(0, o.bawah_pada_0C + o.kecerunan * t), hi = Math.min(10, o.atas_pada_0C + o.kecerunan * t); if (hi > lo) doc.rect(X(t), Y(hi), pw / 280 + 0.05, Y(lo) - Y(hi), 'F'); }
      garis(o.bawah_pada_0C, 0.25, HITAM); garis(o.atas_pada_0C, 0.25, HITAM); garis((o.bawah_pada_0C + o.atas_pada_0C) / 2, 0.6, HITAM);
    }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setLineWidth(0.1); doc.setDrawColor(120, 128, 142);
    for (let v = 1; v <= 10; v++) { doc.line(px, Y(v), px + pw, Y(v)); doc.text(String(v), px - 1.5, Y(v) + 1, { align: 'right' }); }
    for (let t = -30; t <= 100; t += 10) { doc.line(X(t), py, X(t), py + ph); doc.text(String(t), X(t), py + ph + 3.2, { align: 'center' }); }
    doc.setLineWidth(0.3); doc.setDrawColor(...HITAM); doc.rect(px, py, pw, ph);
    doc.setFontSize(7); doc.text('oil-level', px + 1, py - 1.5); doc.text('temperature (\u00B0C)', px + pw, py + ph + 6.4, { align: 'right' });
    let ly = ya + 6;
    doc.setFontSize(8);
    dua.forEach((st, i) => {
      const b = `stn.${st.id}.tx.`, T = r.data[b + 'temp']?.v, L = r.data[b + 'level']?.v, warna = [[11, 79, 230], [217, 119, 6]][i];
      if (typeof T !== 'number' || typeof L !== 'number') return;
      const titik = (cx, cy) => { doc.setFillColor(...warna); doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.3); if (i) doc.rect(cx - 1.2, cy - 1.2, 2.4, 2.4, 'FD'); else doc.circle(cx, cy, 1.4, 'FD'); };
      if (dalamGraf(T, L)) { // garis dari suhu ke titik, kemudian ke skala oil level
        doc.setDrawColor(...warna); doc.setLineWidth(0.6); doc.setLineDashPattern([1.6, 1], 0);
        doc.line(X(T), py + ph, X(T), Y(L)); doc.line(X(T), Y(L), px, Y(L));
        doc.setLineDashPattern([], 0);
        titik(X(T), Y(L));
      }
      titik(x + w + 8, ly - 1);
      doc.setTextColor(...HITAM); doc.text(latin(`${st.label}: ${T} \u00B0C, oil level ${L}`), x + w + 12, ly);
      ly += 6;
    });
    if (j0 && !j0.aktif) { doc.setFontSize(7); doc.setTextColor(90, 98, 112); doc.text('Jalur dianggar dari graf plat; belum disahkan engineer.', x + w + 7, ly); }
    y = ya + h + 5;
  }

  // ---------------------------------------------------------------- laluan kabel, fire alarm, inspection summary
  muka();
  tajuk('33 kV INTERCONNECTOR CABLE ROUTE INSPECTION');
  jadual(null, [
    [{ ...label('CABLE ROUTE: ' + besar(c.laluan_kabel.label)), colSpan: 2 }],
    [label('Description'), label('Comment')],
    ...c.laluan_kabel.item.map((a) => { const k = 'kabel.' + a[0]; return [label(a[1]), { content: nilai(k) + (nota(k) ? `. ${nota(k)}` : ''), styles: merah(k) }]; }),
  ], { kolum: { 0: { cellWidth: 58 } }, tinggi: 8.4 });
  tajuk('LOCAL FIRE ALARM PANEL');
  jadual(['Ac Supply Voltage\nV-Ac', 'Battery Voltage\nV-Dc', 'Battery Amp', 'Any Isolated Switch', ...c.fap.lamp_test.map(latin), 'Battery Condition'],
    [[sel('fap.ac', 'V-ac'), sel('fap.vdc', 'V-dc'), sel('fap.adc', 'A-dc'), sel('fap.iso'), ...c.fap.lamp_test.map((_, i) => sel('fap.lamp' + (i + 1))), sel('fap.batt')]], { tinggi: 7.4 });
  tajuk('ROUTINE INSPECTION SUMMARY');
  jadual(['Issue/ findings', 'New /Existing', 'Criticality'], Array.from({ length: Math.max(5, r.isu.length) }, (_, n) => {
    const i = r.isu[n];
    return i ? [latin(`${n + 1}. ${i.butiran}${i.catatan ? `\nMinggu ini: ${i.catatan}` : ''}\n(${i.issue_id}, ${i.status})`), i.jenis, i.criticality] : [`${n + 1}.`, '', ''];
  }), { kolum: { 1: { cellWidth: 34 }, 2: { cellWidth: 34 } }, tinggi: 9 });

  // ---------------------------------------------------------------- lampiran
  if (r.tanda.length) {
    muka();
    tajuk('LAMPIRAN: BACAAN BERTANDA DAN CATATAN');
    jadual(['No', 'Medan', 'Jenis', 'Nilai', 'Had / lepas', 'Catatan'], r.tanda.map((t, i) => [String(i + 1), latin(t.label), KOD_LABEL[t.kod], latin(t.nilai || '-'), latin(t.had || '-'), latin(t.catatan)]),
      { kolum: { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 80 }, 2: { cellWidth: 28 }, 3: { cellWidth: 24 }, 4: { cellWidth: 36 } } });
  }
  const gambar = [];
  for (const f of susunFoto(r)) {
    try { gambar.push({ nama: namaFoto(r, f), url: 'data:image/jpeg;base64,' + (await app.call('getFile', { photo_id: f.photo_id })).data }); } catch { gambar.push({ nama: namaFoto(r, f) + ' (gambar gagal dimuat)' }); }
  }
  const gw = (W - 2 * M - 12) / 3, gy = ATAS + 5, gh = (H - gy - BAWAH - 6) / 2;
  gambar.forEach((g, i) => {
    if (i % 6 === 0) { muka(); tajuk('LAMPIRAN: GAMBAR'); }
    const x = M + (i % 3) * (gw + 6), ya = gy + Math.floor((i % 6) / 3) * (gh + 6), ih = gh - 6;
    doc.setDrawColor(190, 197, 208); doc.setLineWidth(0.2); doc.rect(x, ya, gw, ih);
    if (g.url) { const p = doc.getImageProperties(g.url), s = Math.min((gw - 1) / p.width, (ih - 1) / p.height); doc.addImage(g.url, 'JPEG', x + (gw - p.width * s) / 2, ya + (ih - p.height * s) / 2, p.width * s, p.height * s); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...HITAM);
    doc.text(doc.splitTextToSize(latin(g.nama), gw)[0], x, ya + ih + 3.5);
  });

  // ---------------------------------------------------------------- footer semua muka
  const n = doc.internal.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const fy = H - 10.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...HITAM);
    for (const [t, x, w] of [[`Week: ${r.minggu}`, 2, 32], [`Date: ${formatDate(r.tarikh)}`, 36, 40], [`Chargeman In-Charge: ${latin(r.pic)}`, 78, 82], [`Witnessed By: ${latin(r.saksi || '')}`, 162, 66]]) {
      doc.setFontSize(9); doc.setFontSize(Math.max(5, Math.min(9, (9 * w) / doc.getTextWidth(t)))); // nama panjang dikecilkan, bukan dipotong
      doc.text(doc.splitTextToSize(t, w)[0], M + x, fy);
    }
    doc.setFontSize(9);
    doc.text(`| Page: ${i} of ${n}`, W - M, fy, { align: 'right' });
    doc.setFontSize(6.5); doc.setTextColor(120, 128, 142);
    doc.text(`${r.checklist_id} | versi ${r.papar_versi}${r.papar_versi !== r.versi ? ` (versi semasa: ${r.versi})` : ''}`, M, H - 5.5);
    if (r.tanda.some((t) => t.kod === 'TAK_DIAMBIL')) doc.text('* Bacaan tak dapat diambil. Sebab dalam lampiran.', W / 2, H - 5.5, { align: 'center' });
    doc.text('\u00A9 Copyright by Voltake Core', W - M, H - 5.5, { align: 'right' });
  }
  return { bytes: new Uint8Array(doc.output('arraybuffer')), nama: `Checklist_${r.plant_code}_${r.tahun}-W${String(r.minggu).padStart(2, '0')}_v${r.papar_versi}.pdf`, muka: n };
}
