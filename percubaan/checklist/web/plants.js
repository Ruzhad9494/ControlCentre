// plants.js - S-97 Plant & config (F-99, F-100): tambah plant, salin / import config, ubah, pratonton, aktifkan.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDateTime, formatDate, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState } from '/shared/ui/components.js';
import { downloadBytes } from '/shared/ui/fileviewer.js';
import { lalaiEs, pilihanMedanFoto, slotFoto, buatKatalog, semakConfig, fotoBelumDitetap } from './fields.js';

const NAMA_STATUS = { draf: ['Draf', 'warning'], aktif: ['Aktif', 'success'], tidak_aktif: ['Tidak aktif', ''] };
const medan = (label, node, hint) => el('div', { class: 'field' }, el('label', null, label, node), hint ? el('span', { class: 'hint' }, hint) : null);
const teks = (v, set, x = {}) => { const i = el('input', { class: 'input', type: 'text', maxlength: 120, ...x }); i.value = v ?? ''; i.addEventListener('input', () => set(i.value)); return i; };

export async function renderPlants(view, app) {
  const [{ plants }, s] = await Promise.all([app.call('getHome'), app.call('getSettings')]);
  append(view, el('div', { class: 'row-between' }, el('h1', null, 'Plant'), el('button', { type: 'button', class: 'btn', onclick: () => tambah(app, plants) }, icon('plus'), 'Tambah plant')),
    plants.length ? el('div', { class: 'ck-lebar' }, plants.map((p) => el('a', { class: 'card ck-kad ck-pautkad', href: '#/plant/' + p.plant_code },
      el('div', { class: 'row-between' }, el('h3', null, p.nama), badge(...NAMA_STATUS[p.status])), el('p', { class: 'caption' }, `${p.plant_code}${p.kapasiti ? ', ' + p.kapasiti : ''}`), p.tiada_emel ? el('p', { class: 'caption' }, icon('mail'), ' Tiada penerima emel alert') : null))) : emptyState('zap', 'Belum ada plant. Tambah plant dan import config.'),
    tetapan(app, s));
}

function tetapan(app, s) {
  const f = { ...s };
  const hari = el('select', { class: 'input' }, ['Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu', 'Ahad'].map((h, i) => el('option', { value: String(i + 1) }, h)));
  hari.value = s.hari_peringatan;
  hari.addEventListener('change', () => { f.hari_peringatan = hari.value; });
  const b = el('button', { type: 'button', class: 'btn', onclick: () => busy(b, async () => { try { await app.call('saveSettings', f); toast('Tetapan disimpan.', 'success'); } catch (e) { toast(e.message, 'danger'); } }) }, 'Simpan tetapan');
  return el('section', { class: 'card ck-kad' }, el('h3', null, 'Tetapan'), el('div', { class: 'form-grid two' },
    medan('Emel peringatan mingguan', teks(s.emel_peringatan, (v) => { f.emel_peringatan = v; }, { maxlength: 500 }), 'Pisah dengan koma. Terima senarai plant yang belum submit.'), medan('Hari peringatan', hari, 'Dihantar jam 9 pagi. Plant yang terlepas dihantar pada Isnin berikutnya.'),
    medan('PIC boleh betulkan rekod (jam)', teks(s.jam_betulkan, (v) => { f.jam_betulkan = v; }, { inputmode: 'numeric' })), medan('Alamat portal', teks(s.portal_url, (v) => { f.portal_url = v; }), 'Untuk pautan dalam emel.')), b);
}

async function bacaJson() {
  return new Promise((resolve, reject) => {
    const i = el('input', { type: 'file', accept: '.json,application/json' });
    i.addEventListener('change', async () => {
      try {
        const f = i.files[0];
        if (!f) return;
        if (f.size > 200000) throw new Error('Fail terlalu besar untuk config');
        let c;
        try { c = JSON.parse(await f.text()); } catch { throw new Error('Fail ini bukan JSON yang sah'); }
        const e = semakConfig(c);
        if (e.length) throw new Error('Config tak sah: ' + e.slice(0, 3).join('; '));
        resolve(c);
      } catch (e) { reject(e); }
    });
    i.click();
  });
}

function tambah(app, plants) {
  const f = { plant_code: '', nama: '', kapasiti: '', status: 'draf', emel_alert: '', tarikh_mula: todayIso(), baharu: true };
  let cfg = null;
  const info = el('p', { class: 'caption' }, 'Belum ada config dipilih.');
  const kod = teks('', (v) => { f.plant_code = v.toUpperCase().trim(); }, { maxlength: 20, placeholder: 'UJIAN' }), nama = teks('', (v) => { f.nama = v; }, { maxlength: 100 }), kap = teks('', (v) => { f.kapasiti = v; }, { maxlength: 40 });
  const salin = el('select', { class: 'input', 'aria-label': 'Salin config dari' }, el('option', { value: '' }, 'Pilih plant'), plants.map((p) => el('option', { value: p.plant_code }, p.nama)));
  salin.addEventListener('change', async () => { if (!salin.value) return; try { cfg = (await app.call('getPlantConfig', { plant_code: salin.value })).config; info.textContent = cfg ? `Config disalin dari ${salin.options[salin.selectedIndex].text}.` : 'Plant itu belum ada config.'; } catch (e) { toast(e.message, 'danger'); } });
  openModal({ title: 'Tambah plant', body: el('div', { class: 'stack' },
    el('div', { class: 'field' }, el('span', { class: 'label' }, 'Config'), el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn btn-secondary', onclick: async () => {
      try {
        cfg = await bacaJson();
        info.textContent = `Config diimport: ${buatKatalog(cfg).length} medan, ${cfg.station.length} station.`;
        if (!f.plant_code && cfg.plant_code) { kod.value = f.plant_code = String(cfg.plant_code); }
        if (!f.nama && cfg.nama) { nama.value = f.nama = String(cfg.nama); }
        if (!f.kapasiti && cfg.kapasiti) { kap.value = f.kapasiti = String(cfg.kapasiti); }
      } catch (e) { toast(e.message, 'danger', 8000); }
    } }, icon('upload'), 'Import config'), plants.length ? el('span', { class: 'caption' }, 'atau salin dari') : null, plants.length ? el('div', { class: 'grow' }, salin) : null), info),
    el('div', { class: 'form-grid two' }, medan('Kod plant', kod, 'Huruf besar, nombor, sengkang. Tak boleh ditukar kemudian.'), medan('Nama plant', nama), medan('Kapasiti (pilihan)', kap))),
  actions: [{ label: 'Batal', class: 'btn-secondary' }, { label: 'Cipta sebagai draf', onClick: ({ close, button }) => busy(button, async () => {
    try {
      if (!cfg) throw new Error('Import atau salin config dahulu');
      await app.call('savePlant', f);
      await app.call('savePlantConfig', { plant_code: f.plant_code, config: cfg });
      close(); location.hash = '#/plant/' + f.plant_code;
    } catch (e) { toast(e.message, 'danger', 8000); }
  }) }] });
}

// ------------------------------------------------------------------ satu plant
export async function renderPlant(view, app, code) {
  const r = await app.call('getPlantConfig', { plant_code: code });
  const p = r.plant;
  let cfg = r.config;
  const versi = r.versi_list.reduce((a, v) => Math.max(a, v.versi), 0);
  const simpanPlant = async (lebih = {}) => { await app.call('savePlant', { ...p, ...lebih }); Object.assign(p, lebih); };
  const mula = el('input', { class: 'input', type: 'date' });
  mula.value = p.tarikh_mula;
  mula.addEventListener('input', () => { p.tarikh_mula = mula.value; });
  const bPlant = el('button', { type: 'button', class: 'btn', onclick: () => busy(bPlant, async () => { try { await simpanPlant(); toast('Maklumat plant disimpan.', 'success'); } catch (e) { toast(e.message, 'danger', 7000); } }) }, 'Simpan maklumat');
  const tukar = (status, label, cls) => { const b = el('button', { type: 'button', class: 'btn ' + cls, onclick: () => busy(b, async () => { try { await simpanPlant({ status }); toast(`Plant kini ${NAMA_STATUS[status][0].toLowerCase()}.`, 'success'); app.muatSemula(); } catch (e) { toast(e.message, 'danger', 8000); } }) }, label); return b; };

  const editor = el('div', { class: 'stack' });
  const ralat = el('div', { role: 'status' });
  const semak = () => { const e = semakConfig(cfg), k = fotoBelumDitetap(cfg); clear(ralat); if (e.length) ralat.append(el('div', { class: 'alert alert-danger' }, e.slice(0, 4).join('; '))); else if (k.length) ralat.append(el('div', { class: 'alert alert-warning' }, `Tetapkan label gambar ${k.map((w) => w.id).join(', ')} sebelum plant diaktifkan.`)); return !e.length; };
  const bCfg = el('button', { type: 'button', class: 'btn', onclick: () => busy(bCfg, async () => {
    if (!semak()) return;
    try { const x = await app.call('savePlantConfig', { plant_code: code, config: cfg, versi: versi || undefined }); toast(x.sama ? 'Tiada perubahan.' : `Disimpan sebagai versi ${x.versi}. Rekod lama kekal guna versi asal.`, 'success', 6000); app.muatSemula(); } catch (e) { toast(e.message, 'danger', 8000); }
  }) }, 'Simpan versi baharu');

  append(view, el('a', { class: 'btn btn-ghost btn-sm', href: '#/plant' }, icon('arrow-left'), 'Plant'),
    el('div', { class: 'row-between' }, el('div', { class: 'row' }, el('h1', { style: 'margin:0' }, p.nama), badge(...NAMA_STATUS[p.status])), p.status === 'aktif' ? tukar('tidak_aktif', 'Nyahaktifkan', 'btn-secondary') : tukar('aktif', 'Aktifkan', '')),
    el('section', { class: 'card ck-kad' }, el('h3', null, 'Maklumat plant'), el('div', { class: 'form-grid two' }, medan('Nama', teks(p.nama, (v) => { p.nama = v; }, { maxlength: 100 })), medan('Kapasiti', teks(p.kapasiti, (v) => { p.kapasiti = v; }, { maxlength: 40 })),
      medan('Emel alert', teks(p.emel_alert, (v) => { p.emel_alert = v; }, { maxlength: 500 }), 'Pisah dengan koma. Terima emel bila ada luar had, MCCB Off/Trip atau isu High.'), medan('Tarikh mula', mula, 'Minggu tertinggal dikira dari tarikh ini.')), bPlant),
    el('section', { class: 'card ck-kad' }, el('div', { class: 'row-between' }, el('h3', null, cfg ? `Config versi ${versi}` : 'Config'), el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: async () => { try { cfg = await bacaJson(); lukis(); toast('Config dimuat. Semak, kemudian simpan.', 'success'); } catch (e) { toast(e.message, 'danger', 8000); } } }, icon('upload'), 'Import'),
      cfg ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => downloadBytes(new TextEncoder().encode(JSON.stringify({ plant_code: code, nama: p.nama, kapasiti: p.kapasiti, ...cfg }, null, 2)), 'application/json', `config-${code.toLowerCase()}.json`) }, icon('download'), 'Eksport') : null,
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => cfg && semak() && pratonton(cfg) }, icon('eye'), 'Pratonton borang'))), editor, ralat, bCfg),
    el('section', { class: 'card ck-kad' }, el('h3', null, 'Sejarah config'), el('ul', { class: 'ck-tandaan' }, [...r.versi_list].reverse().map((v) => el('li', null, badge('v' + v.versi), el('div', { class: 'grow' }, `${v.oleh}, ${formatDateTime(v.pada)}`))))));

  function lukis() {
    clear(editor);
    if (!cfg) { append(editor, el('p', { class: 'muted' }, 'Belum ada config. Import fail JSON.')); return; }
    const set = (o, k, num) => (v) => { o[k] = num ? (v.trim() === '' ? NaN : Number(v.replace(',', '.'))) : v; semak(); };
    const kump = (t, ...isi) => el('details', { class: 'ck-buka' }, el('summary', null, el('span', { class: 'grow' }, t)), el('div', { class: 'stack' }, isi));
    const grid = (...x) => el('div', { class: 'form-grid two' }, x);
    const had = cfg.had || (cfg.had = {});
    const dua = (nama, k) => { const h = had[k] || (had[k] = { min: 0, max: 0 }); return [medan(nama + ' minimum', teks(h.min, set(h, 'min', true), { inputmode: 'decimal' })), medan(nama + ' maksimum', teks(h.max, set(h, 'max', true), { inputmode: 'decimal' }))]; };
    const pilihEs = (g) => {
      const s = el('select', { class: 'input' }, [['', 'Tiada, PIC pilih sendiri'], ['Open', 'Open'], ['Closed', 'Closed']].map(([v, t]) => el('option', { value: v }, t)));
      s.value = lalaiEs(g);
      s.addEventListener('change', () => { g.lalai_es = s.value; semak(); });
      return s;
    };
    const diMana = (w) => {
      const s = el('select', { class: 'input' }, el('option', { value: '' }, 'Sekali sahaja, langkah Gambar'), pilihanMedanFoto(cfg).map(([k, l, st]) => el('option', { value: k }, (st ? 'Setiap station: ' : 'Laluan kabel: ') + l)));
      s.value = w.medan || '';
      s.addEventListener('change', () => { if (s.value) w.medan = s.value; else delete w.medan; if (s.value && !w.label.trim()) w.label = pilihanMedanFoto(cfg).find((m) => m[0] === s.value)[1]; lukis(); semak(); });
      return s;
    };
    const gambar = kump('Gambar wajib', el('p', { class: 'caption' }, `Perkara yang diikat pada bacaan station diminta di setiap station. Jumlah sekarang: ${bilGambar(cfg)} gambar setiap checklist.`), cfg.foto_wajib.map((w, i) => el('div', { class: 'row' }, el('div', { class: 'grow' }, medan('Perkara ' + (i + 1), teks(w.label, set(w, 'label')))), el('div', { class: 'grow' }, medan('Diambil di', diMana(w))), el('div', { style: 'width:90px' }, medan('Minimum', teks(w.min, set(w, 'min', true), { inputmode: 'numeric' }))),
      cfg.foto_wajib.length > 1 ? el('button', { type: 'button', class: 'btn btn-ghost icon-btn', 'aria-label': 'Buang perkara', onclick: () => { cfg.foto_wajib.splice(i, 1); lukis(); } }, icon('x')) : null)),
    el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => { let n = 1; while (cfg.foto_wajib.some((w) => w.id === 'W' + n)) n++; cfg.foto_wajib.push({ id: 'W' + n, label: '', min: 1 }); lukis(); } }, icon('plus'), 'Tambah perkara'));
    gambar.open = true;
    const oil = had.oil_level;
    append(editor, el('p', { class: 'caption' }, `${buatKatalogSelamat(cfg)} medan. Menyimpan akan cipta versi baharu; checklist lama tak berubah.`), gambar,
      kump('Had amaran', grid(...dua('Voltage 33 kV (kV)', 'volt_kv'), ...dua('SF6 (bar)', 'sf6_bar')), oil ? el('label', { class: 'check' }, (() => { const c = el('input', { type: 'checkbox' }); c.checked = oil.aktif === true; c.addEventListener('change', () => { oil.aktif = c.checked; }); return c; })(), 'Aktifkan had oil level (hanya selepas engineer sahkan jalur graf)') : null),
      kump('Switchgear, charger dan laluan', grid(medan('Tajuk switchgear', teks(cfg.switchgear.tajuk, set(cfg.switchgear, 'tajuk'))), cfg.switchgear.feeder.map((f) => medan('Feeder ' + f.id, teks(f.label, set(f, 'label')))), medan('Tajuk charger', teks(cfg.charger.tajuk, set(cfg.charger, 'tajuk'))), medan('Laluan kabel', teks(cfg.laluan_kabel.label, set(cfg.laluan_kabel, 'label'))), cfg.fap.lamp_test.map((l, i) => medan('Lamp test ' + (i + 1), teks(l, (v) => { cfg.fap.lamp_test[i] = v; semak(); }))))),
      kump(`General Inspection (${cfg.am.length})`, grid(cfg.am.map((a, i) => medan('Item ' + (i + 1), teks(a[1], (v) => { a[1] = v; semak(); }))))),
      cfg.station.map((s, i) => kump(s.label || 'Station ' + s.id, grid(medan('Label', teks(s.label, set(s, 'label'))), medan('Model', teks(s.model, set(s, 'model'))), medan('Inverter nominal output (V AC, pilihan)', teks(s.inverter_vac, (v) => { if (v.trim()) s.inverter_vac = Number(v); else delete s.inverter_vac; semak(); }, { inputmode: 'numeric' }))),
        s.rmu.filter((g) => g.ukur.includes('es')).map((g) => medan(`${g.label}: E/Switch dipilih awal`, pilihEs(g))),
        s.panel.map((q) => el('div', { class: 'form-grid ck-tigalajur' }, medan(`${q.label}: awalan MCCB`, teks(q.mccb.awalan, set(q.mccb, 'awalan'), { maxlength: 8 })), medan('Bilangan MCCB', teks(q.mccb.bilangan, set(q.mccb, 'bilangan', true), { inputmode: 'numeric' })),
          medan('Spare (nombor, koma)', teks((q.mccb.spare || []).join(', '), (v) => { q.mccb.spare = v.split(/[,\s]+/).filter(Boolean).map(Number); semak(); })))),
        cfg.station.length > 1 ? el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { cfg.station.splice(i, 1); lukis(); } }, icon('x'), 'Buang station') : null)),
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => { const c = structuredClone(cfg.station.at(-1)); let n = 1; while (cfg.station.some((s) => String(s.id) === String(n))) n++; c.id = String(n); c.label = 'Station ' + n; cfg.station.push(c); lukis(); } }, icon('plus'), 'Tambah station (salin yang terakhir)'));
    semak();
  }
  lukis();
}
const buatKatalogSelamat = (c) => { try { return buatKatalog(c).length; } catch { return '-'; } };

const bilGambar = (c) => { try { return slotFoto(c).reduce((n, w) => n + (Number(w.min) || 0), 0); } catch { return '-'; } };

function pratonton(cfg) {
  const kat = buatKatalog(cfg), konteks = [...new Set(kat.map((f) => f.konteks))];
  openModal({ title: `Pratonton: ${kat.length} medan`, wide: true, body: el('div', { class: 'stack' }, el('p', { class: 'caption' }, `${kat.filter((f) => f.spare).length} MCCB spare dikunci, ${kat.filter((f) => !f.wajib).length} medan pilihan, ${bilGambar(cfg)} gambar wajib.`),
    konteks.map((k) => { const fs = kat.filter((f) => f.konteks === k); return el('details', { class: 'ck-buka' }, el('summary', null, el('span', { class: 'grow' }, k), badge(String(fs.length))), el('dl', { class: 'ck-kv' }, fs.map((f) => [el('dt', null, f.label), el('dd', null, f.spare ? 'Spare' : (f.pilihan ? f.pilihan.join(' / ') : f.jenis === 'masa' ? 'HH:MM' : f.unit || 'nombor') + (f.had ? `, had ${f.had.min} hingga ${f.had.max}` : '') + (f.wajib ? '' : ' (pilihan)'))]))); }),
    el('p', null, el('strong', null, 'Gambar wajib: '), slotFoto(cfg).map((w) => `${w.label} (${w.min})`).join(', '))) });
}
