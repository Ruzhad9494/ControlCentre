// list.js - S-93 Senarai rekod, S-94 Butiran rekod (F-94, F-95, F-96).
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState } from '/shared/ui/components.js';
import { buildXlsx, XLSX_MIME } from '/shared/lib/xlsx.js';
import { downloadBytes } from '/shared/ui/fileviewer.js';
import { buatKatalog, slotFoto, mingguIso, tambahHari } from './fields.js';
import { KOD_LABEL } from './rules.js';
import { grafRekod } from './grafoil.js';
import { b64KeBuf, imgBuf } from './foto.js';
import { draftBetul, TONA_KOD } from './form.js';
import { drafts } from './store.js';

export const statusBadge = (s) => badge(s, { Dihantar: 'success', Dibetulkan: 'info', 'Memuat naik': 'warning', Belum: 'warning', Lewat: 'danger' }[s] || '');
export const nilaiTeks = (f, d) => (!d ? '-' : d.x ? 'Tak dapat diambil: ' + d.x : d.v === undefined ? '-' : `${d.v}${f.unit && !f.oil ? ' ' + f.unit : ''}`);

export function pilihPlant(plants, nilai, onUbah, semua = true) {
  const s = el('select', { class: 'input', 'aria-label': 'Plant' }, semua ? el('option', { value: '' }, 'Semua plant') : null, plants.map((p) => el('option', { value: p.plant_code }, p.nama)));
  s.value = nilai || (semua ? '' : plants[0]?.plant_code || '');
  s.addEventListener('change', () => onUbah(s.value));
  return s;
}
const medan = (label, node) => el('label', { class: 'field label' }, label, node);

// ------------------------------------------------------------------ S-93
export async function renderSenarai(view, app, params) {
  const f = { plant: params.get('plant') || '', dari: params.get('dari') || tambahHari(todayIso(), -90), hingga: params.get('hingga') || todayIso(), pic: '' };
  const badan = el('div', { class: 'stack' });
  const dari = el('input', { class: 'input', type: 'date' }), hingga = el('input', { class: 'input', type: 'date' }), pic = el('input', { class: 'input', type: 'search', placeholder: 'Nama PIC' });
  dari.value = f.dari; hingga.value = f.hingga;
  let data = null;
  const semuaPlant = (await app.call('getHome')).plants;
  const muat = async () => {
    clear(badan).append(el('div', { class: 'skeleton', style: 'height:120px' }));
    try { data = await app.call('listChecklists', { plant_code: f.plant, dari: f.dari, hingga: f.hingga }); lukis(); } catch (e) { clear(badan).append(el('div', { class: 'alert alert-danger' }, e.message)); }
  };
  const nama = (c) => semuaPlant.find((p) => p.plant_code === c)?.nama || data.plants.find((p) => p.plant_code === c)?.nama || c;
  const lukis = () => {
    const q = f.pic.trim().toLowerCase();
    const baris = data.rekod.filter((r) => !q || r.pic.toLowerCase().includes(q)).map((r) => ({ ...r, isih: r.tarikh, }));
    if (!q) data.terlepas.forEach((w) => baris.push({ ...w, tarikh: '', isih: w.mula, tiada: true }));
    baris.sort((a, b) => (a.isih < b.isih ? 1 : -1));
    clear(badan);
    if (!baris.length) { badan.append(emptyState('clipboard-check', 'Tiada rekod dalam tempoh ini.')); return; }
    badan.append(el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table' },
      el('thead', null, el('tr', null, ['Minggu', 'Plant', 'Tarikh', 'PIC', 'Status', 'Bertanda', ''].map((h) => el('th', null, h)))),
      el('tbody', null, baris.slice(0, 300).map((r) => el('tr', { class: r.tiada ? 'ck-tiada' : '' },
        el('td', { 'data-label': 'Minggu' }, el('span', { class: 'num' }, `${r.minggu} / ${r.tahun}`)),
        el('td', { 'data-label': 'Plant' }, nama(r.plant_code)),
        el('td', { 'data-label': 'Tarikh' }, r.tiada ? `Minggu bermula ${formatDate(r.mula)}` : formatDate(r.tarikh)),
        el('td', { 'data-label': 'PIC' }, r.pic || '-'),
        el('td', { 'data-label': 'Status' }, el('span', { class: 'row', style: 'gap:6px' }, statusBadge(r.status), r.tiada && r.status === 'Lewat' ? el('span', { class: 'caption' }, 'Belum dihantar') : null)),
        el('td', { 'data-label': 'Bertanda' }, r.tiada ? '-' : r.bil_flag ? badge(String(r.bil_flag), 'warning') : '0'),
        el('td', { class: 'actions' }, r.tiada ? null : el('a', { class: 'btn btn-secondary btn-sm', href: '#/rekod/' + r.checklist_id }, 'Buka'))))))));
    if (data.jumlah > data.rekod.length || baris.length > 300) badan.append(el('p', { class: 'caption' }, 'Senarai dipotong. Kecilkan tempoh untuk lihat rekod lain.'));
  };
  dari.addEventListener('change', () => { f.dari = dari.value; muat(); });
  hingga.addEventListener('change', () => { f.hingga = hingga.value; muat(); });
  pic.addEventListener('input', () => { f.pic = pic.value; if (data) lukis(); });
  append(view, el('div', { class: 'row-between' }, el('h1', null, 'Rekod'), app.bolehPantau ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: (e) => busy(e.currentTarget, () => eksport(app, semuaPlant, f)) }, icon('file-spreadsheet'), 'Eksport Excel') : null),
    el('div', { class: 'card card-tight ck-tapis' }, medan('Plant', pilihPlant(semuaPlant, f.plant, (v) => { f.plant = v; muat(); })), medan('Dari', dari), medan('Hingga', hingga), medan('PIC', pic)), badan);
  await muat();
}

/** Excel: satu baris setiap bacaan dengan unit (F-96). Satu panggilan setiap plant. */
async function eksport(app, plants, f) {
  try {
    const baris = [];
    for (const p of plants.filter((x) => !f.plant || x.plant_code === f.plant)) {
      const r = await app.call('exportReadings', { plant_code: p.plant_code, dari: f.dari, hingga: f.hingga });
      baris.push(...barisExcel(r));
    }
    if (!baris.length) { toast('Tiada rekod dalam tempoh ini.', 'warning'); return; }
    downloadBytes(buildXlsx([{ name: 'Bacaan', columns: KOLUM_EXCEL, rows: baris }]), XLSX_MIME, `Checklist_${f.plant || 'semua'}_${f.dari}_${f.hingga}.xlsx`);
  } catch (e) { toast(e.message, 'danger', 7000); }
}
export const KOLUM_EXCEL = [['ID rekod', 24], ['Plant', 20], ['Tarikh', 12], ['Tahun ISO', 9], ['Minggu ISO', 9], ['PIC', 20], ['Bahagian', 34], ['Medan', 28], ['Nilai', 14], ['Unit', 9], ['Tak dapat diambil', 24], ['Catatan', 40], ['Key', 28]].map(([header, width]) => ({ header, width }));
export function barisExcel(r) {
  const kat = Object.fromEntries(Object.entries(r.configs).map(([id, c]) => [id, buatKatalog(c)]));
  return r.rekod.flatMap((x) => kat[x.config_id].filter((f) => !f.spare).map((f) => {
    const d = x.data[f.key] || {};
    return [x.checklist_id, r.plant.nama, formatDate(x.tarikh), x.tahun, x.minggu, x.pic, f.konteks, f.label, d.v ?? '', f.oil ? '' : f.unit || '', d.x || '', d.c || '', f.key];
  }));
}

// ------------------------------------------------------------------ S-94
export async function renderButiran(view, app, id, versi) {
  const r = await app.call('getChecklist', { checklist_id: id, versi: versi || undefined });
  const kat = buatKatalog(r.config);
  const w = mingguIso(r.tarikh);
  const kini = r.papar_versi === r.versi;
  const kv = (k, v) => [el('dt', null, k), el('dd', null, v || '-')];

  const pdf = el('button', { class: 'btn', type: 'button', onclick: () => busy(pdf, async () => {
    try { const m = await import('./pdf.js'); await m.muatTurunPdf(app, r); } catch (e) { toast(e.message, 'danger', 7000); }
  }) }, icon('file-text'), 'PDF');
  const betul = r.boleh_betul && kini && app.bolehIsi ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const ada = await drafts.get('betul-' + r.checklist_id);
    const d = ada && ada.versi === r.versi && ada.user_key === app.userKey && ada.status === 'draf' ? ada : await draftBetul(app, r);
    location.hash = `#/isi/${d.id}?l=info`;
  } }, icon('pencil'), 'Betulkan') : null;
  const padam = app.admin ? el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => padamModal(app, r) }, icon('x'), 'Padam') : null;

  const vs = el('select', { class: 'input', 'aria-label': 'Versi' }, r.versi_list.map((v) => el('option', { value: v.versi }, `Versi ${v.versi}${v.versi === r.versi ? ' (semasa)' : ''}`)));
  vs.value = r.papar_versi;
  vs.addEventListener('change', () => { location.hash = `#/rekod/${id}` + (Number(vs.value) === r.versi ? '' : '?v=' + vs.value); });

  const konteks = [...new Set(kat.map((f) => f.konteks))];
  const tanda = new Set(r.tanda.map((t) => t.key));
  append(view,
    el('a', { class: 'btn btn-ghost btn-sm', href: '#/rekod' }, icon('arrow-left'), 'Rekod'),
    el('div', { class: 'row-between' }, el('div', null, el('h1', null, r.plant.nama || r.plant_code), el('div', { class: 'row' }, statusBadge(r.status), el('span', { class: 'caption' }, r.checklist_id))), el('div', { class: 'row' }, padam, betul, pdf)),
    kini ? null : el('div', { class: 'alert alert-warning' }, `Anda melihat versi ${r.papar_versi}. Versi semasa ialah ${r.versi}.`),
    r.status === 'Memuat naik' ? el('div', { class: 'alert alert-warning' }, icon('wifi-off'), 'Gambar masih belum habis dihantar dari telefon PIC.') : null,
    el('section', { class: 'card' }, el('dl', { class: 'ck-kv' }, kv('Tarikh', `${formatDate(r.tarikh)} (minggu ${w.minggu}, ${w.tahun})`), kv('Chargeman In-Charge', r.pic), kv('Witnessed By', r.saksi), kv('Siap diisi', formatDateTime(r.diisi_pada)), kv('Diterima server', formatDateTime(r.diterima_pada)), kv('Dibanding dengan', r.lepas ? el('a', { href: '#/rekod/' + r.lepas.checklist_id }, formatDate(r.lepas.tarikh)) : 'Tiada checklist terdahulu'))),
    el('section', { class: 'card ck-kad' }, el('h3', null, `Bertanda (${r.tanda.length})`), r.tanda.length ? el('ul', { class: 'ck-tandaan' }, r.tanda.map((t) => el('li', null, badge(KOD_LABEL[t.kod], TONA_KOD[t.kod]), el('div', { class: 'grow' }, el('strong', null, t.label), t.nilai ? `: ${t.nilai}` : '', t.had ? el('span', { class: 'caption' }, ` (${t.had})`) : null, el('div', null, t.catatan))))) : el('p', { class: 'muted' }, 'Tiada perkara luar biasa.')),
    r.isu.length ? el('section', { class: 'card ck-kad' }, el('h3', null, `Isu semasa pemeriksaan (${r.isu.length})`), el('ul', { class: 'ck-tandaan' }, r.isu.map((i) => el('li', null, badge(i.jenis, i.jenis === 'New' ? 'info' : ''), badge(i.criticality, { High: 'danger', Medium: 'warning' }[i.criticality] || ''), el('div', { class: 'grow' }, i.butiran, el('div', { class: 'caption' }, `${i.issue_id}, ${i.status}${i.catatan ? ': ' + i.catatan : ''}`)))))) : null,
    el('section', { class: 'card ck-kad' }, el('h3', null, 'Oil level transformer'), el('div', { class: 'ck-dua' }, grafRekod(r.config, r.data))),
    gambarSection(app, r),
    el('section', { class: 'card ck-kad' }, el('h3', null, 'Bacaan'), konteks.map((k) => {
      const fs = kat.filter((f) => f.konteks === k), n = fs.filter((f) => tanda.has(f.key)).length;
      return el('details', { class: 'ck-buka' }, el('summary', null, el('span', { class: 'grow' }, k), n ? badge(`${n} bertanda`, 'warning') : null),
        el('dl', { class: 'ck-kv' }, fs.map((f) => [el('dt', null, f.label), el('dd', { class: tanda.has(f.key) ? 'ck-ralat' : '' }, f.spare ? 'Spare' : nilaiTeks(f, r.data[f.key]), r.data[f.key]?.c ? el('div', { class: 'caption' }, r.data[f.key].c) : null)])));
    })),
    el('section', { class: 'card ck-kad' }, el('div', { class: 'row-between' }, el('h3', null, 'Sejarah versi'), r.versi_list.length > 1 ? el('div', { style: 'width:190px' }, vs) : null),
      el('ul', { class: 'ck-tandaan' }, r.versi_list.map((v) => el('li', null, badge('v' + v.versi), el('div', { class: 'grow' }, v.sebab || 'Dihantar', el('div', { class: 'caption' }, `${v.oleh}, ${formatDateTime(v.pada)}`)))))));
}

/** Gambar disusun ikut borang: setiap station, laluan kabel, umum, tambahan, isu. Dalam kumpulan sama kekal ikut masa. */
export function susunFoto(r) {
  const langkah = [...r.config.station.map((s) => 'stn:' + s.id), 'kabel', 'foto'], slot = slotFoto(r.config);
  const urut = (f) => { const n = f.jenis === 'wajib' ? slot.findIndex((w) => w.id === f.slot) : -1; return n >= 0 ? langkah.indexOf(slot[n].langkah) * 1000 + n : f.jenis === 'isu' ? 9e6 : 8e6; };
  return [...r.foto].sort((a, b) => urut(a) - urut(b));
}
export function namaFoto(r, f) {
  if (f.jenis === 'wajib') {
    const w = slotFoto(r.config).find((x) => x.id === f.slot), d = w && r.data?.[w.key];
    return w ? w.label + (d ? ': ' + nilaiTeks(buatKatalog(r.config).find((x) => x.key === w.key), d) : '') : f.slot;
  }
  if (f.jenis === 'isu') return 'Isu ' + f.issue_id;
  return f.kapsyen || 'Gambar tambahan';
}

/** Gambar dimuat satu demi satu bila kelihatan; gagal = petak dengan butang Cuba lagi. */
export function petakFoto(app, f, nama) {
  const bekas = el('div', { class: 'ck-bingkai' }, el('div', { class: 'skeleton' }));
  const muat = async () => {
    clear(bekas).append(el('div', { class: 'skeleton' }));
    try {
      const x = await app.call('getFile', { photo_id: f.photo_id });
      const buf = b64KeBuf(x.data);
      const b = el('button', { type: 'button', 'aria-label': 'Besarkan ' + nama, onclick: () => openModal({ title: nama, wide: true, body: el('div', { class: 'ck-besarfoto' }, imgBuf(buf, nama)) }) }, imgBuf(buf, nama));
      clear(bekas).append(b);
    } catch (e) { clear(bekas).append(el('div', { class: 'ck-gagal' }, icon('image'), 'Gambar gagal dimuat', el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: muat }, 'Cuba lagi'))); }
  };
  const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); muat(); } }, { rootMargin: '200px' });
  io.observe(bekas);
  return el('figure', { class: 'ck-foto' }, bekas, el('figcaption', { class: 'caption' }, nama));
}
function gambarSection(app, r) {
  return el('section', { class: 'card ck-kad' }, el('h3', null, `Gambar (${r.foto.length})`), r.foto.length ? el('div', { class: 'ck-galeri' }, susunFoto(r).map((f) => petakFoto(app, f, namaFoto(r, f)))) : el('p', { class: 'muted' }, 'Tiada gambar.'));
}

function padamModal(app, r) {
  const s = el('textarea', { class: 'input', maxlength: 300, id: 'ck-padam' });
  openModal({ title: 'Padam ' + r.checklist_id, body: el('div', { class: 'stack' }, el('p', null, 'Rekod, gambar dan isu yang dibuka olehnya akan disorok. Data asal masih disimpan dalam Sheet.'), el('div', { class: 'field' }, el('label', { for: 'ck-padam' }, 'Sebab padam'), s)),
    actions: [{ label: 'Batal', class: 'btn-secondary' }, { label: 'Padam', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
      try { await app.call('deleteChecklist', { checklist_id: r.checklist_id, sebab: s.value }); close(); toast('Rekod dipadam.', 'success'); location.hash = '#/rekod'; } catch (e) { toast(e.message, 'danger'); }
    }) }] });
}
