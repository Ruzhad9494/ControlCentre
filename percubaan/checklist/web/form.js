// form.js - S-91 Isi checklist dan S-92 Semak & submit (F-90, F-91, F-92, F-93, F-97).
// Setiap perubahan terus disimpan dalam IndexedDB; tiada butang Simpan.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, confirmDialog, busy, badge } from '/shared/ui/components.js';
import { buatKatalog, slotFoto, fotoPerlu, mingguIso, tarikhSah, CUACA, SEBAB_TAK_DIAMBIL } from './fields.js';
import { semakBorang, semakNilai, tandaMedan, tandaCukup, jalurOil, KOD_LABEL, MAKS_CATATAN } from './rules.js';
import { drafts, photos, fotoDraf, buangDraf, uid, ruangHampirPenuh } from './store.js';
import { grafOil } from './grafoil.js';
import { sediaFoto, pilihFoto, imgBuf } from './foto.js';
import { masukBarisan, dataBersih } from './outbox.js';

const FOTO_TAMBAHAN = 10;
const FOTO_ISU = 3;
const FOTO_SLOT = 5;
export const TONA_KOD = { LUAR_HAD: 'danger', STATUS_TAK_OK: 'danger', MCCB_OFF: 'danger', MCCB_TRIP: 'danger', SUIS_BERUBAH: 'warning', BERUBAH: 'warning', TAK_DIAMBIL: 'warning' };

/** Teks nombor -> { v } atau { ralat }. Koma atau titik perpuluhan; "1,900" ditolak kerana boleh jadi 1.9 atau 1900. */
export function bacaNombor(teks, bulat) {
  const s = String(teks).trim().replace(/\s/g, '');
  if (!s) return {};
  if (/^\d{1,3}(,\d{3})+$/.test(s)) return { ralat: `Tulis ${s.replace(/,/g, '')} (tanpa koma) atau ${s.replace(',', '.')} jika perpuluhan` };
  const t = s.replace(',', '.');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return { ralat: 'Mesti nombor' };
  const v = Number(t);
  if (bulat && !Number.isInteger(v)) return { ralat: 'Mesti nombor bulat' };
  return { v };
}

/** Checklist terdahulu yang bertarikh <= tarikh draf. */
export const pilihLepas = (senarai, tarikh) => (senarai || []).find((l) => l.tarikh <= tarikh) || null;

export function langkahDraf(d) {
  const c = d.config;
  const out = [{ id: 'info', nama: 'Maklumat' }, { id: 'main', nama: 'Main substation' }];
  c.station.forEach((s) => out.push({ id: 'stn:' + s.id, nama: s.label }));
  out.push({ id: 'kabel', nama: 'Laluan kabel' }, { id: 'fap', nama: 'Fire alarm' }, { id: 'foto', nama: 'Gambar' });
  if (d.mod !== 'betul') out.push({ id: 'isu', nama: 'Isu' });
  return out;
}

const cukupFoto = (foto, w) => foto.filter((f) => f.jenis === 'wajib' && f.slot === w.id).length >= w.min;

/** Semakan penuh draf di peranti. Sama peraturan dengan server, ditambah teks nombor yang tak sah, gambar dan isu. */
export function semakDraf(d, foto) {
  const kat = buatKatalog(d.config);
  const lepas = pilihLepas(d.lepas, d.tarikh);
  const h = semakBorang(d.config, kat, d.data, lepas && lepas.data);
  const by = Object.fromEntries(kat.map((f) => [f.key, f]));
  const mentah = Object.keys(d.mentah || {}).filter((k) => by[k]);
  h.ralat.push(...mentah.map((k) => ({ key: k, label: by[k].konteks + ' - ' + by[k].label, mesej: `"${d.mentah[k]}" bukan nombor yang sah` })));
  h.kosong = h.kosong.filter((k) => !mentah.includes(k));
  h.foto = d.mod === 'betul' ? [] : fotoPerlu(d.config, d.data).filter((w) => !cukupFoto(foto, w));
  h.isu = d.isu_baharu.filter((i) => !i.butiran.trim() || !i.criticality);
  h.info = [];
  if (!tarikhSah(d.tarikh)) h.info.push('Tarikh belum sah');
  else if (d.tarikh > todayIso()) h.info.push('Tarikh tak boleh masa depan');
  if (d.mod === 'betul' && !String(d.sebab || '').trim()) h.info.push('Sebab pembetulan belum diisi');
  h.masalah = h.ralat.length + h.kosong.length + h.tiada_catatan.length + h.foto.length + h.isu.length + h.info.length;
  return { ...h, kat, by, lepas };
}

/** Mulakan draf baharu dari pek offline plant. */
export async function draftBaharu(app, pek) {
  const d = {
    id: uid(), client_req_id: uid(), user_key: app.userKey, mod: 'baharu', status: 'draf', plant_code: pek.plant.plant_code, plant_nama: pek.plant.nama,
    config_id: pek.config_id, config: pek.config, lepas: pek.lepas, isu_lama: pek.isu, tarikh: todayIso(), saksi: '', cuaca: '', data: {}, mentah: {}, isu_baharu: [], isu_log: {}, dicipta: Date.now(), diubah: Date.now(),
  };
  buatKatalog(pek.config).forEach((f) => { if (f.lalai) d.data[f.key] = { v: f.lalai }; });
  await drafts.put(d);
  return d;
}

/** Draf pembetulan dari rekod sedia ada (S-94 > Betulkan). */
export async function draftBetul(app, r) {
  const d = {
    id: 'betul-' + r.checklist_id, client_req_id: uid(), user_key: app.userKey, mod: 'betul', status: 'draf', checklist_id: r.checklist_id, versi: r.versi, plant_code: r.plant_code, plant_nama: r.plant.nama,
    config_id: r.config_id, config: r.config, lepas: r.lepas ? [r.lepas] : [], isu_lama: [], tarikh: r.tarikh, saksi: r.saksi, sebab: '', cuaca: '', data: structuredClone(r.data), mentah: {}, isu_baharu: [], isu_log: {},
    foto_sedia: r.foto.filter((f) => f.jenis === 'tambahan').length, dicipta: Date.now(), diubah: Date.now(),
  };
  await buangDraf(d.id);
  await drafts.put(d);
  return d;
}

// ------------------------------------------------------------------ penyimpan: satu tulisan pada satu masa, tiada perubahan hilang
let tulisan = Promise.resolve();
/** Tunggu simpanan terakhir siap. WAJIB sebelum baca draf: jika tidak, skrin seterusnya boleh dapat draf lama dan menimpa isian terkini. */
export const siapSimpan = () => tulisan;
function penyimpan(d, papar) {
  let lari = null, kotor = false;
  const tulis = async () => {
    do {
      kotor = false;
      d.diubah = Date.now();
      papar('Menyimpan...');
      await drafts.put(d);
    } while (kotor);
    papar('Disimpan dalam peranti');
  };
  return () => {
    kotor = true;
    if (!lari) lari = tulis().catch(() => papar('Gagal simpan. Ruang telefon mungkin penuh.', true)).finally(() => { lari = null; });
    tulisan = lari;
    return lari;
  };
}

// ------------------------------------------------------------------ komponen kecil
function segmen(nama, pilihan, nilai, onPilih, takOk = []) {
  const g = el('div', { class: 'ck-seg', role: 'group', 'aria-label': nama });
  const lukis = (v) => [...g.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
  pilihan.forEach((p) => g.append(el('button', { type: 'button', class: takOk.includes(p) ? 'teruk' : '', dataset: { v: p }, onclick: (e) => {
    const v = e.currentTarget.getAttribute('aria-pressed') === 'true' ? undefined : p;
    lukis(v); onPilih(v);
  } }, p)));
  lukis(nilai);
  return g;
}

function lepasTeks(f, lepas) {
  const l = lepas && lepas.data[f.key];
  if (!l) return null;
  return `Lepas: ${l.v}${f.unit && !f.oil ? ' ' + f.unit : ''} (${formatDate(lepas.tarikh).slice(0, 5)})`;
}

// ------------------------------------------------------------------ S-91
export async function renderIsi(view, app, id, params) {
  await siapSimpan();
  const d = await drafts.get(id);
  if (!d || d.user_key !== app.userKey) { append(view, el('div', { class: 'alert alert-warning' }, 'Draf ini tiada dalam peranti. Mungkin sudah dihantar.'), el('a', { class: 'btn', href: '#/' }, 'Ke Utama')); return; }
  if (d.status === 'hantar') { append(view, el('div', { class: 'alert alert-info' }, 'Checklist ini sudah dalam barisan hantar.'), el('a', { class: 'btn', href: '#/' }, 'Ke Utama')); return; }
  d.mentah = d.mentah || {};
  const kat = buatKatalog(d.config);
  const by = Object.fromEntries(kat.map((f) => [f.key, f]));
  const steps = langkahDraf(d);
  const kini = Math.max(0, steps.findIndex((s) => s.id === params.get('l')));
  const step = steps[kini];
  const simpanInfo = el('span', { class: 'caption', role: 'status' }, 'Disimpan dalam peranti');
  const simpan = penyimpan(d, (t, ralat) => { simpanInfo.textContent = t; simpanInfo.classList.toggle('ck-ralat', !!ralat); });
  const lepas = pilihLepas(d.lepas, d.tarikh);
  const slot = d.mod === 'betul' ? [] : slotFoto(d.config);
  const segarFoto = new Map();     // id petak -> { key, lukis } gambar wajib yang melekat pada medan
  const segar = new Map();          // key -> fungsi lukis semula tanda medan itu

  function tetap(key, patch) {
    const n = { ...(d.data[key] || {}), ...patch };
    for (const k of Object.keys(n)) if (n[k] === undefined || n[k] === '') delete n[k];
    if (Object.keys(n).length) d.data[key] = n; else delete d.data[key];
    simpan();
    segar.get(key)?.();
    if ('x' in patch) segarFoto.forEach((s) => { if (s.key === key) s.lukis(); });
    kat.forEach((f) => { if (f.oil === key) segar.get(f.key)?.(); });
    bar.kira();
  }

  /** Kotak catatan bawah medan bertanda. Dibina semula hanya bila sebab berubah, supaya fokus menaip tak hilang. */
  function kotakTanda(f, onSebab) {
    const box = el('div', { class: 'ck-tanda', hidden: true });
    let cap = null;
    const lukis = () => {
      const t = tandaMedan(d.config, f, d.data, lepas && lepas.data);
      const baru = t ? t.kod + '|' + t.sebab : '';
      onSebab?.(t);
      if (baru !== cap) {
        cap = baru;
        clear(box);
        box.hidden = !t || (t.kod === 'TAK_DIAMBIL' && !t.perlu);
        if (!box.hidden) {
          box.className = 'ck-tanda ' + TONA_KOD[t.kod];
          const ta = el('textarea', { class: 'input', rows: 2, maxlength: MAKS_CATATAN, placeholder: 'Sebab atau tindakan', 'aria-label': 'Catatan ' + f.label });
          ta.value = d.data[f.key]?.c || '';
          ta.addEventListener('input', () => tetap(f.key, { c: ta.value }));
          append(box, el('div', { class: 'ck-sebab' }, icon('triangle-alert'), el('span', null, f.mccb ? `${f.label}: ${KOD_LABEL[t.kod]}` : t.sebab)), el('label', { class: 'caption' }, 'Catatan wajib'), ta);
        }
      }
      box.classList.toggle('kurang', !!t && !tandaCukup(t));
    };
    segar.set(f.key, lukis);
    return { box, lukis };
  }

  /** Satu medan penuh: label, input, bacaan lepas, tak dapat diambil, catatan. */
  function medan(f, label = f.label) {
    const wrap = el('div', { class: 'ck-medan', id: 'm-' + f.key, dataset: { key: f.key } });
    const tubuh = el('div');
    const ralat = el('div', { class: 'err', role: 'alert' });
    const nota = el('div', { class: 'caption' }, f.lalai && d.mod !== 'betul' ? `Dipilih awal: ${f.lalai}. Tukar jika keadaan sebenar lain.` : null);
    const graf = f.oil ? el('div') : null;
    const komen = f.komen ? komenPilihan(f) : null;
    const { box, lukis } = kotakTanda(f, (t) => {
      wrap.classList.toggle('bertanda', !!t && t.kod !== 'TAK_DIAMBIL');
      if (komen && document.activeElement !== komen.firstChild) komen.firstChild.value = d.data[f.key]?.c || '';
      if (f.oil) {
        const j = jalurOil(d.config, d.data[f.oil]?.v), v = d.data[f.key]?.v;
        clear(graf).append(grafOil(d.config, [{ label: f.konteks, suhu: d.data[f.oil]?.v, level: v }]));
        nota.textContent = j ? `Jalur graf pada suhu ini: ${j.min} hingga ${j.max}${j.aktif ? '' : ' (anggaran, belum disahkan)'}${!j.aktif && v !== undefined && (v < j.min || v > j.max) ? '. Bacaan di luar jalur' : ''}` : '';
      }
    });
    const setMentah = (teks, m) => { if (m) d.mentah[f.key] = teks; else delete d.mentah[f.key]; ralat.textContent = m || ''; wrap.classList.toggle('salah', !!m); };

    function lukisInput() {
      clear(tubuh);
      const c = d.data[f.key] || {};
      if (c.x) {
        append(tubuh, el('div', { class: 'ck-x' }, icon('minus'), el('span', { class: 'grow' }, 'Tak dapat diambil: ' + c.x),
          el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { tetap(f.key, { x: undefined, c: undefined }); lukisInput(); } }, 'Batal')));
        return;
      }
      if (f.jenis === 'pilih') append(tubuh, segmen(f.konteks + ' ' + f.label, f.pilihan, c.v, (v) => tetap(f.key, { v }), f.tak_ok));
      else if (f.jenis === 'masa') {
        const i = el('input', { class: 'input ck-num', type: 'time', 'aria-label': f.konteks + ' ' + f.label });
        i.value = c.v || '';
        i.addEventListener('input', () => tetap(f.key, { v: i.value || undefined }));
        append(tubuh, el('div', { class: 'ck-baris' }, i, el('button', { type: 'button', class: 'btn btn-secondary', onclick: () => {
          const n = new Date(); i.value = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); tetap(f.key, { v: i.value });
        } }, 'Sekarang')));
      } else {
        const i = el('input', { class: 'input ck-num', type: 'text', inputmode: f.jenis === 'integer' ? 'numeric' : f.julat.min < 0 ? 'text' : 'decimal', autocomplete: 'off', enterkeyhint: 'next', 'aria-label': f.konteks + ' ' + f.label });
        i.value = d.mentah[f.key] ?? (c.v === undefined ? '' : String(c.v));
        const baca = () => {
          const r = bacaNombor(i.value, f.jenis === 'integer');
          const m = r.ralat || (r.v !== undefined ? semakNilai(f, { v: r.v }) : '');
          setMentah(i.value, m);
          tetap(f.key, { v: m ? undefined : r.v });
        };
        i.addEventListener('input', baca);
        if (d.mentah[f.key] !== undefined) { const r = bacaNombor(i.value, f.jenis === 'integer'); setMentah(i.value, r.ralat || semakNilai(f, { v: r.v })); }
        append(tubuh, el('div', { class: 'ck-unit' }, i, f.unit ? el('span', null, f.unit) : null));
      }
    }
    const takAmbil = () => openModal({
      title: 'Tak dapat diambil', body: el('div', { class: 'stack' }, el('p', { class: 'muted' }, f.konteks + ' - ' + f.label),
        SEBAB_TAK_DIAMBIL.map((s) => el('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: () => { setMentah('', ''); tetap(f.key, { v: undefined, c: undefined, x: s }); lukisInput(); m.close(); } }, s))),
    });
    let m;
    append(wrap,
      el('div', { class: 'ck-label' }, el('span', null, label, f.wajib ? null : el('span', { class: 'caption' }, ' (pilihan)'))),
      tubuh, ralat, nota,
      el('div', { class: 'ck-bawah' }, el('span', { class: 'caption' }, lepasTeks(f, lepas)), el('button', { type: 'button', class: 'ck-pautan', onclick: () => { m = takAmbil(); } }, 'Tak dapat diambil')),
      box,
      graf,
      komen,
      slot.filter((w) => w.key === f.key).map((w) => el('div', { class: 'ck-slot', id: 'm-foto-' + w.id }, el('strong', null, icon('image'), 'Gambar wajib'), petakSlot(w))));
    lukisInput();
    lukis();
    return wrap;
  }

  /** Komen pilihan (12 item am). Disorok bila medan bertanda, kerana kotak catatan sudah terbuka. */
  function komenPilihan(f) {
    const i = el('input', { class: 'input', type: 'text', maxlength: MAKS_CATATAN, placeholder: 'Komen (pilihan)', 'aria-label': 'Komen ' + f.label });
    i.value = d.data[f.key]?.c || '';
    i.addEventListener('input', () => tetap(f.key, { c: i.value }));
    return el('div', { class: 'ck-komen' }, i);
  }

  function notaRingkas(key, label) {
    const i = el('input', { class: 'input', type: 'text', maxlength: MAKS_CATATAN, placeholder: 'Abnormality (pilihan)', 'aria-label': label });
    i.value = d.data[key]?.c || '';
    i.addEventListener('input', () => tetap(key, { c: i.value }));
    return el('div', { class: 'ck-medan', id: 'm-' + key }, i);
  }

  const kad = (tajuk, isi, cls = '') => el('section', { class: 'card ck-kad ' + cls }, el('h3', null, tajuk), isi);
  const punya = (awalan) => kat.filter((f) => f.key.startsWith(awalan));
  const tiga = (tajuk, fs) => el('fieldset', { class: 'ck-tiga' }, el('legend', null, tajuk), fs.map((f) => medan(f, f.fasa)));

  function mccb(fs, tajuk) {
    const wrap = el('div', { class: 'ck-mccb' });
    const grid = el('div', { class: 'ck-grid' });
    const bawah = el('div', { class: 'stack' });
    const senarai = [];
    const petak = new Map();
    const lukisPetak = (f) => {
      const b = petak.get(f.key), v = d.data[f.key]?.v, x = d.data[f.key]?.x;
      b.className = 'ck-petak ' + (x ? 'x' : v ? v.toLowerCase() : '');
      clear(b).append(el('strong', null, f.label), el('span', null, f.spare ? 'Spare' : x ? 'Tak diambil' : v || 'Belum'));
      if (f.spare) b.append(icon('lock'));
    };
    const lukisSama = () => {
      const ada = fs.filter((f) => { const t = !f.spare && tandaMedan(d.config, f, d.data, null); return t && t.perlu; });
      const c = ada.map((f) => d.data[f.key]?.c).find(Boolean);
      sama.hidden = ada.length < 2 || !c || ada.every((f) => d.data[f.key]?.c === c);
    };
    const sama = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', hidden: true, onclick: () => {
      const ada = fs.filter((f) => { const t = !f.spare && tandaMedan(d.config, f, d.data, null); return t && t.perlu; });
      const c = ada.map((f) => d.data[f.key]?.c).find(Boolean);
      ada.forEach((f) => { if (!d.data[f.key].c) tetap(f.key, { c }); });
      senarai.forEach((s) => s.paksa());
    } }, icon('copy'), 'Guna catatan sama untuk yang kosong');
    const pilih = (f) => {
      const set = (p) => { tetap(f.key, { x: undefined, c: d.data[f.key]?.c, v: undefined, ...p }); if (p.v === 'On') tetap(f.key, { c: undefined }); m.close(); };
      const m = openModal({ title: f.label, body: el('div', { class: 'stack' },
        el('div', { class: 'ck-besar' }, f.pilihan.map((p) => el('button', { type: 'button', class: 'btn ' + (p === 'On' ? '' : p === 'Off' ? 'btn-dark' : 'btn-danger'), onclick: () => set({ v: p }) }, p))),
        el('p', { class: 'caption' }, 'Tak dapat diperiksa:'),
        SEBAB_TAK_DIAMBIL.map((s) => el('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: () => set({ x: s }) }, s))) });
    };
    fs.forEach((f) => {
      const b = el('button', { type: 'button', id: 'm-' + f.key, disabled: f.spare, onclick: () => pilih(f) });
      petak.set(f.key, b);
      grid.append(b);
      lukisPetak(f);
      if (f.spare) return;
      let k = kotakTanda(f);
      const bekas = el('div', null, k.box);
      bawah.append(bekas);
      const lukis = () => { k.lukis(); lukisPetak(f); lukisSama(); };
      segar.set(f.key, lukis);
      senarai.push({ paksa: () => { k = kotakTanda(f); clear(bekas).append(k.box); segar.set(f.key, lukis); lukis(); } });
      lukis();
    });
    append(wrap, el('div', { class: 'row-between' }, el('strong', null, tajuk), el('button', { type: 'button', class: 'btn btn-secondary', onclick: () => {
      fs.forEach((f) => { if (!f.spare && !d.data[f.key]) tetap(f.key, { v: 'On' }); });
    } }, icon('check'), 'Semua On')), el('p', { class: 'caption' }, 'Semua On isi petak yang masih kosong sahaja. Tekan petak untuk tukar ke Off atau Trip.'), grid, sama, bawah);
    return wrap;
  }

  // ---------------------------------------------------------------- langkah
  const foto = await fotoDraf(id);
  const LANGKAH = {
    info() {
      const w = el('strong', { class: 'num' });
      const lukisMinggu = () => { const m = tarikhSah(d.tarikh) ? mingguIso(d.tarikh) : null; w.textContent = m ? `Minggu ${m.minggu}, ${m.tahun} (${formatDate(m.mula)} hingga ${formatDate(new Date(Date.parse(m.mula) + 6 * 864e5).toISOString().slice(0, 10))})` : '-'; };
      const t = el('input', { class: 'input', type: 'date', max: todayIso(), id: 'ck-tarikh', disabled: d.mod === 'betul' });
      t.value = d.tarikh;
      t.addEventListener('change', () => { d.tarikh = t.value; lukisMinggu(); simpan(); });
      const s = el('input', { class: 'input', type: 'text', maxlength: 100, id: 'ck-saksi', autocomplete: 'off' });
      s.value = d.saksi || '';
      s.addEventListener('input', () => { d.saksi = s.value; simpan(); });
      lukisMinggu();
      const cuaca = segmen('Cuaca', CUACA, d.cuaca, (v) => {
        const lama = d.cuaca;
        d.cuaca = v || '';
        // Isi cuaca setiap transformer yang belum dipilih, atau yang masih ikut pilihan lama
        d.config.station.forEach((st) => { const k = `stn.${st.id}.tx.cuaca`; const c = d.data[k]?.v; if (!c || c === lama) tetap(k, { v }); });
        simpan();
      });
      let sebab = null;
      if (d.mod === 'betul') {
        const x = el('textarea', { class: 'input', maxlength: 300, id: 'ck-sebab', rows: 2 });
        x.value = d.sebab || '';
        x.addEventListener('input', () => { d.sebab = x.value; simpan(); });
        sebab = el('div', { class: 'field' }, el('label', { for: 'ck-sebab' }, 'Sebab pembetulan ', el('span', { class: 'req' }, '*')), x);
      }
      return kad(d.mod === 'betul' ? 'Betulkan ' + d.checklist_id : 'Maklumat checklist', el('div', { class: 'stack' },
        sebab,
        el('div', { class: 'form-grid two' },
          el('div', { class: 'field' }, el('label', { for: 'ck-tarikh' }, 'Tarikh'), t, el('span', { class: 'hint' }, w)),
          el('div', { class: 'field' }, el('span', { class: 'label' }, 'Chargeman In-Charge'), el('div', { class: 'ck-tetap' }, d.mod === 'betul' ? 'Kekal seperti rekod asal' : app.me.staff.nama))),
        d.mod === 'betul' ? null : el('div', { class: 'field' }, el('span', { class: 'label' }, 'Cuaca'), cuaca, el('span', { class: 'hint' }, 'Diisi untuk semua transformer. Boleh ditukar di setiap station.')),
        el('div', { class: 'field' }, el('label', { for: 'ck-saksi' }, 'Witnessed By (pilihan)'), s),
        el('p', { class: 'caption' }, lepas ? `Bacaan dibanding dengan checklist ${formatDate(lepas.tarikh)}.` : 'Tiada checklist terdahulu untuk dibanding.')));
    },
    main() {
      const c = d.config;
      const suis = (fd) => {
        const p = 'swg.' + fd.id + '.', g = (k) => medan(by[p + k]);
        return kad(fd.label, el('div', { class: 'stack' }, el('div', { class: 'ck-dua' }, g('cb'), g('heater'), g('vind'), fd.relay.map((r) => medan(by[p + 'relay.' + r]))),
          tiga('Voltage (kV)', ['v_ry', 'v_yb', 'v_br'].map((k) => by[p + k])), tiga('Current (A)', ['i_r', 'i_y', 'i_b'].map((k) => by[p + k])),
          el('div', { class: 'ck-dua' }, g('mw'), g('counter'), g('spring'), g('mcb'))));
      };
      const ch = c.charger;
      return [el('h3', { class: 'ck-tajuk' }, c.switchgear.tajuk), el('div', { class: 'ck-lebar' }, c.switchgear.feeder.map(suis)),
        kad(ch.tajuk, el('div', { class: 'stack' }, ch.float_vdc || ch.boost_vdc ? el('p', { class: 'caption' }, `Rujukan: Float ${ch.float_vdc ?? '-'} V DC, Boost ${ch.boost_vdc ?? '-'} V DC`) : null, el('div', { class: 'ck-dua' }, punya('chg.').map((f) => medan(f))))),
        kad('General Inspection', el('div', { class: 'ck-dua' }, punya('am.').map((f) => medan(f))))];
    },
    stn(st) {
      const b = `stn.${st.id}.`;
      const ls = kat.filter((f) => f.langkah === 'stn:' + st.id);
      return [
        el('h3', { class: 'ck-tajuk' }, 'MV Room', st.model ? el('span', { class: 'caption' }, ' ' + st.model) : null),
        el('div', { class: 'ck-rmu' }, st.rmu.map((g) => kad(g.label, el('div', { class: 'stack' }, punya(`${b}rmu.${g.id}.`).map((f) => medan(f)), notaRingkas(`${b}rmu.${g.id}.nota`, 'Abnormality ' + g.label))))),
        kad('RMU am', el('div', { class: 'ck-dua' }, ['sf6', 'sf6_bar', 'relay', 'mvroom'].map((k) => medan(by[b + k])))),
        el('div', { class: 'ck-lebar' }, st.panel.map((p) => {
          const k = `${b}lv.${p.id}.`;
          return kad(p.label, el('div', { class: 'stack' }, el('div', { class: 'ck-dua' }, ls.filter((f) => f.key.startsWith(k) && !f.mccb).map((f) => medan(f))), p.mccb.bilangan ? mccb(ls.filter((f) => f.mccb === k + 'mccb'), 'Inverter MCCB') : null));
        })),
        kad('Transformer' + (st.tx?.kva ? ` ${st.tx.kva} kVA` : ''), el('div', { class: 'stack' }, el('div', { class: 'ck-dua' }, punya(b + 'tx.').map((f) => medan(f))), notaRingkas(b + 'tx.nota', 'Abnormality transformer'))),
      ];
    },
    kabel: () => kad('Laluan kabel: ' + d.config.laluan_kabel.label, el('div', { class: 'stack' }, punya('kabel.').map((f) => medan(f)))),
    fap: () => kad('Fire Alarm Panel', el('div', { class: 'ck-dua' }, punya('fap.').map((f) => medan(f)))),
    foto: langkahFoto,
    isu: langkahIsu,
  };

  // ---------------------------------------------------------------- langkah 6: gambar
  async function tambahFoto(files, medanFoto, lukis) {
    for (const file of files) {
      try {
        if (await ruangHampirPenuh()) toast('Ruang simpanan telefon hampir penuh. Hantar checklist lama dahulu.', 'warning', 7000);
        const f = { id: uid(), draft_id: d.id, kapsyen: '', dicipta: Date.now(), siap: false, ...medanFoto, ...(await sediaFoto(file)) };
        await photos.put(f);
        foto.push(f);
        lukis();
        bar.kira();
      } catch (e) { toast(e.name === 'QuotaExceededError' ? 'Ruang telefon penuh. Bacaan masih selamat, tetapi gambar ini tak disimpan.' : e.message, 'danger', 7000); }
    }
  }
  function kadGambar(f, lukis, kapsyen) {
    const buang = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async () => {
      if (!(await confirmDialog('Buang gambar?', 'Gambar ini akan dipadam dari checklist.', { danger: true, okLabel: 'Buang' }))) return;
      await photos.del(f.id); foto.splice(foto.indexOf(f), 1); lukis(); bar.kira();
    } }, icon('x'), 'Buang');
    let k = null;
    if (kapsyen) {
      k = el('input', { class: 'input', type: 'text', maxlength: 200, placeholder: 'Kapsyen (pilihan)', 'aria-label': 'Kapsyen gambar' });
      k.value = f.kapsyen;
      k.addEventListener('change', () => { f.kapsyen = k.value; photos.put(f); });
    }
    return el('div', { class: 'ck-foto' }, imgBuf(f.buf, f.kapsyen || 'Gambar checklist'), k, buang);
  }
  /** Galeri + kamera untuk satu gambar wajib. Dipakai di bawah medan (langkah station) dan dalam langkah Gambar. */
  function petakSlot(w) {
    const isi = el('div', { class: 'stack' });
    const lukis = () => {
      const ada = foto.filter((f) => f.jenis === 'wajib' && f.slot === w.id);
      clear(isi);
      append(isi, ada.length ? el('div', { class: 'ck-galeri' }, ada.map((f) => kadGambar(f, lukis))) : null,
        ada.length < FOTO_SLOT ? pilihFoto({ label: w.label, banyak: true, onFile: (x) => tambahFoto(x.slice(0, FOTO_SLOT - ada.length), { jenis: 'wajib', slot: w.id }, lukis) }) : null,
        el('span', { class: 'caption' }, !w.key || !d.data[w.key]?.x ? (ada.length >= w.min ? `Lengkap. Boleh tambah hingga ${FOTO_SLOT} gambar` : `Perlu ${w.min - ada.length} gambar lagi`) : 'Tak wajib: bacaan ini tak dapat diambil'));
    };
    lukis();
    if (w.key) segarFoto.set(w.id, { key: w.key, lukis });
    return isi;
  }
  function langkahFoto() {
    const out = [];
    if (slot.length) {
      const kump = [...new Set(slot.map((w) => w.langkah))];
      out.push(el('p', { class: 'muted' }, 'Gambar yang diambil di sebelah bacaan (station dan laluan kabel) muncul di sini juga. Ambil gambar peralatan sahaja, elak wajah orang.'),
        kump.map((l) => [l === 'foto' ? null : el('h3', { class: 'ck-tajuk' }, steps.find((s) => s.id === l)?.nama), el('div', { class: 'ck-rmu' }, slot.filter((w) => w.langkah === l).map((w) => {
          const k = kad(w.nama, petakSlot(w));
          k.id = 'm-foto-' + w.id;
          return k;
        }))]));
    }
    const isi = el('div', { class: 'stack' });
    const had = FOTO_TAMBAHAN - (d.foto_sedia || 0);
    const lukis = () => {
      const ada = foto.filter((f) => f.jenis === 'tambahan');
      clear(isi);
      append(isi, ada.length ? el('div', { class: 'ck-galeri' }, ada.map((f) => kadGambar(f, lukis, true))) : null,
        ada.length < had ? pilihFoto({ label: 'Gambar tambahan', banyak: true, onFile: (x) => tambahFoto(x.slice(0, had - ada.length), { jenis: 'tambahan' }, lukis) }) : null,
        el('span', { class: 'caption' }, `${ada.length + (d.foto_sedia || 0)} daripada ${FOTO_TAMBAHAN}`));
    };
    lukis();
    out.push(kad('Gambar tambahan (pilihan)', isi));
    return out;
  }

  // ---------------------------------------------------------------- langkah 7: isu
  function langkahIsu() {
    const lama = kad('Isu sedia ada (Existing)', d.isu_lama.length ? el('div', { class: 'stack' }, d.isu_lama.map((i) => {
      const c = el('input', { class: 'input', type: 'text', maxlength: 500, placeholder: 'Keadaan minggu ini (pilihan)', 'aria-label': 'Keadaan ' + i.issue_id });
      c.value = d.isu_log[i.issue_id] || '';
      c.addEventListener('input', () => { d.isu_log[i.issue_id] = c.value; simpan(); });
      return el('div', { class: 'ck-isu' }, el('div', { class: 'row' }, badge(i.criticality, { High: 'danger', Medium: 'warning' }[i.criticality] || ''), el('span', { class: 'caption' }, `${i.issue_id}, ${i.status}`)), el('p', null, i.butiran), c);
    })) : el('p', { class: 'muted' }, 'Tiada isu terbuka untuk plant ini.'));

    const isi = el('div', { class: 'stack' });
    const bertanda = semakBorang(d.config, kat, d.data, lepas && lepas.data).tanda;
    const lukis = () => {
      clear(isi);
      d.isu_baharu.forEach((i, n) => {
        const t = el('textarea', { class: 'input', maxlength: 1000, rows: 3, 'aria-label': 'Butiran isu' });
        t.value = i.butiran;
        t.addEventListener('input', () => { i.butiran = t.value; simpan(); bar.kira(); });
        const s = el('select', { class: 'input', 'aria-label': 'Medan berkaitan' }, el('option', { value: '' }, 'Tiada medan berkaitan'), bertanda.map((x) => el('option', { value: x.key }, x.label)),
          i.key && !bertanda.some((x) => x.key === i.key) ? el('option', { value: i.key }, by[i.key]?.label || i.key) : null);
        s.value = i.key || '';
        s.addEventListener('change', () => { i.key = s.value; simpan(); });
        const f = foto.filter((x) => x.jenis === 'isu' && x.isu_id === i.client_req_id);
        append(isi, el('div', { class: 'ck-isu', id: 'm-isu-' + i.client_req_id },
          el('div', { class: 'row-between' }, el('strong', null, `Isu baharu ${n + 1}`), el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async () => {
            if (!(await confirmDialog('Buang isu?', 'Isu ini dan gambarnya akan dipadam dari draf.', { danger: true, okLabel: 'Buang' }))) return;
            for (const x of f) { await photos.del(x.id); foto.splice(foto.indexOf(x), 1); }
            d.isu_baharu.splice(n, 1); simpan(); lukis(); bar.kira();
          } }, icon('x'), 'Buang')),
          el('div', { class: 'field' }, el('span', { class: 'label' }, 'Butiran ', el('span', { class: 'req' }, '*')), t),
          el('div', { class: 'field' }, el('span', { class: 'label' }, 'Criticality ', el('span', { class: 'req' }, '*')), segmen('Criticality', ['Low', 'Medium', 'High'], i.criticality, (v) => { i.criticality = v || ''; simpan(); bar.kira(); }, ['High'])),
          el('div', { class: 'field' }, el('span', { class: 'label' }, 'Medan berkaitan'), s),
          f.length ? el('div', { class: 'ck-galeri' }, f.map((x) => kadGambar(x, lukis))) : null,
          f.length < FOTO_ISU ? pilihFoto({ label: 'Gambar isu', banyak: true, onFile: (x) => tambahFoto(x.slice(0, FOTO_ISU - f.length), { jenis: 'isu', isu_id: i.client_req_id }, lukis) }) : null));
      });
      append(isi, el('button', { type: 'button', class: 'btn btn-secondary', disabled: d.isu_baharu.length >= 20, onclick: () => { d.isu_baharu.push({ client_req_id: uid(), butiran: '', criticality: '', key: '' }); simpan(); lukis(); } }, icon('plus'), 'Tambah isu'));
    };
    lukis();
    return [lama, kad('Isu baharu (New)', isi)];
  }

  // ---------------------------------------------------------------- bar langkah
  const bar = (() => {
    const nav = el('nav', { class: 'ck-langkah', 'aria-label': 'Langkah checklist' });
    const kira = () => {
      steps.forEach((s, i) => {
        const fs = kat.filter((f) => f.langkah === s.id && !f.spare);
        let t = '', siap = false;
        if (fs.length) { const n = fs.filter((f) => d.data[f.key]?.v !== undefined || d.data[f.key]?.x).length; t = `${n}/${fs.length} diisi`; siap = fs.every((f) => !f.wajib || d.data[f.key]?.v !== undefined || d.data[f.key]?.x); }
        const perlu = slot.length ? fotoPerlu(d.config, d.data) : [], w = s.id === 'foto' ? perlu : perlu.filter((x) => x.langkah === s.id), n = w.filter((x) => cukupFoto(foto, x)).length;
        if (w.length) { t = s.id === 'foto' ? `${n}/${w.length} wajib` : `${t}, ${n}/${w.length} gambar`; siap = (siap || s.id === 'foto') && n === w.length; }
        if (s.id === 'isu') t = `${d.isu_lama.length + d.isu_baharu.length} isu`;
        const a = nav.children[i];
        clear(a).append(el('strong', null, siap ? icon('check') : null, s.nama), el('span', null, t || ' '));
        a.classList.toggle('siap', siap);
      });
    };
    steps.forEach((s, i) => nav.append(el('a', { href: `#/isi/${d.id}?l=${s.id}`, 'aria-current': i === kini ? 'step' : null })));
    return { nav, kira };
  })();

  const isi = step.id.startsWith('stn:') ? LANGKAH.stn(d.config.station.find((s) => 'stn:' + s.id === step.id)) : LANGKAH[step.id]();
  const pergi = (i) => (i < steps.length ? `#/isi/${d.id}?l=${steps[i].id}` : `#/semak/${d.id}`);
  append(view,
    el('div', { class: 'row-between ck-kepala' }, el('div', null, el('h1', null, d.plant_nama), simpanInfo), el('a', { class: 'btn btn-secondary btn-sm', href: '#/' }, 'Sambung nanti')),
    d.ralat ? el('div', { class: 'alert alert-danger' }, icon('triangle-alert'), 'Penghantaran ditolak: ' + d.ralat) : null,
    bar.nav, el('h2', { class: 'ck-h2' }, step.nama), el('div', { class: 'stack ck-isi' }, isi),
    el('div', { class: 'ck-bawahan' },
      kini ? el('a', { class: 'btn btn-secondary', href: pergi(kini - 1) }, icon('chevron-left'), 'Kembali') : el('span'),
      el('a', { class: 'btn', href: pergi(kini + 1) }, kini === steps.length - 1 ? 'Semak & submit' : 'Seterusnya', icon('chevron-right'))));
  bar.kira();
  const aktif = bar.nav.children[kini];
  bar.nav.scrollLeft = aktif.offsetLeft - bar.nav.offsetLeft - 16;
  const k = params.get('k');
  if (k) {
    const m = document.getElementById('m-' + k);
    if (m) { m.scrollIntoView({ block: 'center' }); m.classList.add('ck-sorot'); (m.matches('button') ? m : m.querySelector('input, button, textarea'))?.focus({ preventScroll: true }); }
  }
}

// ------------------------------------------------------------------ S-92
export async function renderSemak(view, app, id) {
  await siapSimpan();
  const d = await drafts.get(id);
  if (!d || d.user_key !== app.userKey || d.status === 'hantar') { append(view, el('div', { class: 'alert alert-info' }, d ? 'Checklist ini sudah dalam barisan hantar.' : 'Draf ini tiada dalam peranti.'), el('a', { class: 'btn', href: '#/' }, 'Ke Utama')); return; }
  const foto = await fotoDraf(id);
  const h = semakDraf(d, foto);
  const ke = (key, l) => `#/isi/${id}?l=${l || h.by[key]?.langkah || 'info'}&k=${encodeURIComponent(key)}`;
  const blok = (tajuk, list) => (list.length ? el('section', { class: 'card ck-kad' }, el('h3', null, `${tajuk} (${list.length})`), el('ul', { class: 'ck-senarai' }, list.map(([teks, href, sub]) => el('li', null, el('a', { href }, el('span', { class: 'grow' }, teks, sub ? el('span', { class: 'caption' }, sub) : null), icon('chevron-right')))))) : null);
  const nama = (k) => (h.by[k] ? `${h.by[k].konteks}: ${h.by[k].label}` : k);
  const baharu = d.mod !== 'betul';

  const hantar = el('button', { class: 'btn', type: 'button', disabled: h.masalah > 0 }, icon('upload'), baharu ? 'Submit checklist' : 'Simpan pembetulan');
  hantar.addEventListener('click', () => busy(hantar, async () => {
    if (!baharu) return betulkan();
    d.diisi_pada = Date.now();
    delete d.ralat;
    await masukBarisan(d);
    if (app.online()) location.hash = '#/hantar/' + d.id;
    else { toast('Disimpan dalam telefon. Akan dihantar bila ada line dan app dibuka.', 'warning', 8000); location.hash = '#/'; }
  }));
  async function betulkan() {
    try {
      const r = await app.call('correctChecklist', { checklist_id: d.checklist_id, versi: d.versi, data: dataBersih(d), saksi: d.saksi, sebab: d.sebab });
      if (foto.length) { await masukBarisan(d, 'foto', { checklist_id: d.checklist_id, isu: {} }); location.hash = '#/hantar/' + d.id; } else { await buangDraf(d.id); location.hash = '#/rekod/' + r.checklist_id; }
      toast('Pembetulan disimpan sebagai versi ' + r.versi + '.', 'success');
    } catch (e) { toast(e.status === 0 ? 'Pembetulan perlukan internet. Draf masih disimpan.' : e.message, 'danger', 8000); }
  }

  // Banyak medan kosong: kumpul ikut langkah supaya senarai tak panjang
  const kosong = h.kosong.length ? el('section', { class: 'card ck-kad' }, el('h3', null, `Belum diisi (${h.kosong.length})`), langkahDraf(d).map((s) => {
    const l = h.kosong.filter((k) => h.by[k].langkah === s.id);
    return l.length ? el('details', { class: 'ck-buka', open: h.kosong.length <= 12 }, el('summary', null, el('span', { class: 'grow' }, s.nama), badge(String(l.length), 'warning')),
      el('ul', { class: 'ck-senarai' }, l.map((k) => el('li', null, el('a', { href: ke(k) }, el('span', { class: 'grow' }, nama(k)), icon('chevron-right')))))) : null;
  })) : null;

  append(view,
    el('div', { class: 'row-between ck-kepala' }, el('div', null, el('h1', null, 'Semak & submit'), el('span', { class: 'caption' }, `${d.plant_nama}, ${tarikhSah(d.tarikh) ? formatDate(d.tarikh) : '-'}`)), el('a', { class: 'btn btn-secondary btn-sm', href: `#/isi/${id}?l=info` }, 'Kembali ke borang')),
    h.masalah ? el('div', { class: 'alert alert-warning' }, icon('triangle-alert'), `${h.masalah} perkara perlu diselesaikan sebelum submit. Tekan untuk terus ke medan itu.`)
      : el('div', { class: 'alert alert-success' }, icon('circle-check'), `Lengkap: ${h.isi} medan, ${foto.length} gambar, ${d.isu_baharu.length} isu baharu.`),
    blok('Maklumat', h.info.map((t) => [t, `#/isi/${id}?l=info`])),
    blok('Nilai tak sah', h.ralat.map((r) => [r.label, ke(r.key), r.mesej])),
    kosong,
    blok('Perlu catatan', h.tiada_catatan.map((k) => { const t = h.tanda.find((x) => x.key === k); return [nama(k), ke(k), t.sebab]; })),
    blok('Gambar wajib', h.foto.map((w) => [w.label, ke('foto-' + w.id, w.langkah)])),
    blok('Isu belum lengkap', h.isu.map((i) => [i.butiran || 'Isu tanpa butiran', ke('isu-' + i.client_req_id, 'isu')])),
    h.tanda.length ? el('section', { class: 'card ck-kad' }, el('h3', null, `Bertanda (${h.tanda.length})`), el('ul', { class: 'ck-tandaan' }, h.tanda.map((t) => el('li', null, badge(KOD_LABEL[t.kod], TONA_KOD[t.kod]), el('div', { class: 'grow' }, t.label, t.nilai ? `: ${t.nilai}` : '', el('div', { class: 'caption' }, t.catatan || 'Tiada catatan')))))) : null,
    baharu ? el('p', { class: 'caption' }, 'Selepas submit, rekod dikunci. Pembetulan perlukan sebab dan versi asal disimpan.') : null,
    el('div', { class: 'ck-bawahan' }, el('span'), hantar));
}
