// AMS (F-40 hingga F-43; AFD S-40 hingga S-43; IPD 2C). Klien untuk paparan sahaja: semua peraturan dan semakan role
// di Apps Script.
// Kemas kini 08/12/2026 (arahan pemilik, ikut rupa sistem AMS lama + tema portal):
//   - Papan pemuka: KPI berwarna, carta donut status kalibrasi & pinjaman, ringkasan audit, Tindakan segera (halaman)
//   - Aset: klik mana-mana bahagian kad -> popup bergambar; butiran aset ada gambar di kanan; eksport PDF & Excel
//   - Mobiliti: grid kad bertanda (tick) 20 sehalaman, tanda TIDAK lukis semula senarai (tiada lompat ke atas),
//     troli: tarikh pinjam & jangka pulang, "Semua baik" + kerosakan setiap aset; pulang pukal; lokasi pilih / tambah
//   - Audit: gambar wajib (Baik / Rosak) terus dari kamera; Hilang tanpa gambar
//   - Sijil PDF dipapar terus (pdf.js) dengan Muat turun; data disimpan sementara supaya tukar tab segera
// Kemas kini 11/12/2026: mohon lanjut tarikh pulang (admin lulus / tolak, sebahagian aset, sejarah), admin lanjut bagi
//   pihak peminjam, tempahan aset (tab Tempah) dengan semakan bertindih, tab admin "Lanjut & tempahan".
// Kemas kini 21/12/2026: kenderaan dipindah dari Compliance (tab Kenderaan: senarai, butiran, daftar, roadtax untuk HR,
//   audit kenderaan dengan semakan barang Ada / Tiada / Rosak), Rak / Level peralatan, peralatan dipadankan ke kenderaan.
//   Ciri baharu ikut `ciri` dari listAssets: Apps Script lama / Sheet belum setupSystem -> paparan lama kekal.
// Kemas kini 28/12/2026: maintenance kenderaan (lapor masalah oleh PIC, rekod repair + kos + invois oleh admin, report PDF / Excel).
//   Menu: bila tab Kenderaan aktif, Kalibrasi dipindah ke butang dalam Aset (menu modul maksimum 5 item).
import '/shared/lib/host.js';   // alamat pages.dev -> portal.voltake.com (mesti pertama)
import { bootModule } from '/shared/lib/page.js';
import { api } from '/shared/lib/api.js';
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime, formatRM, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState, renderModuleNav } from '/shared/ui/components.js';
import { prepareFile } from '/shared/lib/fileprep.js';
import { openFileViewer, b64ToBytes, downloadBytes } from '/shared/ui/fileviewer.js';
import { buildXlsx, XLSX_MIME } from '/shared/lib/xlsx.js';
import { C, kpi, kpiRow, donut, rankBars } from '/shared/ui/charts.js';
import { newReport, brandHeader, brandFooters, table } from '/shared/lib/pdfreport.js';

const MODULE = 'ams';
const PAGE_SIZE = 20;
const TTL = 60000;
let ctx;
let root;
const cart = new Set();    // troli pinjaman (asset_no)
const resCart = new Set(); // senarai tempahan (asset_no)

const has = (r) => ctx.roles.includes(r) || (r === 'admin' && ctx.superadmin);
const isAdmin = () => has('admin');
const canAudit = () => isAdmin() || has('auditor');
const myName = () => ctx.me?.staff?.nama || '';
const canRoadtax = () => isAdmin() || has('roadtax');
/** Role roadtax sahaja (HR): kenderaan sahaja, tiada peralatan. Sama dengan vehiclesOnly_ di Apps Script. */
const vehiclesOnly = () => has('roadtax') && !canAudit() && !has('staff');
const isVeh = (a) => Boolean(a) && a.jenis_aset === 'Kenderaan';
let CIRI = {};   // { kenderaan, rak, audit_kenderaan } dari listAssets; kosong = Apps Script AMS lama
let KALIB_DALAM_ASET = false; // true bila tab Kenderaan ada (menu maks 5): Kalibrasi dibuka dari header Aset

// Palet status (rujukan carta, disahkan): baik / amaran / serius / kritikal + neutral. Warna tak pernah berdiri
// sendiri: setiap segmen ada label, bilangan dan peratus dalam legenda.
const CAL_KIND = { 'Telah Luput': 'danger', 'Lagi Seminggu': 'warning', 'Lagi Sebulan': 'warning', 'Masih Aktif': 'success', 'Tiada Data': '' };
const PINJAM_KIND = { Tersedia: 'success', Dipinjam: 'info', 'Menunggu pengesahan': 'warning' };
const AUDIT_KIND = { Baik: 'success', Rosak: 'warning', Hilang: 'danger' };
const CAL_FILTERS = [['', 'Semua status kalibrasi'], ['Masih Aktif', 'Masih Aktif'], ['Hampir Luput', 'Semua hampir luput'], ['Lagi Sebulan', '  Lagi sebulan'], ['Lagi Seminggu', '  Lagi seminggu'], ['Telah Luput', 'Telah Luput'], ['Tiada Data', 'Tiada kalibrasi']];

const call = (action, payload) => api(MODULE, action, payload || {}, { onSlow: () => toast('Masih memproses...', 'info', 2500) });

// ------------------------------------------------------------------ data (disimpan sementara: tukar tab segera)
let assetCache = null;     // { at, data, p }
const movCache = new Map(); // skop -> { at, data }
const photos = new Map();   // asset_no|dikemas_kini -> Promise<url|null>

/** Asingkan peralatan & kenderaan sekali sahaja. Skrin peralatan guna d.peralatan, skrin kenderaan d.kenderaan. */
function prepAssets(data) {
  CIRI = data.ciri || {};
  data.peralatan = data.aset.filter((a) => !isVeh(a));
  data.kenderaan = data.aset.filter(isVeh);
  data.vByNo = new Map(data.kenderaan.map((k) => [k.asset_no, k]));
  return data;
}

async function loadAssets(force = false) {
  if (!force && assetCache?.data && Date.now() - assetCache.at < TTL) return assetCache.data;
  if (!force && assetCache?.p) return assetCache.p;
  const p = call('listAssets').then(prepAssets);
  assetCache = { at: 0, data: assetCache?.data, p };
  try {
    const data = await p;
    assetCache = { at: Date.now(), data };
    return data;
  } catch (e) {
    assetCache = null;
    throw e;
  }
}
async function loadMovements(skop, force = false) {
  const hit = movCache.get(skop);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.data;
  const data = await call('listMovements', { skop });
  movCache.set(skop, { at: Date.now(), data });
  return data;
}
const invalidate = () => { assetCache = null; movCache.clear(); };

function assetPhoto(a) {
  if (!a.ada_gambar) return Promise.resolve(null);
  const k = `${a.asset_no}|${a.dikemas_kini}`;
  if (!photos.has(k)) {
    photos.set(k, call('getFile', { asset_no: a.asset_no, jenis: 'gambar' })
      .then((f) => (/^image\/(jpeg|png|webp|gif)$/.test(f.mime) ? URL.createObjectURL(new Blob([b64ToBytes(f.data)], { type: f.mime })) : null))
      .catch(() => { photos.delete(k); return null; }));
  }
  return photos.get(k);
}

// ------------------------------------------------------------------ kecil
function field(label, input, { hint, required, cls } = {}) {
  const id = 'f' + Math.random().toString(36).slice(2);
  input.id = id;
  return el('div', { class: 'field' + (cls ? ' ' + cls : '') },
    el('label', { for: id }, label, required ? el('span', { class: 'req' }, ' *') : null), input,
    hint ? el('span', { class: 'hint' }, hint) : null);
}
const inp = (attrs) => el('input', { class: 'input', autocomplete: 'off', ...attrs });
const sel = (options, value = '') => {
  const s = el('select', { class: 'input' }, options.map(([v, t]) => el('option', { value: v }, t)));
  if (options.some(([v]) => v === value)) s.value = value;
  return s;
};
const errBox = () => el('div', { class: 'alert alert-danger', role: 'alert', hidden: true });
const showErr = (box, e) => { clear(box).append(e.message || String(e)); box.hidden = false; box.scrollIntoView({ block: 'nearest' }); };
const assetName = (a) => `${a.make} ${a.model}`.trim();
const dash = (v) => (v === null || v === undefined || String(v).trim() === '' ? '-' : v);
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const dmy = (iso) => (iso ? formatDate(iso) : '-');
const assetLabel = (m) => (m.aset ? `${m.aset.make} ${m.aset.model}`.trim() : 'Aset ' + m.asset_no);
const stamp = () => todayIso().replace(/-/g, '');
/** "Rak B · Level 3" (kosong bila tiada). */
const rakText = (a) => [a?.rak ? 'Rak ' + a.rak : '', a?.level ? 'Level ' + a.level : ''].filter(Boolean).join(' · ');
const rakChip = (a) => (rakText(a) ? el('span', { class: 'am-rak' }, icon('map-pin'), rakText(a)) : null);
/** Peralatan yang lokasinya kenderaan: pautan ke kenderaan itu. */
function vehLink(a) {
  if (!a.kenderaan_no) return null;
  const plat = a.kenderaan_plat || assetCache?.data?.vByNo?.get(a.kenderaan_no)?.serial_no;
  return el('a', { href: '#/kenderaan/' + encodeURIComponent(a.kenderaan_no) }, plat || 'Kenderaan ' + a.kenderaan_no);
}

const calText = (a) => (a.tak_perlu_kalibrasi ? 'Tak perlu kalibrasi' : a.calib_status === 'Tiada Data' ? 'Tiada kalibrasi' : a.calib_status);
function calBadge(a) { return badge(calText(a), CAL_KIND[a.calib_status]); }
/** Tarikh luput untuk amaran ('' = tiada / tak perlu kalibrasi). Terima aset penuh atau m.aset dari pinjaman. */
const calExp = (a) => (a && !a.tak_perlu_kalibrasi && a.calib_expiry) || '';

/**
 * Pengakuan aset luput kalibrasi (25/12/2026): luput tidak menyekat pinjaman, tetapi peminjam mesti tanda. Direkod di server.
 * draw([{ nama, exp }]) dipanggil semula bila senarai berubah; kosong = kotak hilang. valid(): tiada yang luput, atau sudah ditanda.
 */
function akuiLuput() {
  const tick = el('input', { type: 'checkbox' });
  const list = el('ul', { class: 'am-plain' });
  const node = el('div', { class: 'alert alert-warning am-lines', hidden: true }, el('strong', null, 'Kalibrasi dah luput'), list,
    el('label', { class: 'am-akui' }, tick, el('span', null, 'Saya tahu kalibrasi aset di atas dah luput dan saya bertanggungjawab atas penggunaannya. Pengakuan ini direkod atas nama saya.')));
  let n = 0;
  let last = '';
  return {
    node,
    draw(rows) {
      const k = rows.map((r) => r.nama + r.exp).join('|');
      if (rows.length > n) tick.checked = false;   // ada aset luput baharu: perlu tanda semula
      if (k === last) return;
      [n, last] = [rows.length, k];
      node.hidden = !n;
      clear(list).append(...rows.map((r) => el('li', null, `${r.nama}: luput ${dmy(r.exp)}`)));
    },
    valid: () => !n || tick.checked,
    get: () => (n ? tick.checked : undefined),
    focus: () => tick.focus(),
  };
}
const AKUI_MSG = 'Tandakan pengakuan kalibrasi luput dahulu.';
function pinjamBadge(a) { return badge(a.status_pinjaman, PINJAM_KIND[a.status_pinjaman]); }
function hariText(a) {
  if (a.calib_hari === null || a.calib_hari === undefined) return '';
  return a.calib_hari < 0 ? `${Math.abs(a.calib_hari)} hari lalu` : a.calib_hari === 0 ? 'hari ini' : `${a.calib_hari} hari lagi`;
}

/** Penomboran: pulang null bila satu halaman sahaja. */
function pager(total, page, onPage, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  const prev = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': 'Halaman sebelum', disabled: page <= 1 }, icon('chevron-left'));
  const next = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': 'Halaman seterusnya', disabled: page >= pages }, icon('chevron-right'));
  prev.addEventListener('click', () => onPage(page - 1));
  next.addEventListener('click', () => onPage(page + 1));
  return el('nav', { class: 'am-pager', 'aria-label': 'Halaman' }, prev, el('span', { class: 'num' }, `Halaman ${page} / ${pages}`), next);
}

/** Lokasi: pilih dari senarai sedia ada, atau "Lokasi lain" untuk taip baharu. */
function locationPicker(list, initial = '') {
  const NEW = '__baru__';
  const norm = (s) => String(s || '').trim().toUpperCase();
  const options = [...new Set(list.map(norm).filter(Boolean))];
  const init = norm(initial);
  const s = sel([['', 'Pilih lokasi...'], ...options.map((l) => [l, l]), [NEW, '+ Lokasi lain (taip baharu)']], options.includes(init) ? init : (init ? NEW : ''));
  const other = inp({ maxlength: 100, placeholder: 'Taip nama lokasi baharu', value: options.includes(init) ? '' : initial || '' });
  const wrap = el('div', { class: 'stack am-loc' }, s, other);
  const sync = () => { other.hidden = s.value !== NEW; if (!other.hidden) other.focus(); };
  s.addEventListener('change', sync);
  other.hidden = s.value !== NEW;
  return { node: wrap, input: s, get: () => (s.value === NEW ? other.value.trim() : s.value) };
}

/** Satu fail pilihan (gambar / sijil). camera: buka kamera belakang terus di telefon. */
function filePicker({ label, hint, accept = 'image/*,application/pdf', pdf = true, camera = false }) {
  let prepared = null;
  const input = el('input', { type: 'file', accept, class: 'sr-only', 'aria-label': label });
  if (camera) input.setAttribute('capture', 'environment');
  const status = el('div', { class: 'caption' });
  const preview = el('div');
  const box = el('div', { class: 'file-pick' });
  const pick = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('camera'), camera ? 'Tangkap gambar' : 'Ambil gambar / pilih fail');
  const rm = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', hidden: true }, icon('x'), 'Buang');
  pick.addEventListener('click', () => input.click());
  const draw = () => {
    clear(status); clear(preview);
    box.classList.toggle('has', Boolean(prepared));
    rm.hidden = !prepared;
    if (prepared) {
      status.append(`${prepared.nama} (${(prepared.size / 1024).toFixed(0)} KB)`);
      if (/^image\/(jpeg|png|webp)$/.test(prepared.mime)) preview.append(el('img', { src: URL.createObjectURL(prepared.blob), alt: 'Preview ' + label }));
    } else status.append(hint || 'Belum ada fail.');
  };
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try { prepared = await prepareFile(f, { pdf }); } catch (e) { toast(e.message, 'danger'); input.value = ''; }
    draw();
  });
  rm.addEventListener('click', () => { prepared = null; input.value = ''; draw(); });
  append(box, el('div', { class: 'stack' }, el('div', { class: 'row', style: 'justify-content:center' }, pick, rm), status, preview), input);
  draw();
  return { node: box, get: () => prepared };
}
const upload = (p) => { const x = p.get(); return x ? { data: x.data } : undefined; };

/** Segmen dua pilihan (Baik / Rosak). Pulang { node, get, set }. */
function segmented(options, value, onChange) {
  let cur = value;
  const btns = options.map(([v, t]) => {
    const b = el('button', { type: 'button', 'aria-pressed': String(v === cur), class: 'am-seg-b' }, t);
    b.addEventListener('click', () => { set(v); onChange && onChange(v); });
    return b;
  });
  function set(v) { cur = v; btns.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v))); }
  return { node: el('div', { class: 'am-seg', role: 'group' }, btns), get: () => cur, set };
}

// ------------------------------------------------------------------ fail (sijil / gambar)
const FILE_TITLE = { sijil: 'Sijil kalibrasi', gambar: 'Gambar aset', audit: 'Gambar audit', pulang: 'Gambar semasa pulang', sijil_log: 'Sijil kalibrasi', roadtax: 'Dokumen roadtax', roadtax_log: 'Dokumen roadtax' };

async function viewFile(payload, title) {
  try {
    const f = await call('getFile', payload);
    openFileViewer({ title: title || FILE_TITLE[payload.jenis], mime: f.mime, data: f.data, nama: f.nama });
  } catch (e) {
    if (e.status !== 401) toast(e.message, 'danger');
  }
}

function photoBox(a, cls = '') {
  const box = el('div', { class: 'am-photo-box ' + cls }, el('div', { class: 'skeleton' }));
  const none = (t) => { clear(box).append(icon('image'), el('span', { class: 'caption' }, t)); box.classList.add('none'); };
  if (!a.ada_gambar) { none('Tiada gambar'); return box; }
  assetPhoto(a).then((u) => {
    if (!u) { none('Gambar tak dapat dipapar'); return; }
    const img = el('img', { src: u, alt: 'Gambar ' + assetName(a) });
    const open = el('button', { type: 'button', class: 'am-photo-open', 'aria-label': 'Besarkan gambar' }, img);
    open.addEventListener('click', () => viewFile({ asset_no: a.asset_no, jenis: 'gambar' }, assetName(a)));
    clear(box).append(open);
  });
  return box;
}

// ------------------------------------------------------------------ popup aset (seperti sistem lama)
function openAssetModal(a, { extra } = {}) {
  const kv = (k, v, full) => el('div', { class: 'am-kv' + (full ? ' full' : '') }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v));
  const body = el('div', { class: 'am-detail' },
    photoBox(a),
    el('div', { class: 'am-kvs' },
      kv('No. aset', a.asset_no), kv('Siri (S/N)', dash(a.serial_no)),
      kv('Kategori', dash(a.kategori), true),
      kv('Status kalibrasi', calBadge(a)), kv('Status pinjaman', pinjamBadge(a)),
      kv('Tarikh luput', a.calib_expiry ? `${formatDate(a.calib_expiry)}${hariText(a) ? ' (' + hariText(a) + ')' : ''}` : '-'), kv('Dikalibrasi oleh', dash(a.calib_by)),
      kv('Lokasi asal', dash(a.lokasi_asal)), kv('Lokasi semasa', dash(a.lokasi_semasa || a.lokasi)),
      CIRI.rak ? kv('Rak / Level', dash(rakText(a))) : null, a.kenderaan_no ? kv('Dalam kenderaan', vehLink(a)) : null,
      kv('Pemegang semasa', dash(a.pemegang_nama)), kv('Audit terakhir', a.last_audit_date ? formatDate(a.last_audit_date) : '-'),
      kv('Status audit', a.audit_status ? badge(a.audit_status, AUDIT_KIND[a.audit_status]) : '-'),
      kv('Catatan', dash(a.audit_remark || a.catatan), true),
      a.tempahan?.length ? kv('Tempahan akan datang', el('div', null, a.tempahan.map((t) => el('div', null, resText(t)))), true) : null));
  const actions = [];
  if (extra) actions.push(extra);
  actions.push({ label: 'Butiran & sejarah', class: 'btn-secondary', onClick: ({ close }) => { close(); location.hash = '#/aset/' + encodeURIComponent(a.asset_no); } });
  if (a.ada_sijil) actions.push({ label: 'Lihat sijil', class: 'btn-secondary', onClick: ({ button }) => busy(button, () => viewFile({ asset_no: a.asset_no, jenis: 'sijil' }, 'Sijil kalibrasi · ' + assetName(a))) });
  if (isAdmin()) actions.push({ label: 'Kemaskini', class: 'btn-brand', onClick: ({ close }) => { close(); location.hash = '#/ubah/' + encodeURIComponent(a.asset_no); } });
  return openModal({ title: assetName(a), wide: true, body, actions });
}

// ------------------------------------------------------------------ router
async function route() {
  const h = location.hash || '#/';
  const v = el('div', { class: 'stack am-view' },
    el('div', { class: 'skeleton', style: 'height:40px;max-width:320px' }),
    el('div', { class: 'skeleton', style: 'height:120px' }), el('div', { class: 'skeleton', style: 'height:280px' }));
  clear(root).append(v);
  window.scrollTo(0, 0);
  try {
    if (h.startsWith('#/kenderaan')) await routeVehicles(v, h);
    else if (vehiclesOnly()) await renderVehicles(v, new URLSearchParams(''));   // HR: kenderaan sahaja
    else if (h.startsWith('#/aset/baru')) await renderAssetForm(v, null);
    else if (h.startsWith('#/ubah/')) await renderAssetForm(v, decodeURIComponent(h.slice(7)));
    else if (h.startsWith('#/aset/')) await renderAssetDetail(v, decodeURIComponent(h.slice(7)));
    else if (h.startsWith('#/aset')) await renderAssets(v, new URLSearchParams(h.split('?')[1] || ''));
    else if (h.startsWith('#/audit')) await renderAudit(v, h.split('/')[2] || 'belum');
    else if (h.startsWith('#/kalibrasi')) await renderRecalib(v);
    else if (h.startsWith('#/mobiliti')) await renderMobiliti(v, h.split('/')[2] || 'pinjam');
    else await renderDashboard(v);
  } catch (e) {
    if (e.status !== 401) append(clear(v), el('div', { class: 'alert alert-danger' }, e.message, ' ', el('a', { href: location.hash || '#/' }, 'Cuba lagi')));
  }
}

// ------------------------------------------------------------------ papan pemuka
async function renderDashboard(v, force = false) {
  const d = await loadAssets(force);
  const A = d.peralatan;
  const n = (f) => A.filter(f).length;
  const cal = { aktif: n((a) => a.calib_status === 'Masih Aktif'), bulan: n((a) => a.calib_status === 'Lagi Sebulan'), minggu: n((a) => a.calib_status === 'Lagi Seminggu'), luput: n((a) => a.calib_status === 'Telah Luput'), tiada: n((a) => a.calib_status === 'Tiada Data') };
  const pin = { ada: n((a) => a.status_pinjaman === 'Tersedia'), pinjam: n((a) => a.status_pinjaman === 'Dipinjam'), tunggu: n((a) => a.status_pinjaman === 'Menunggu pengesahan') };
  const done = A.filter((a) => a.diaudit_bulan_ini);
  const pct = A.length ? Math.round((done.length / A.length) * 100) : 0;
  const bulan = new Date(d.hari_ini + 'T00:00:00').toLocaleDateString('ms-MY', { month: 'long', year: 'numeric' });
  const weight = { 'Telah Luput': 1, 'Lagi Seminggu': 2, 'Lagi Sebulan': 3 };
  const action = A.filter((a) => weight[a.calib_status]).sort((x, y) => weight[x.calib_status] - weight[y.calib_status] || (x.calib_hari ?? 0) - (y.calib_hari ?? 0));

  const refresh = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('refresh-cw'), 'Segar semula');
  refresh.addEventListener('click', () => busy(refresh, async () => { photos.clear(); invalidate(); await renderDashboard(v, true); toast('Data dikemas kini.', 'success', 1800); }));

  // Tindakan segera: 10 sehalaman
  const actHost = el('div', { class: 'am-actions' });
  let actPage = 1;
  const drawActions = () => {
    clear(actHost);
    if (!action.length) { actHost.append(emptyState('circle-check', 'Tiada aset luput atau hampir luput.')); return; }
    const rows = action.slice((actPage - 1) * 10, actPage * 10);
    actHost.append(el('ul', { class: 'am-act-list' }, rows.map((a) => {
      const b = el('button', { type: 'button', class: 'am-act' },
        el('div', { class: 'grow' }, el('strong', null, assetName(a)), el('div', { class: 'caption' }, '# ' + (a.serial_no || '-'))),
        el('div', { class: 'end' }, calBadge(a), el('div', { class: 'caption num' }, formatDate(a.calib_expiry), hariText(a) ? ' · ' + hariText(a) : '')));
      b.addEventListener('click', () => openAssetModal(a));
      return el('li', null, b);
    })), pager(action.length, actPage, (p) => { actPage = p; drawActions(); }, 10));
  };
  drawActions();

  // Aset ikut lokasi: bar mendatar disusun (lebih tepat dibanding untuk banyak bahagian)
  const locs = {};
  A.forEach((a) => { const k = a.lokasi || 'TIDAK DINYATAKAN'; locs[k] = (locs[k] || 0) + 1; });
  const locRows = Object.entries(locs).sort((a, b) => b[1] - a[1]);

  append(clear(v),
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'Papan pemuka'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, 'Analisis kalibrasi, audit & pinjaman aset')),
      el('div', { class: 'row' }, refresh, isAdmin() ? el('a', { class: 'btn btn-sm', href: '#/aset/baru' }, icon('plus'), 'Tambah aset') : null)),
    myVehicles(d),
    kpiRow(
      kpi('Jumlah aset', A.length, { href: '#/aset' }),
      kpi('Aktif & sah', cal.aktif, { tone: 'good', href: '#/aset?cal=Masih%20Aktif' }),
      kpi('Hampir luput', cal.bulan + cal.minggu, { tone: 'warn', href: '#/aset?cal=Hampir%20Luput', sub: `${d.amaran_hari} hari` }),
      kpi('Telah luput', cal.luput, { tone: 'bad', href: '#/aset?cal=Telah%20Luput' })),
    loansCard(d, async () => { invalidate(); await renderDashboard(v, true); }),
    el('div', { class: 'am-dash' },
      el('div', { class: 'stack am-dash-l' },
        donut({ title: 'Status kalibrasi', centre: 'aset', segs: [
          { label: 'Masih Aktif', n: cal.aktif, color: C.good, href: '#/aset?cal=Masih%20Aktif' },
          { label: 'Lagi Sebulan', n: cal.bulan, color: C.warning, href: '#/aset?cal=Lagi%20Sebulan' },
          { label: 'Lagi Seminggu', n: cal.minggu, color: C.serious, href: '#/aset?cal=Lagi%20Seminggu' },
          { label: 'Telah Luput', n: cal.luput, color: C.critical, href: '#/aset?cal=Telah%20Luput' },
          ...(cal.tiada ? [{ label: 'Tiada kalibrasi', n: cal.tiada, color: C.neutral, href: '#/aset?cal=Tiada%20Data' }] : [])] }),
        donut({ title: 'Status pinjaman', centre: 'aset', segs: [
          { label: 'Tersedia', n: pin.ada, color: C.good, href: '#/aset?pinjam=Tersedia' },
          { label: 'Dipinjam', n: pin.pinjam, color: C.blue, href: '#/aset?pinjam=Dipinjam' },
          { label: 'Menunggu pengesahan', n: pin.tunggu, color: C.warning, href: isAdmin() ? '#/mobiliti/sahkan' : '#/aset?pinjam=Menunggu%20pengesahan' }] }),
        el('section', { class: 'card stack' },
          el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, `Audit ${bulan}`), canAudit() ? el('a', { class: 'btn btn-ghost btn-sm', href: '#/audit' }, 'Buka audit', icon('chevron-right')) : null),
          el('div', { class: 'am-audit-sum' },
            el('div', { class: 'big done' }, el('div', { class: 'v num' }, String(done.length)), el('div', { class: 'l' }, 'Selesai audit')),
            el('div', { class: 'big' }, el('div', { class: 'v num' }, String(A.length - done.length)), el('div', { class: 'l' }, 'Belum audit')),
            el('div', { class: 'sm good' }, el('div', { class: 'v num' }, String(done.filter((a) => a.audit_status === 'Baik').length)), el('div', { class: 'l' }, 'Baik')),
            el('div', { class: 'sm warn' }, el('div', { class: 'v num' }, String(done.filter((a) => a.audit_status === 'Rosak').length)), el('div', { class: 'l' }, 'Rosak')),
            el('div', { class: 'sm bad' }, el('div', { class: 'v num' }, String(done.filter((a) => a.audit_status === 'Hilang').length)), el('div', { class: 'l' }, 'Hilang'))),
          el('div', { class: 'am-progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Kemajuan audit bulan ini' }, el('span', { style: `width:${pct}%` })),
          el('div', { class: 'caption' }, `${pct}% aset diaudit bulan ini`))),
      el('section', { class: 'card stack am-dash-r' },
        el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Tindakan segera'), action.length ? badge(`${action.length} aset terlibat`, 'danger') : null),
        el('p', { class: 'caption', style: 'margin:0' }, 'Kalibrasi telah luput atau hampir luput. Tekan aset untuk butiran.'),
        actHost,
        isAdmin() && action.length ? el('a', { class: 'btn btn-secondary btn-sm', href: '#/kalibrasi', style: 'justify-self:start' }, icon('wrench'), 'Kalibrasi semula') : null)),
    rankBars({ title: 'Aset ikut lokasi', max: 12, empty: 'Tiada aset.',
      rows: locRows.map(([loc, c]) => ({ label: loc, n: c, href: '#/aset?lokasi=' + encodeURIComponent(loc) })),
      more: locRows.length > 12 ? el('a', { href: '#/aset' }, `Lihat semua lokasi (${locRows.length})`) : null }),
    vehicleSummary(d));
}

/** Tarikh pulang dalam perkataan: { text, kind, hari } (hari negatif = lewat; null = tiada tarikh). */
function dueInfo(due, today) {
  if (!due) return { text: 'Tiada tarikh pulang', kind: 'warning', hari: null };
  const hari = daysBetween(today, due);
  if (hari < 0) return { text: `Lewat ${-hari} hari`, kind: 'danger', hari };
  return { text: hari === 0 ? 'Pulang hari ini' : hari === 1 ? 'Pulang esok' : `${hari} hari lagi`, kind: hari <= 1 ? 'warning' : 'info', hari };
}

/**
 * Papan pemuka: "Barang dipinjam" (25/12/2026). Admin: semua pinjaman; peminjam: barang sendiri sahaja; staf lain: tiada kotak.
 * Lewat di atas, kemudian yang paling hampir tarikh pulang. Kebenaran dikuatkuasa di server (listMovements skop aktif = admin).
 */
function loansCard(d, reload) {
  const admin = isAdmin();
  const held = d.peralatan.filter((a) => a.status_pinjaman === 'Dipinjam' && (admin || a.pemegang_saya));
  const tunggu = admin ? d.peralatan.filter((a) => a.status_pinjaman === 'Menunggu pengesahan').length : 0;
  if (!admin && !held.length) return null;
  const chips = el('div', { class: 'chips' });
  const host = el('div', { class: 'stack' }, held.length ? el('div', { class: 'skeleton', style: 'height:64px' }) : el('p', { class: 'muted', style: 'margin:0' }, 'Tiada barang sedang dipinjam.'));
  const card = el('section', { class: 'card stack am-loans' },
    el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, admin ? 'Barang dipinjam' : 'Barang yang anda pinjam'), chips), host);
  const drawChips = (late) => append(clear(chips), late ? badge(`${late} lewat`, 'danger') : null, held.length ? badge(`${held.length} dipinjam`, 'info') : null,
    tunggu ? el('a', { href: '#/mobiliti/sahkan' }, badge(`${tunggu} menunggu pengesahan`, 'warning')) : null);
  drawChips(0);
  const item = ({ a, m }) => {
    const due = dueInfo(m?.tarikh_jangka_pulang, d.hari_ini);
    const name = el('button', { type: 'button', class: 'am-link' }, el('strong', null, assetName(a)));
    name.addEventListener('click', () => openAssetModal(a));
    const who = [admin ? m?.peminjam_nama || a.pemegang_nama || '-' : null, m ? `${m.nama_projek} @ ${m.lokasi}` : a.lokasi].filter(Boolean).join(' · ');
    const target = m || { asset_no: a.asset_no, asset: a };
    const btn = (label, ic, fn) => el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: fn }, icon(ic), label);
    return el('li', { class: 'am-loan' + (due.hari !== null && due.hari < 0 ? ' late' : '') },
      el('div', { class: 'grow' }, name, el('div', { class: 'caption' }, `SN ${a.serial_no || '-'} · ${who}`),
        m?.lanjut_menunggu ? el('div', { class: 'caption am-warn' }, `Mohon lanjut ke ${dmy(m.lanjut_menunggu.tarikh_mohon)}: menunggu admin`) : null),
      el('div', { class: 'end' }, badge(due.text, due.kind), m?.tarikh_jangka_pulang ? el('div', { class: 'caption num' }, dmy(m.tarikh_jangka_pulang)) : null),
      el('div', { class: 'row acts' },
        admin ? btn('Terima pulang', 'check', () => approveModal(target, d.lokasi_list || [], reload)) : m?.boleh_pulang ? btn('Pulangkan', 'undo-2', () => returnModal([m], reload)) : null,
        m && !m.lanjut_menunggu && (admin || m.boleh_lanjut) ? btn(admin ? 'Lanjutkan' : 'Mohon lanjut', 'calendar', () => extendModal([m], reload, { admin })) : null));
  };
  const load = async () => {
    try {
      const movs = (await loadMovements(admin ? 'aktif' : 'saya')).filter((m) => m.status === 'Dipinjam');
      const byNo = new Map(movs.map((m) => [m.asset_no, m]));
      // Pinjaman lama tanpa rekod Movements tetap disenaraikan ("Tiada tarikh pulang"), selepas yang bertarikh
      const rows = held.map((a) => ({ a, m: byNo.get(a.asset_no) }))
        .sort((x, y) => (x.m?.tarikh_jangka_pulang || '9999').localeCompare(y.m?.tarikh_jangka_pulang || '9999') || assetName(x.a).localeCompare(assetName(y.a)));
      const late = rows.filter((r) => r.m?.lewat).length;
      drawChips(late);
      card.classList.toggle('late', late > 0);
      let page = 1;
      const draw = () => append(clear(host),
        late && !admin ? el('div', { class: 'alert alert-danger' }, `${late} barang dah lepas tarikh pulang. Pulangkan, atau mohon lanjut jika masih digunakan.`) : null,
        el('ul', { class: 'am-loan-list' }, rows.slice((page - 1) * 5, page * 5).map(item)), pager(rows.length, page, (p) => { page = p; draw(); }, 5));
      draw();
    } catch (e) {
      if (e.status === 401) return;
      const retry = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => busy(retry, load) }, 'Cuba lagi');
      append(clear(host), el('div', { class: 'alert alert-danger' }, e.message), retry);
    }
  };
  if (held.length) load();
  return card;
}

// ------------------------------------------------------------------ S-40 senarai aset
function matchCal(a, f) {
  if (!f) return true;
  if (f === 'Hampir Luput') return a.calib_status === 'Lagi Sebulan' || a.calib_status === 'Lagi Seminggu';
  return a.calib_status === f;
}

const EXPORT_COLS = [
  ['No.', 6], ['Kategori', 22], ['Jenama (Make)', 16], ['Model', 18], ['Siri (S/N)', 18], ['Lokasi Asal', 16], ['Lokasi Semasa', 18], ['Rak / Level', 12], ['Pemegang Semasa', 20],
  ['Status Pinjaman', 16], ['Tarikh Luput Sijil', 14], ['Status Luput', 14], ['Dikalibrasi Oleh', 18], ['Audit Terakhir', 13], ['Status Audit', 12], ['Catatan (Remark)', 36],
];
const EXPORT_NOTE_COL = 15;   // indeks lajur Catatan (lebar tetap dalam PDF)
function exportRow(a) {
  const no = /^\d+$/.test(a.asset_no) ? Number(a.asset_no) : a.asset_no;
  return [no, dash(a.kategori), dash(a.make), dash(a.model), dash(a.serial_no), dash(a.lokasi_asal), dash(a.lokasi_semasa || a.lokasi),
    [a.rak, a.level].filter(Boolean).join(' / ') || '-', dash(a.pemegang_nama),
    a.status_pinjaman || 'Tersedia', a.calib_expiry ? formatDate(a.calib_expiry) : '-', dash(calText(a)), dash(a.calib_by),
    a.last_audit_date ? formatDate(a.last_audit_date) : '-', dash(a.audit_status), dash(a.audit_remark || a.catatan)];
}

function downloadXlsx(rows) {
  const bytes = buildXlsx([{ name: 'Senarai Aset', columns: EXPORT_COLS.map(([header, width]) => ({ header, width })), rows: rows.map(exportRow) }]);
  downloadBytes(bytes, XLSX_MIME, `Senarai_Aset_${stamp()}.xlsx`);
  toast(`${rows.length} aset dimuat turun sebagai Excel.`, 'success');
}

async function downloadPdf(rows, tapis) {
  const { doc, logo } = await newReport({ orientation: 'landscape' });
  const y = brandHeader(doc, logo, { title: 'Senarai Aset', x: 8, lines: [`Dijana ${formatDate(todayIso())} oleh ${myName() || '-'} · ${rows.length} aset${tapis ? ' · Tapisan: ' + tapis : ''}`] });
  table(doc, {
    startY: y, head: [EXPORT_COLS.map(([h]) => h)], body: rows.map((a) => exportRow(a).map(String)),
    headStyles: { fontSize: 7, cellPadding: 1.6 }, styles: { fontSize: 6.8, cellPadding: 1.4, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 8 }, [EXPORT_NOTE_COL]: { cellWidth: 36 } }, margin: { left: 8, right: 8 },
  });
  brandFooters(doc, 'Senarai Aset');
  doc.save(`Senarai_Aset_${stamp()}.pdf`);
  toast(`${rows.length} aset dimuat turun sebagai PDF.`, 'success');
}

/** Kad aset: klik mana-mana bahagian kad buka popup. */
function assetCard(a, { onOpen } = {}) {
  const card = el('article', { class: 'am-acard', tabindex: '0', role: 'button', 'aria-label': `${assetName(a)}, buka butiran` },
    el('div', { class: 'am-acard-top' }, el('span', { class: 'am-cat' }, a.kategori || 'Aset'), pinjamBadge(a)),
    el('h4', null, assetName(a)),
    el('dl', { class: 'am-mini' },
      el('div', null, el('dt', null, 'Siri (S/N)'), el('dd', null, dash(a.serial_no))),
      el('div', null, el('dt', null, 'Lokasi semasa'), el('dd', null, dash(a.lokasi_semasa || a.lokasi)))),
    rakChip(a),
    el('div', { class: 'am-acard-foot' }, calBadge(a),
      el('span', { class: 'caption num' }, a.calib_expiry ? formatDate(a.calib_expiry) : '', a.pemegang_nama ? ` · ${a.pemegang_nama}` : '')));
  const open = () => (onOpen ? onOpen(a) : openAssetModal(a));
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return card;
}

async function renderAssets(v, params) {
  const d = await loadAssets();
  const P = d.peralatan;
  const locs = [...new Set(P.map((a) => a.lokasi || 'TIDAK DINYATAKAN'))].sort();
  const q = inp({ type: 'search', placeholder: CIRI.rak ? 'Cari jenama, model, siri, kategori, lokasi, rak' : 'Cari jenama, model, siri, kategori, lokasi', 'aria-label': 'Cari aset' });
  const cal = sel(CAL_FILTERS, params.get('cal') || '');
  const lok = sel([['', 'Semua lokasi'], ...locs.map((l) => [l, l])], params.get('lokasi') || '');
  const pin = sel([['', 'Semua pinjaman'], ['Tersedia', 'Tersedia'], ['Dipinjam', 'Dipinjam'], ['Menunggu pengesahan', 'Menunggu pengesahan']], params.get('pinjam') || '');
  [cal, lok, pin].forEach((s, i) => s.setAttribute('aria-label', ['Status kalibrasi', 'Lokasi', 'Status pinjaman'][i]));
  const count = el('span', { class: 'caption' });
  const host = el('div', { class: 'am-cards' });
  const pagerHost = el('div');
  let shown = [];
  let page = 1;
  const filterText = () => [cal.value && cal.selectedOptions[0].textContent.trim(), lok.value, pin.value].filter(Boolean).join(', ');
  const draw = () => {
    clear(host); clear(pagerHost);
    if (!shown.length) { host.append(emptyState('package', 'Tiada aset sepadan.')); return; }
    host.append(...shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((a) => assetCard(a)));
    const pg = pager(shown.length, page, (p) => { page = p; draw(); host.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    if (pg) pagerHost.append(pg);
  };
  const filter = () => {
    const term = q.value.trim().toLowerCase();
    shown = P.filter((a) => matchCal(a, cal.value)
      && (!lok.value || (a.lokasi || 'TIDAK DINYATAKAN') === lok.value)
      && (!pin.value || a.status_pinjaman === pin.value)
      && (!term || `${a.asset_no} ${a.make} ${a.model} ${a.serial_no} ${a.kategori} ${a.lokasi} ${a.lokasi_asal} ${rakText(a)}`.toLowerCase().includes(term)));
    clear(count).append(`${shown.length} daripada ${P.length} aset`);
    page = 1;
    draw();
  };
  q.addEventListener('input', filter);
  [cal, lok, pin].forEach((s) => s.addEventListener('change', filter));
  const none = () => toast('Tiada aset untuk dimuat turun.', 'info');
  const pdf = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('file-text'), 'PDF');
  pdf.addEventListener('click', () => busy(pdf, async () => { if (!shown.length) return none(); try { await downloadPdf(shown, filterText()); } catch (e) { toast(e.message, 'danger'); } }));
  const xls = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('file-spreadsheet'), 'Excel');
  xls.addEventListener('click', () => (shown.length ? downloadXlsx(shown) : none()));
  append(clear(v),
    el('div', { class: 'row-between' }, el('h2', { style: 'margin:0' }, 'Senarai aset'),
      el('div', { class: 'row' }, pdf, xls, isAdmin() && KALIB_DALAM_ASET ? el('a', { class: 'btn btn-secondary', href: '#/kalibrasi' }, icon('wrench'), 'Kalibrasi') : null,
        isAdmin() ? el('a', { class: 'btn', href: '#/aset/baru' }, icon('plus'), 'Tambah aset') : null)),
    el('div', { class: 'am-filters' }, q, cal, lok, pin), count, host, pagerHost);
  filter();
}

// ------------------------------------------------------------------ S-41 butiran aset
async function renderAssetDetail(v, no) {
  const a = await call('getAsset', { asset_no: no });
  if (isVeh(a)) { location.replace('#/kenderaan/' + encodeURIComponent(no)); return; }
  const kv = (k, val) => [el('dt', null, k), el('dd', null, val === null || val === undefined || val === '' ? '-' : val)];
  const reload = () => { invalidate(); route(); };
  const btns = [
    a.ada_sijil ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ asset_no: no, jenis: 'sijil' }, 'Sijil kalibrasi · ' + assetName(a))) }, icon('scroll-text'), 'Lihat sijil') : null,
    isAdmin() ? el('a', { class: 'btn btn-secondary', href: '#/ubah/' + encodeURIComponent(no) }, icon('pencil'), 'Kemaskini') : null,
    isAdmin() ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => recalibModal(a, reload) }, icon('wrench'), 'Kalibrasi semula') : null,
    canAudit() ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => auditModal(a, 'Baik', reload) }, icon('clipboard-check'), 'Audit') : null,
    isAdmin() && a.status_pinjaman !== 'Tersedia' ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => approveModal({ asset_no: no, asset: a }, (await loadAssets()).lokasi_list || [], reload) }, icon('undo-2'), 'Terima pulang') : null,
    isAdmin() && a.status_pinjaman === 'Tersedia' ? el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => disposeModal(a) }, icon('x'), 'Lupus aset') : null,
  ];
  append(clear(v),
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: '#/aset' }, icon('arrow-left'), 'Senarai aset')),
    el('div', { class: 'row-between' }, el('h2', { style: 'margin:0' }, assetName(a)), el('div', { class: 'chips' }, calBadge(a), pinjamBadge(a))),
    el('section', { class: 'card stack' },
      el('div', { class: 'am-detail-page' },
        el('dl', { class: 'kv' },
          kv('No. aset', a.asset_no), kv('Kategori', a.kategori), kv('No. siri', a.serial_no),
          kv('Lokasi asal', a.lokasi_asal), kv('Lokasi semasa', a.lokasi_semasa),
          ...(CIRI.rak ? kv('Rak / Level', rakText(a)) : []), ...(a.kenderaan_no ? kv('Dalam kenderaan', vehLink(a)) : []),
          kv('Pemegang', a.pemegang_nama),
          kv('Tarikh kalibrasi', a.calib_date ? formatDate(a.calib_date) : null),
          kv('Tarikh luput', a.calib_expiry ? `${formatDate(a.calib_expiry)}${hariText(a) ? ` (${hariText(a)})` : ''}` : null),
          kv('Dikalibrasi oleh', a.calib_by),
          kv('Audit terakhir', a.last_audit_date ? `${formatDate(a.last_audit_date)} · ${a.audit_status}${a.audit_remark ? ' · ' + a.audit_remark : ''}` : null),
          kv('Catatan', a.catatan)),
        photoBox(a, 'side')),
      el('div', { class: 'row' }, btns)),
    a.kalibrasi.length ? el('section', { class: 'card stack' }, el('h3', null, 'Sejarah kalibrasi'),
      el('ol', { class: 'timeline' }, a.kalibrasi.map((k) => el('li', null,
        el('div', null, el('strong', null, k.tarikh_kalibrasi ? formatDate(k.tarikh_kalibrasi) : '-'), k.tarikh_luput ? ` → luput ${formatDate(k.tarikh_luput)}` : '', ` · ${k.calib_by || '-'}`),
        k.catatan ? el('div', { class: 't' }, k.catatan) : null,
        k.ada_sijil ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ asset_no: no, jenis: 'sijil_log', log_id: k.log_id })) }, 'Lihat sijil') : null)))) : null,
    a.audit ? el('section', { class: 'card stack' }, el('h3', null, 'Sejarah audit'),
      a.audit.length ? el('ol', { class: 'timeline' }, a.audit.map((x) => el('li', null,
        el('div', null, el('strong', null, formatDate(x.tarikh)), ' ', badge(x.keadaan, AUDIT_KIND[x.keadaan]), ` oleh ${x.auditor_nama || '-'}`),
        x.catatan ? el('div', null, x.catatan) : null,
        x.ada_gambar ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ asset_no: no, jenis: 'audit', audit_id: x.audit_id })) }, 'Lihat gambar') : null)))
        : el('p', { class: 'muted' }, 'Belum ada audit dalam sistem baharu.')) : null,
    el('section', { class: 'card stack' }, el('h3', null, canAudit() ? 'Sejarah pinjaman' : 'Pinjaman saya'),
      a.pinjaman.length ? el('ol', { class: 'timeline' }, a.pinjaman.map((m) => movementItem(m))) : el('p', { class: 'muted' }, 'Tiada rekod pinjaman.')));
}

function loanDates(m) {
  const mula = m.tarikh_mula || (m.tarikh_pinjam || '').slice(0, 10);
  return `${mula ? formatDate(mula) : '-'} → ${m.tarikh_jangka_pulang ? formatDate(m.tarikh_jangka_pulang) : '-'}`;
}

function movementItem(m) {
  return el('li', null,
    el('div', null, el('strong', null, m.peminjam_nama || '-'), ' ', badge(m.status, m.status === 'Selesai' ? 'success' : m.status === 'Dipinjam' ? 'info' : 'warning'), m.lewat ? badge('Lewat', 'danger') : null),
    el('div', null, `${m.nama_projek} @ ${m.lokasi}`),
    el('div', { class: 't' }, `Pinjam ${loanDates(m)}`, m.keadaan_pinjam && m.keadaan_pinjam !== 'Baik' ? ` · semasa ambil: ${m.keadaan_pinjam}${m.catatan_pinjam ? ' (' + m.catatan_pinjam + ')' : ''}` : '',
      m.tarikh_pulang ? ` · Pulang ${formatDate(m.tarikh_pulang)} (${m.keadaan_pulang || '-'})` : ''),
    m.catatan_pulang ? el('div', { class: 't' }, m.catatan_pulang) : null,
    akuiLine(m),
    extLine(m),
    ...(m.sejarah_lanjut || []).map((e) => el('div', { class: 't am-ext-h' }, extHistText(e))),
    m.status === 'Selesai' ? el('div', { class: 't' }, `Disahkan ${m.approved_by_name || '-'} · ${formatDateTime(m.approved_at)} · ${m.keadaan_akhir} · ${m.lokasi_akhir}`) : null,
    m.ada_gambar_pulang ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: m.movement_id })) }, 'Gambar semasa pulang') : null);
}

/** Peminjam mengaku kalibrasi luput semasa pinjam / mohon lanjut. */
const akuiLine = (m) => (m.kalibrasi_diakui ? el('div', { class: 't am-warn' }, `Peminjam mengaku tahu kalibrasi luput ${dmy(m.kalibrasi_diakui)}`) : null);

/** "Dilanjut 2x (asal 12/12/2026)" + badge permohonan menunggu. */
function extLine(m) {
  if (!m.bil_lanjut && !m.lanjut_menunggu) return null;
  return el('div', { class: 't am-ext' },
    m.bil_lanjut ? `Dilanjut ${m.bil_lanjut}x (tarikh asal ${dmy(m.tarikh_jangka_asal)})` : null,
    m.bil_lanjut && m.lanjut_menunggu ? ' · ' : null,
    m.lanjut_menunggu ? badge(`Mohon lanjut ke ${dmy(m.lanjut_menunggu.tarikh_mohon)}: menunggu admin`, 'warning') : null);
}
function extHistText(e) {
  const by = e.oleh_admin ? 'Dilanjut admin' : `Mohon ${dmy(e.tarikh_mohon)}`;
  const res = e.status === 'Lulus' ? `lulus hingga ${dmy(e.tarikh_lulus)}` : e.status === 'Ditolak' ? 'ditolak' : e.status === 'Dibatal' ? 'dibatal' : 'menunggu';
  return `${by} (${dmy(e.tarikh_asal)} → ${dmy(e.tarikh_lulus || e.tarikh_mohon)}): ${res}${e.sebab ? ' · sebab: ' + e.sebab : ''}${e.catatan_admin ? ' · admin: ' + e.catatan_admin : ''}${e.lewat_semasa_mohon ? ' · dimohon selepas lewat' : ''}`;
}
/** Teks tempahan aset (grid & popup). */
const resText = (t) => `${dmy(t.tarikh_mula)} - ${dmy(t.tarikh_akhir)} (${t.saya ? 'anda' : t.nama})`;

function disposeModal(a) {
  const veh = isVeh(a);
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: veh ? 'Contoh: Dijual / tamat pajakan' : 'Contoh: Rosak teruk, tidak ekonomik dibaiki' });
  const err = errBox();
  openModal({
    title: (veh ? 'Lupus kenderaan ' : 'Lupus aset ') + (veh ? a.serial_no : a.asset_no),
    body: el('div', { class: 'stack' }, err, el('p', null, veh ? `${a.serial_no} · ${a.kategori}${assetName(a) ? ' · ' + assetName(a) : ''}` : `${assetName(a)} · SN ${a.serial_no}`),
      field('Sebab (wajib)', why, { required: true, hint: (veh ? 'Kenderaan' : 'Aset') + ' hilang dari senarai. Rekod dan fail disimpan dalam Sheet/Drive.' })),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: veh ? 'Lupus kenderaan' : 'Lupus aset', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        try { await call('disposeAsset', { asset_no: a.asset_no, sebab: why.value }); close(); invalidate(); toast(`${veh ? a.serial_no : 'Aset ' + a.asset_no} dilupus.`, 'success'); location.hash = veh ? '#/kenderaan' : '#/aset'; } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

// ------------------------------------------------------------------ tambah / ubah aset (admin)
async function renderAssetForm(v, no) {
  if (!isAdmin()) { append(clear(v), el('div', { class: 'alert alert-danger' }, 'Hanya admin aset boleh tambah atau ubah aset.')); return; }
  const [a, d] = await Promise.all([no ? call('getAsset', { asset_no: no }) : null, loadAssets()]);
  if (isVeh(a)) { location.replace('#/kenderaan/ubah/' + encodeURIComponent(no)); return; }
  const uniq = (key) => [...new Set(d.peralatan.map((x) => String(x[key] || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'ms', { numeric: true }));
  const kategori = uniq('kategori');
  const dl = el('datalist', { id: 'kat-list' }, kategori.map((k) => el('option', { value: k })));
  const dlLoc = el('datalist', { id: 'lok-list' }, (d.lokasi_list || []).map((k) => el('option', { value: k })));
  const dlRak = CIRI.rak ? el('datalist', { id: 'rak-list' }, uniq('rak').map((k) => el('option', { value: k }))) : null;
  const dlLevel = CIRI.rak ? el('datalist', { id: 'level-list' }, uniq('level').map((k) => el('option', { value: k }))) : null;
  const f = {
    kategori: inp({ value: a?.kategori || '', maxlength: 100, list: 'kat-list' }),
    make: inp({ value: a?.make || '', maxlength: 100 }),
    model: inp({ value: a?.model || '', maxlength: 100 }),
    serial_no: inp({ value: a?.serial_no || '', maxlength: 100 }),
    lokasi_asal: inp({ value: a?.lokasi_asal || 'HQ', maxlength: 100, list: 'lok-list' }),
    lokasi_semasa: inp({ value: a?.lokasi_semasa || '', maxlength: 100, list: 'lok-list', disabled: Boolean(a && a.status_pinjaman !== 'Tersedia') }),
    calib_expiry: inp({ type: 'date', value: a?.calib_expiry || '' }),
    calib_by: inp({ value: a?.calib_by || '', maxlength: 100, placeholder: 'Contoh: SIRIM Berhad' }),
    catatan: el('textarea', { class: 'input', rows: 2, maxlength: 500 }),
    rak: inp({ value: a?.rak || '', maxlength: 20, list: 'rak-list', placeholder: 'Contoh: B' }),
    level: inp({ value: a?.level || '', maxlength: 20, list: 'level-list', placeholder: 'Contoh: 3' }),
  };
  f.catatan.value = a?.catatan || '';
  const takPerlu = el('input', { type: 'checkbox', checked: Boolean(a?.tak_perlu_kalibrasi) });
  const sijil = filePicker({ label: 'Sijil kalibrasi', hint: a?.ada_sijil ? 'Sijil sedia ada disimpan. Pilih fail untuk ganti.' : 'PDF atau gambar sijil (pilihan).' });
  const gambar = filePicker({ label: 'Gambar aset', accept: 'image/*', pdf: false, hint: a?.ada_gambar ? 'Gambar sedia ada disimpan. Pilih untuk ganti.' : 'Pilihan.' });
  const err = errBox();
  const save = el('button', { class: 'btn', type: 'button' }, icon('check'), a ? 'Simpan perubahan' : 'Tambah aset');
  save.addEventListener('click', () => busy(save, async () => {
    err.hidden = true;
    const miss = [['kategori', 'Kategori'], ['make', 'Make'], ['model', 'Model'], ['serial_no', 'No. siri'], ['lokasi_asal', 'Lokasi asal']].find(([k]) => !f[k].value.trim());
    if (miss) { showErr(err, new Error(`Isi ${miss[1]}. Guna "N/A" jika tiada no. siri.`)); return; }
    try {
      const r = await call('saveAsset', {
        asset_no: a?.asset_no, kategori: f.kategori.value, make: f.make.value, model: f.model.value, serial_no: f.serial_no.value, lokasi_asal: f.lokasi_asal.value,
        lokasi_semasa: a ? f.lokasi_semasa.value : undefined, calib_expiry: f.calib_expiry.value, calib_by: f.calib_by.value, catatan: f.catatan.value,
        sijil: upload(sijil), gambar: upload(gambar),
        // Rak / Level dihantar hanya bila lajur wujud (Apps Script lama / Sheet belum setupSystem: tidak dihantar)
        rak: CIRI.rak ? f.rak.value : undefined, level: CIRI.rak ? f.level.value : undefined,
        tak_perlu_kalibrasi: CIRI.tak_perlu_kalibrasi ? takPerlu.checked : undefined,
      });
      invalidate();
      toast(a ? `Aset ${r.asset_no} dikemas kini.` : `Aset ${r.asset_no} ditambah.`, 'success');
      location.hash = '#/aset/' + encodeURIComponent(r.asset_no);
    } catch (e) { showErr(err, e); }
  }));
  append(clear(v),
    el('h2', null, a ? `Ubah aset ${a.asset_no}` : 'Tambah aset'),
    el('form', { class: 'am-form', onsubmit: (e) => e.preventDefault(), novalidate: true }, err, dl, dlLoc, dlRak, dlLevel,
      el('div', { class: 'am-grid' },
        field('Kategori', f.kategori, { required: true, cls: 'full' }),
        field('Make (jenama)', f.make, { required: true }), field('Model', f.model, { required: true }),
        field('No. siri', f.serial_no, { required: true }), field('Lokasi asal', f.lokasi_asal, { required: true }),
        a ? field('Lokasi semasa', f.lokasi_semasa, { cls: 'full', hint: a.status_pinjaman !== 'Tersedia' ? 'Aset sedang dipinjam: lokasi ditukar bila pemulangan disahkan.' : '' }) : null,
        CIRI.rak ? field('Rak', f.rak, { hint: 'Tempat simpan di lokasi asal. Pilihan.' }) : null,
        CIRI.rak ? field('Level', f.level, { hint: 'Tingkat rak. Pilihan.' }) : null,
        field('Tarikh luput kalibrasi', f.calib_expiry, { hint: CIRI.tak_perlu_kalibrasi ? '' : 'Kosongkan jika aset tak perlu kalibrasi.' }), field('Dikalibrasi oleh', f.calib_by),
        CIRI.tak_perlu_kalibrasi ? el('label', { class: 'am-akui full' }, takPerlu, el('span', null, 'Aset ini tak perlu kalibrasi', el('span', { class: 'hint' }, 'Tidak dikira luput dan peminjam tidak diberi amaran. Tarikh di atas disimpan.'))) : null),
      field('Catatan', f.catatan),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Sijil kalibrasi'), sijil.node),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Gambar aset'), gambar.node),
      el('p', { class: 'caption' }, a ? 'Untuk sijil kalibrasi baharu, guna "Kalibrasi semula" supaya sejarah kalibrasi direkod.' : ''),
      el('div', { class: 'row' }, save, el('a', { class: 'btn btn-ghost', href: a ? '#/aset/' + encodeURIComponent(a.asset_no) : '#/aset' }, 'Batal'))));
}

// ------------------------------------------------------------------ F-41 kalibrasi semula (admin)
function recalibModal(a, done) {
  const tk = inp({ type: 'date', max: todayIso(), value: todayIso() });
  const tl = inp({ type: 'date' });
  const by = inp({ maxlength: 100, value: a.calib_by || '', placeholder: 'Contoh: SIRIM Berhad' });
  const note = inp({ maxlength: 500 });
  const sijil = filePicker({ label: 'Sijil baharu', hint: 'Wajib: sijil kalibrasi (PDF atau gambar).' });
  const err = errBox();
  openModal({
    title: 'Kalibrasi semula',
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('p', null, el('strong', null, assetName(a)), ` · SN ${a.serial_no} · luput sekarang ${a.calib_expiry ? formatDate(a.calib_expiry) : '-'}`),
      el('div', { class: 'am-grid' }, field('Tarikh kalibrasi', tk, { required: true }), field('Tarikh luput baharu', tl, { required: true }),
        field('Dikalibrasi oleh', by, { required: true, cls: 'full' }), field('Catatan', note, { cls: 'full' })),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Sijil kalibrasi', el('span', { class: 'req' }, ' *')), sijil.node)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan kalibrasi', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!tl.value) { showErr(err, new Error('Isi tarikh luput baharu')); return; }
        if (!sijil.get()) { showErr(err, new Error('Muat naik sijil kalibrasi')); return; }
        try {
          await call('recalibrate', { asset_no: a.asset_no, tarikh_kalibrasi: tk.value, tarikh_luput: tl.value, calib_by: by.value, catatan: note.value, sijil: upload(sijil) });
          close(); invalidate(); toast('Sijil kalibrasi baharu direkod.', 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

async function renderRecalib(v) {
  if (!isAdmin()) { append(clear(v), el('div', { class: 'alert alert-danger' }, 'Hanya admin aset boleh rekod kalibrasi.')); return; }
  const d = await loadAssets();
  const P = d.peralatan;
  const order = { 'Telah Luput': 1, 'Lagi Seminggu': 2, 'Lagi Sebulan': 3, 'Masih Aktif': 4, 'Tiada Data': 5 };
  const q = inp({ type: 'search', placeholder: 'Cari jenama, model, siri', 'aria-label': 'Cari aset' });
  const host = el('div', { class: 'am-list' });
  const pagerHost = el('div');
  let page = 1;
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const rows = P.filter((a) => (term ? `${a.make} ${a.model} ${a.serial_no} ${a.kategori}`.toLowerCase().includes(term) : order[a.calib_status] <= 3))
      .sort((x, y) => order[x.calib_status] - order[y.calib_status] || (x.calib_hari ?? 9e9) - (y.calib_hari ?? 9e9));
    clear(host); clear(pagerHost);
    if (!rows.length) { host.append(emptyState('circle-check', term ? 'Tiada aset sepadan.' : 'Tiada aset luput atau hampir luput. Cari aset untuk kalibrasi awal.')); return; }
    host.append(...rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((a) => listCard(a, [el('button', { class: 'btn btn-sm', type: 'button', onclick: () => recalibModal(a, async () => { await renderRecalib(v); }) }, icon('wrench'), 'Kalibrasi semula')])));
    const pg = pager(rows.length, page, (p) => { page = p; draw(); });
    if (pg) pagerHost.append(pg);
  };
  q.addEventListener('input', () => { page = 1; draw(); });
  append(clear(v), el('div', { class: 'row-between' }, el('h2', { style: 'margin:0' }, 'Kalibrasi semula'),
    CIRI.tak_perlu_kalibrasi ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => kategoriModal(P, async () => { invalidate(); await renderRecalib(v); }) }, icon('pencil'), 'Tak perlu kalibrasi') : null),
    el('p', { class: 'muted' }, 'Senarai aset yang luput atau hampir luput. Cari untuk aset lain. Setiap kalibrasi direkod dalam sejarah aset bersama sijil.'), q, host, pagerHost);
  draw();
}

/** Tanda "tak perlu kalibrasi" ikut kategori. Hanya kategori yang diubah dihantar; kategori bercampur kekal jika tidak disentuh. */
function kategoriModal(assets, done) {
  const by = new Map();
  assets.forEach((a) => {
    const nama = (a.kategori || '').trim().replace(/\s+/g, ' ');
    if (!nama) return;
    const k = nama.toUpperCase();
    if (!by.has(k)) by.set(k, { nama, n: 0, tak: 0, luput: 0 });
    const g = by.get(k);
    g.n++; if (a.tak_perlu_kalibrasi) g.tak++; if (a.calib_status === 'Telah Luput') g.luput++;
  });
  const rows = [...by.values()].sort((x, y) => x.nama.localeCompare(y.nama, 'ms')).map((g) => ({ g, seg: segmented([['perlu', 'Perlu'], ['tak', 'Tak perlu']], g.tak === 0 ? 'perlu' : g.tak === g.n ? 'tak' : '') }));
  const mula = rows.map((r) => r.seg.get());
  const err = errBox();
  openModal({
    title: 'Kategori yang tak perlu kalibrasi',
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('p', { class: 'caption', style: 'margin:0' }, 'Barang "Tak perlu" tidak dikira luput dan peminjam tidak diberi amaran. Tarikh dan sejarah kalibrasi tidak dipadam. Untuk satu aset sahaja, guna Kemaskini aset itu.'),
      el('div', { class: 'am-items' }, rows.map(({ g, seg }) => el('div', { class: 'am-item' }, el('div', { class: 'am-item-h' },
        el('div', { class: 'grow' }, el('strong', null, g.nama), el('div', { class: 'caption' }, `${g.n} aset${g.luput ? ` · ${g.luput} luput` : ''}${g.tak && g.tak < g.n ? ` · ${g.tak} ditanda tak perlu` : ''}`)), seg.node))))),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const ubah = rows.filter((r, i) => r.seg.get() !== mula[i]).map((r) => ({ nama: r.g.nama, tak_perlu: r.seg.get() === 'tak' }));
        if (!ubah.length) { showErr(err, new Error('Tiada perubahan.')); return; }
        try {
          const r = await call('setTakPerluKalibrasi', { kategori: ubah });
          close(); toast(`${r.diubah} aset dikemas kini.`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/** Kad senarai dengan butang tindakan (kalibrasi, audit). Klik pada nama buka popup aset. */
function listCard(a, actions) {
  const name = el('button', { type: 'button', class: 'am-link' }, el('strong', null, assetName(a)));
  name.addEventListener('click', () => openAssetModal(a));
  return el('article', { class: 'am-card', dataset: { no: a.asset_no } },
    el('div', { class: 'top' },
      el('div', { style: 'min-width:0' }, name,
        el('div', { class: 'sn' }, `No. ${a.asset_no} · SN ${a.serial_no} · ${a.kategori}`),
        el('div', { class: 'meta' }, icon('map-pin'), ' ', a.lokasi || '-', rakText(a) ? ` · ${rakText(a)}` : '', a.pemegang_nama ? ` · ${a.pemegang_nama}` : '')),
      el('div', { class: 'chips', style: 'justify-content:flex-end' }, calBadge(a), pinjamBadge(a))),
    el('div', { class: 'meta' }, a.calib_expiry ? `Sijil luput ${formatDate(a.calib_expiry)}` : 'Tiada tarikh kalibrasi', a.last_audit_date ? ` · Audit ${formatDate(a.last_audit_date)} (${a.audit_status || '-'})` : ''),
    actions ? el('div', { class: 'row', style: 'margin-top:8px' }, actions) : null);
}

// ------------------------------------------------------------------ S-42 audit bulanan (admin, auditor)
/** Audit: Baik & Rosak WAJIB gambar (gambar baharu jadi gambar aset), Hilang tanpa gambar. */
function auditModal(a, keadaan, done) {
  const err = errBox();
  const note = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Nyatakan kerosakan / bila kali terakhir dilihat' });
  const lokasi = inp({ maxlength: 100, value: a.lokasi_semasa || a.lokasi || '' });
  const pic = filePicker({ label: 'Gambar audit', accept: 'image/*', pdf: false, camera: true, hint: 'Wajib: tangkap gambar keadaan aset sekarang.' });
  const picField = el('div', { class: 'field' }, el('span', { class: 'label' }, 'Gambar terkini', el('span', { class: 'req' }, ' *')), pic.node);
  const noteHint = el('span', { class: 'hint' });
  const sync = (k) => {
    picField.hidden = k === 'Hilang';
    clear(noteHint).append(k === 'Baik' ? 'Pilihan.' : 'Wajib untuk Rosak / Hilang.');
  };
  const seg = segmented([['Baik', 'Baik'], ['Rosak', 'Rosak'], ['Hilang', 'Hilang']], keadaan, sync);
  sync(keadaan);
  openModal({
    title: 'Audit ' + assetName(a),
    body: el('div', { class: 'stack' }, err, el('p', { class: 'caption' }, `No. ${a.asset_no} · SN ${a.serial_no}`),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Keadaan', el('span', { class: 'req' }, ' *')), seg.node),
      picField,
      el('div', { class: 'field' }, el('label', null, 'Catatan'), note, noteHint),
      field('Lokasi ditemui', lokasi)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan audit', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const k = seg.get();
        if (k !== 'Hilang' && !pic.get()) { showErr(err, new Error('Tangkap gambar terkini aset (wajib untuk Baik dan Rosak).')); return; }
        if (k !== 'Baik' && note.value.trim().length < 3) { showErr(err, new Error('Sila masukkan catatan untuk menyokong status ini.')); return; }
        try {
          const r = await call('recordAudit', { asset_no: a.asset_no, keadaan: k, catatan: note.value, lokasi_ditemui: lokasi.value, gambar: k === 'Hilang' ? undefined : upload(pic) });
          close(); invalidate(); toast(`Selesai: aset dikemas kini sebagai ${k}`, 'success'); done && done(r);
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/** "Baik" pantas: buka kamera terus, simpan sebaik gambar diambil. */
function quickBaik(a, button, done) {
  const input = el('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-hidden': 'true' });
  input.setAttribute('capture', 'environment');
  document.body.append(input);
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    input.remove();
    if (!f) return;
    busy(button, async () => {
      try {
        const g = await prepareFile(f, { pdf: false });
        const r = await call('recordAudit', { asset_no: a.asset_no, keadaan: 'Baik', gambar: { data: g.data } });
        invalidate(); toast(`${assetName(a)}: Baik`, 'success'); done && done(r);
      } catch (e) { toast(e.message, 'danger'); }
    });
  });
  input.click();
}

async function renderAudit(v, tab) {
  if (!canAudit()) { append(clear(v), el('div', { class: 'alert alert-danger' }, 'Hanya admin atau auditor boleh buka skrin audit.')); return; }
  const d = await loadAssets();
  const A = d.peralatan;
  const K = CIRI.audit_kenderaan ? d.kenderaan : [];   // tab Kenderaan: audit semakan kandungan
  if (tab === 'kenderaan' && !K.length) tab = 'belum';
  const q = inp({ type: 'search', placeholder: tab === 'kenderaan' ? 'Cari no. plat, jenis, lokasi, PIC' : 'Cari jenama, model, siri, lokasi', 'aria-label': 'Cari' });
  const st = sel([['', 'Semua status'], ['Baik', 'Baik sahaja'], ['RosakHilang', 'Rosak / Hilang']]);
  st.setAttribute('aria-label', 'Status audit');
  const host = el('div', { class: 'am-list' });
  const pagerHost = el('div');
  const progLbl = el('span', { class: 'num' });
  const bar = el('span');
  const tabBelum = el('a', { href: '#/audit/belum', 'aria-selected': String(tab === 'belum') });
  const tabSelesai = el('a', { href: '#/audit/selesai', 'aria-selected': String(tab === 'selesai') });
  const tabKend = K.length ? el('a', { href: '#/audit/kenderaan', 'aria-selected': String(tab === 'kenderaan') }) : null;
  let page = 1;
  const counts = () => {
    const done = A.filter((a) => a.diaudit_bulan_ini).length;
    const vDone = K.filter((k) => k.diaudit_bulan_ini).length;
    const [x, n] = tab === 'kenderaan' ? [vDone, K.length] : [done, A.length];
    const pct = n ? Math.round((x / n) * 100) : 0;
    clear(progLbl).append(`${x} / ${n} (${pct}%)`);
    bar.style.width = pct + '%';
    clear(tabBelum).append(`Belum diaudit (${A.length - done})`);
    clear(tabSelesai).append(`Selesai (${done})`);
    if (tabKend) clear(tabKend).append(`Kenderaan (${K.length - vDone} belum)`);
  };
  // Selepas audit: kemas kini data tempatan & buang kad sahaja (tiada lukis semula: kedudukan skrol kekal)
  const applied = (a, card) => (r) => {
    Object.assign(a, r || {}, { diaudit_bulan_ini: true });
    counts();
    if (tab !== 'selesai' && card) { card.remove(); if (!host.querySelector('.am-card')) draw(); } else draw();
  };
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    if (tab === 'kenderaan') {
      let vs = [...K].sort((x, y) => Number(x.diaudit_bulan_ini) - Number(y.diaudit_bulan_ini) || x.serial_no.localeCompare(y.serial_no));
      if (term) vs = vs.filter((k) => `${k.serial_no} ${k.kategori} ${k.make} ${k.model} ${k.lokasi} ${k.pic_nama}`.toLowerCase().includes(term));
      clear(host); clear(pagerHost);
      if (!vs.length) { host.append(emptyState('car', 'Tiada kenderaan sepadan.')); return; }
      const pages = Math.max(1, Math.ceil(vs.length / PAGE_SIZE));
      if (page > pages) page = pages;
      host.append(...vs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(vehicleAuditCard));
      const pg = pager(vs.length, page, (p) => { page = p; draw(); host.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
      if (pg) pagerHost.append(pg);
      return;
    }
    let rows = tab === 'selesai' ? A.filter((a) => a.diaudit_bulan_ini) : A.filter((a) => !a.diaudit_bulan_ini);
    if (tab === 'selesai' && st.value) rows = rows.filter((a) => (st.value === 'Baik' ? a.audit_status === 'Baik' : a.audit_status === 'Rosak' || a.audit_status === 'Hilang'));
    if (term) rows = rows.filter((a) => `${a.make} ${a.model} ${a.serial_no} ${a.lokasi}`.toLowerCase().includes(term));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (page > pages) page = pages;
    clear(host); clear(pagerHost);
    if (!rows.length) {
      host.append(emptyState(tab === 'belum' && !term ? 'circle-check' : 'package', tab === 'belum' ? (term ? 'Tiada aset dijumpai untuk carian ini.' : 'Bagus. Semua aset telah diaudit bulan ini.') : 'Belum ada rekod audit bulan ini.'));
      return;
    }
    host.append(...rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((a) => {
      let card;
      const actions = tab === 'belum' ? [
        el('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => quickBaik(a, e.currentTarget, applied(a, card)) }, icon('camera'), 'Baik'),
        el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => auditModal(a, 'Rosak', applied(a, card)) }, 'Rosak'),
        el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => auditModal(a, 'Hilang', applied(a, card)) }, 'Hilang'),
      ] : [
        badge(a.audit_status || '-', AUDIT_KIND[a.audit_status]),
        a.audit_remark ? el('span', { class: 'caption' }, a.audit_remark) : null,
        a.ada_gambar_audit ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ asset_no: a.asset_no, jenis: 'audit' })) }, 'Gambar') : null,
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => auditModal(a, a.audit_status || 'Baik', applied(a, null)) }, 'Audit semula'),
      ];
      card = listCard(a, actions);
      return card;
    }));
    const pg = pager(rows.length, page, (p) => { page = p; draw(); host.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    if (pg) pagerHost.append(pg);
  };
  q.addEventListener('input', () => { page = 1; draw(); });
  st.addEventListener('change', () => { page = 1; draw(); });
  append(clear(v), el('h2', null, 'Audit aset bulanan'),
    el('section', { class: 'card stack' },
      el('div', { class: 'row-between' }, el('strong', null, 'Kemajuan bulan ini'), progLbl),
      el('div', { class: 'am-progress', role: 'progressbar', 'aria-label': 'Kemajuan audit' }, bar),
      el('p', { class: 'caption', style: 'margin:0' }, tab === 'kenderaan'
        ? 'Kenderaan: semak setiap barang dalam kenderaan (Ada / Tiada / Rosak), pilih keadaan kenderaan dan tangkap satu gambar. Barang Tiada / Rosak dimaklumkan kepada admin aset.'
        : 'Baik: tekan dan tangkap gambar, terus disimpan. Rosak: catatan + gambar. Hilang: catatan sahaja. Gambar terbaru jadi gambar aset.')),
    el('nav', { class: 'tabs', 'aria-label': 'Bahagian audit' }, tabBelum, tabSelesai, tabKend),
    el('div', { class: 'am-filters', style: 'margin-top:12px' }, q, tab === 'selesai' ? st : null), host, pagerHost);
  counts();
  draw();
}

// ------------------------------------------------------------------ S-43 mobiliti
async function renderMobiliti(v, tab) {
  const tabs = [['pinjam', 'Pinjam aset'], ['saya', 'Pinjaman saya'], ['tempah', 'Tempah']];
  if (isAdmin()) tabs.push(['sahkan', 'Sahkan pemulangan'], ['lanjut', 'Lanjut & tempahan']);
  const host = el('div', { class: 'stack', style: 'margin-top:16px' });
  if (tab === 'saya') await renderMyLoans(host);
  else if (tab === 'sahkan' && isAdmin()) await renderApprovals(host);
  else if (tab === 'lanjut' && isAdmin()) await renderExtAdmin(host);
  else if (tab === 'tempah') await renderBorrow(host, 'tempah');
  else await renderBorrow(host);
  append(clear(v), el('h2', null, 'Mobiliti aset'), el('p', { class: 'caption', style: 'margin:-8px 0 0' }, 'Pinjam aset sekarang, tempah untuk tarikh akan datang, atau mohon lanjut tarikh pulang.'),
    el('nav', { class: 'tabs', 'aria-label': 'Bahagian mobiliti' }, tabs.map(([id, t]) => el('a', { href: '#/mobiliti/' + id, 'aria-selected': String(id === tab) }, t))), host);
}

async function renderBorrow(host, mode = 'pinjam') {
  const T = mode === 'tempah';
  const bag = T ? resCart : cart;
  const today = todayIso();
  const [d, mine] = await Promise.all([loadAssets(), T ? call('listReservations', { skop: 'saya' }) : null]);
  const byNo = new Map(d.peralatan.map((a) => [a.asset_no, a]));
  const resToday = (a) => (a.tempahan || []).find((t) => !t.saya && t.tarikh_mula <= today);
  // Sebab aset tak boleh dipilih. Tempah: semua aset boleh kecuali yang anda sendiri sedang pinjam (guna Mohon lanjut).
  const why = T
    ? (a) => (a.pemegang_saya ? 'Anda sedang pinjam: guna "Mohon lanjut"' : '')
    : (a) => (a.status_pinjaman !== 'Tersedia' ? `${a.status_pinjaman}${a.pemegang_nama ? ' oleh ' + a.pemegang_nama : ''}`
      : resToday(a) ? `Ditempah ${resToday(a).nama} hingga ${dmy(resToday(a).tarikh_akhir)}`
        : !a.boleh_pinjam ? 'Kalibrasi luput: tak boleh dipinjam' : '');
  [...bag].forEach((no) => { if (!byNo.get(no) || why(byNo.get(no))) bag.delete(no); });
  const q = inp({ type: 'search', placeholder: 'Cari aset, S/N, model, kategori', 'aria-label': 'Cari aset' });
  const which = T ? sel([['semua', 'Semua aset'], ['boleh', 'Tiada tempahan lain']], 'semua') : sel([['boleh', 'Boleh dipinjam sahaja'], ['semua', 'Semua aset']], 'boleh');
  which.setAttribute('aria-label', 'Tapis aset');
  const grid = el('div', { class: 'am-pgrid' });
  const pagerHost = el('div');
  const cartBtn = el('button', { class: 'btn am-cart-btn', type: 'button' });
  const bar = el('div', { class: 'am-cartbar', hidden: true });
  const repaint = () => { syncCart(); grid.querySelectorAll('.am-pcard').forEach(paint); };
  const openCheckout = () => (T
    ? reserveModal(() => [...bag].map((no) => byNo.get(no)).filter(Boolean), d.lokasi_list || [], repaint, async () => { bag.clear(); invalidate(); clear(host); await renderBorrow(host, 'tempah'); })
    : checkoutModal(() => [...cart].map((no) => byNo.get(no)).filter(Boolean), d.lokasi_list || [], repaint, async () => {
      cart.clear(); invalidate(); location.hash = '#/mobiliti/saya';
    }));
  cartBtn.addEventListener('click', openCheckout);
  const syncCart = () => {
    clear(cartBtn).append(icon(T ? 'calendar' : 'package'), T ? 'Senarai tempahan' : 'Troli pinjaman', el('span', { class: 'am-count num' }, String(bag.size)));
    cartBtn.disabled = !bag.size;
    bar.hidden = !bag.size;
    clear(bar).append(el('span', null, el('strong', { class: 'num' }, String(bag.size)), T ? ' aset untuk ditempah' : ' aset dipilih'),
      el('button', { class: 'btn btn-sm btn-secondary', type: 'button', onclick: () => { bag.clear(); repaint(); } }, 'Kosongkan'),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: openCheckout }, 'Teruskan', icon('chevron-right')));
  };
  // Tanda (tick) mengubah kad itu SAHAJA: senarai tak dilukis semula, jadi skrin tak lompat ke atas.
  function paint(card) {
    const picked = bag.has(card.dataset.no);
    card.classList.toggle('pick', picked);
    card.setAttribute('aria-checked', String(picked));
    const t = card.querySelector('.am-tick');
    if (t) clear(t).append(icon(picked ? 'circle-check' : 'circle'));
  }
  const toggle = (a, card) => {
    if (why(a)) return;
    if (bag.has(a.asset_no)) bag.delete(a.asset_no);
    else if (bag.size >= 30) { toast(`Maksimum 30 aset satu ${T ? 'tempahan' : 'pinjaman'}.`, 'warning'); return; }
    else bag.add(a.asset_no);
    paint(card); syncCart();
  };
  const pcard = (a) => {
    const reason = why(a);
    const info = el('button', { class: 'am-info', type: 'button', 'aria-label': `Info ${assetName(a)}` }, 'Info', icon('external-link'));
    info.addEventListener('click', (e) => {
      e.stopPropagation();
      openAssetModal(a, reason ? {} : { extra: { label: bag.has(a.asset_no) ? (T ? 'Keluarkan dari senarai' : 'Keluarkan dari troli') : (T ? 'Tambah ke senarai tempahan' : 'Tambah ke troli'), class: '', onClick: ({ close }) => { toggle(a, card); close(); } } });
    });
    const card = el('article', { class: 'am-pcard' + (reason ? ' off' : ''), dataset: { no: a.asset_no }, role: 'checkbox', 'aria-checked': 'false', 'aria-disabled': reason ? 'true' : 'false', tabindex: reason ? '-1' : '0', 'aria-label': `${assetName(a)}, SN ${a.serial_no}` },
      el('div', { class: 'am-pcard-top' }, el('span', { class: 'am-cat' }, a.kategori || 'Aset'), pinjamBadge(a), el('span', { class: 'am-tick', 'aria-hidden': 'true' })),
      el('h4', null, assetName(a)),
      el('dl', { class: 'am-mini' },
        el('div', null, el('dt', null, 'Siri (S/N)'), el('dd', null, dash(a.serial_no))),
        el('div', null, el('dt', null, 'Lokasi semasa'), el('dd', null, dash(a.lokasi_semasa || a.lokasi)))),
      rakChip(a),
      a.tempahan?.length ? el('div', { class: 'am-resinfo' }, icon('calendar'), el('span', null, 'Ditempah: ' + a.tempahan.map(resText).join('; '))) : null,
      T && a.status_pinjaman !== 'Tersedia' && !reason ? el('div', { class: 'caption' }, `${a.status_pinjaman}${a.pemegang_nama ? ' oleh ' + a.pemegang_nama : ''}`) : null,
      el('div', { class: 'am-pcard-foot' }, reason ? el('span', { class: 'caption' }, reason) : calBadge(a), info));
    card.addEventListener('click', () => toggle(a, card));
    card.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(a, card); } });
    paint(card);
    return card;
  };
  let page = 1;
  let rows = [];
  const draw = () => {
    clear(grid); clear(pagerHost);
    if (!rows.length) { grid.append(emptyState('package', 'Tiada aset sepadan.')); return; }
    grid.append(...rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(pcard));
    const pg = pager(rows.length, page, (p) => { page = p; draw(); grid.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    if (pg) pagerHost.append(pg);
  };
  const filter = () => {
    const term = q.value.trim().toLowerCase();
    rows = d.peralatan.filter((a) => (which.value === 'semua' || (T ? !why(a) && !(a.tempahan || []).some((t) => !t.saya) : !why(a))) && (!term || `${a.make} ${a.model} ${a.serial_no} ${a.kategori} ${a.lokasi} ${rakText(a)}`.toLowerCase().includes(term)));
    page = 1;
    draw();
  };
  q.addEventListener('input', filter);
  which.addEventListener('change', filter);
  syncCart();
  if (T) append(host, myReservations(mine || [], async () => { invalidate(); clear(host); await renderBorrow(host, 'tempah'); }),
    el('p', { class: 'caption', style: 'margin:0' }, 'Tempah aset untuk tarikh akan datang (sehingga 180 hari). Aset yang ditempah tidak boleh dipinjam orang lain dalam tempoh itu. Bila tiba tarikhnya, pinjam seperti biasa di tab Pinjam aset.'));
  append(host, el('div', { class: 'am-ptools' }, q, which, cartBtn), grid, pagerHost, bar);
  filter();
}

/** Troli: tarikh pinjam & pulang, keadaan setiap aset ("Semua baik" atau tanda yang rosak sahaja). */
function checkoutModal(getAssets, lokasiList, onCartChange, done) {
  const today = todayIso();
  const state = new Map();
  const err = errBox();
  const projek = inp({ maxlength: 100, placeholder: 'Contoh: Penyelenggaraan RTU' });
  const lokasi = locationPicker(lokasiList, '');
  const mula = inp({ type: 'date', value: today, max: today, min: addDays(today, -30) });
  const pulang = inp({ type: 'date', value: addDays(today, 3), min: today, max: addDays(today, 365) });
  const tempoh = el('span', { class: 'caption' });
  const resWarn = el('div', { class: 'alert alert-warning am-lines', hidden: true });
  const akui = akuiLuput();
  const syncDates = () => {
    // Masih sah hari ini tetapi luput sebelum tarikh pulang: maklum sahaja
    const soon = getAssets().filter((a) => calExp(a) >= today && pulang.value && calExp(a) < pulang.value);
    pulang.min = mula.value && mula.value > today ? mula.value : today;
    const n = mula.value && pulang.value ? daysBetween(mula.value, pulang.value) : null;
    clear(tempoh).append(n === null || n < 0 ? 'Pilih tarikh pulang selepas tarikh pinjam.' : n === 0 ? 'Pulang hari yang sama.' : `Tempoh: ${n} hari`,
      '. Tarikh jangka pulang ialah hari terakhir untuk pulang; dikira lewat mulai hari berikutnya.');
    // Tempahan orang lain bermula sebelum tarikh pulang: server akan tolak, beri tahu awal
    const hit = getAssets().map((a) => [a, (a.tempahan || []).find((t) => !t.saya && pulang.value && t.tarikh_mula <= pulang.value)]).filter((x) => x[1]);
    resWarn.hidden = !hit.length && !soon.length;
    clear(resWarn).append(...hit.map(([a, t]) => el('div', null, `${assetName(a)} ditempah ${t.nama} mulai ${dmy(t.tarikh_mula)}: pilih tarikh pulang sebelum itu.`)),
      ...soon.map((a) => el('div', null, `${assetName(a)}: kalibrasi luput ${dmy(calExp(a))}, sebelum tarikh pulang.`)));
  };
  mula.addEventListener('change', syncDates);
  pulang.addEventListener('change', syncDates);
  syncDates();
  const list = el('div', { class: 'am-items' });
  const title = el('strong');
  const drawItems = () => {
    const assets = getAssets();
    clear(title).append(`${assets.length} aset dalam troli`);
    akui.draw(assets.filter((a) => a.calib_status === 'Telah Luput').map((a) => ({ nama: `${assetName(a)} (SN ${a.serial_no || '-'})`, exp: a.calib_expiry })));
    clear(list);
    for (const a of assets) {
      if (!state.has(a.asset_no)) state.set(a.asset_no, { keadaan: 'Baik', catatan: '' });
      const s = state.get(a.asset_no);
      const note = el('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'Nyatakan kerosakan aset ini (wajib)', hidden: s.keadaan === 'Baik' });
      note.value = s.catatan;
      note.addEventListener('input', () => { s.catatan = note.value; });
      const seg = segmented([['Baik', 'Baik'], ['Ada kerosakan sedikit', 'Ada kerosakan']], s.keadaan, (k) => { s.keadaan = k; note.hidden = k === 'Baik'; if (!note.hidden) note.focus(); });
      s.seg = seg; s.note = note;
      const rm = el('button', { class: 'btn btn-ghost btn-sm icon-btn', type: 'button', 'aria-label': `Keluarkan ${assetName(a)} dari troli` }, icon('x'));
      rm.addEventListener('click', () => { cart.delete(a.asset_no); state.delete(a.asset_no); onCartChange(); if (!cart.size) m.close(); else { drawItems(); syncDates(); } });
      list.append(el('div', { class: 'am-item' },
        el('div', { class: 'am-item-h' }, el('div', { class: 'grow' }, el('strong', null, assetName(a)), el('div', { class: 'caption' }, `SN ${a.serial_no} · ${a.kategori}`)), seg.node, rm),
        note));
    }
  };
  const allGood = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('circle-check'), 'Semua baik');
  allGood.addEventListener('click', () => { for (const s of state.values()) { s.keadaan = 'Baik'; s.seg?.set('Baik'); if (s.note) s.note.hidden = true; } });
  drawItems();
  const m = openModal({
    title: 'Troli pinjaman',
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('div', { class: 'row-between' }, title, allGood),
      el('p', { class: 'caption', style: 'margin:0' }, 'Keadaan semasa ambil: tandakan "Ada kerosakan" pada aset yang rosak sahaja. Yang lain kekal Baik.'),
      list,
      el('div', { class: 'am-grid' },
        field('Nama peminjam', inp({ value: myName(), disabled: true }), { cls: 'full' }),
        field('Nama projek', projek, { required: true, cls: 'full' }),
        el('div', { class: 'field full' }, el('span', { class: 'label' }, 'Lokasi', el('span', { class: 'req' }, ' *')), lokasi.node),
        field('Tarikh pinjam', mula, { required: true }), field('Tarikh jangka pulang', pulang, { required: true })),
      tempoh, resWarn, akui.node),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Sahkan pinjaman', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const assets = getAssets();
        if (!assets.length) { showErr(err, new Error('Troli kosong.')); return; }
        if (!projek.value.trim() || !lokasi.get()) { showErr(err, new Error('Isi nama projek dan pilih lokasi.')); return; }
        if (!mula.value || !pulang.value || pulang.value < mula.value) { showErr(err, new Error('Tarikh pulang mesti sama atau selepas tarikh pinjam.')); return; }
        const bad = assets.find((a) => state.get(a.asset_no).keadaan !== 'Baik' && state.get(a.asset_no).catatan.trim().length < 3);
        if (bad) { showErr(err, new Error(`Nyatakan kerosakan bagi ${assetName(bad)}.`)); state.get(bad.asset_no).note.focus(); return; }
        if (!akui.valid()) { showErr(err, new Error(AKUI_MSG)); akui.focus(); return; }
        try {
          await call('checkout', {
            items: assets.map((a) => ({ asset_no: a.asset_no, keadaan_pinjam: state.get(a.asset_no).keadaan, catatan: state.get(a.asset_no).catatan })),
            nama_projek: projek.value, lokasi: lokasi.get(), tarikh_mula: mula.value, tarikh_jangka_pulang: pulang.value, akui_luput: akui.get(),
          });
          close(); toast(`${assets.length} aset direkod sebagai dipinjam.`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

async function renderMyLoans(host) {
  const rows = await loadMovements('saya');
  const active = rows.filter((m) => m.status !== 'Selesai');
  const past = rows.filter((m) => m.status === 'Selesai');
  const picked = new Set();
  const reload = async () => { invalidate(); clear(host); await renderMyLoans(host); };
  const returnable = active.filter((m) => m.boleh_pulang);
  const all = el('input', { type: 'checkbox', 'aria-label': 'Pilih semua untuk dipulangkan' });
  const bulkBtn = el('button', { class: 'btn btn-sm', type: 'button' });
  const sync = () => {
    clear(bulkBtn).append(icon('undo-2'), `Pulangkan dipilih (${picked.size})`);
    bulkBtn.disabled = !picked.size;
    clear(extBtn).append(icon('calendar'), `Mohon lanjut dipilih (${extOk().length})`);
    extBtn.disabled = !extOk().length;
    all.checked = returnable.length > 0 && picked.size === returnable.length;
  };
  bulkBtn.addEventListener('click', () => returnModal(returnable.filter((m) => picked.has(m.movement_id)), reload));
  const extBtn = el('button', { class: 'btn btn-sm btn-secondary', type: 'button' });
  const extOk = () => returnable.filter((m) => picked.has(m.movement_id) && m.boleh_lanjut);
  extBtn.addEventListener('click', () => extendModal(extOk(), reload));
  const boxes = new Map();
  all.addEventListener('change', () => { picked.clear(); if (all.checked) returnable.forEach((m) => picked.add(m.movement_id)); boxes.forEach((b, id) => { b.checked = picked.has(id); }); sync(); });
  const card = (m) => {
    let box = null;
    if (m.boleh_pulang) {
      box = el('input', { type: 'checkbox', class: 'am-check', 'aria-label': `Pilih ${m.aset ? m.aset.make + ' ' + m.aset.model : m.asset_no}` });
      box.addEventListener('change', () => { box.checked ? picked.add(m.movement_id) : picked.delete(m.movement_id); sync(); });
      boxes.set(m.movement_id, box);
    }
    const name = el('button', { type: 'button', class: 'am-link' }, el('strong', null, m.aset ? `${m.aset.make} ${m.aset.model}` : 'Aset ' + m.asset_no));
    name.addEventListener('click', async () => { const a = (await loadAssets()).aset.find((x) => x.asset_no === m.asset_no); if (a) openAssetModal(a); });
    return el('article', { class: 'am-card' + (m.lewat ? ' warn' : '') },
      el('div', { class: 'top' },
        el('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap;min-width:0' }, box,
          el('div', { style: 'min-width:0' }, name,
            el('div', { class: 'sn' }, `No. ${m.asset_no}${m.aset ? ' · SN ' + m.aset.serial_no : ''}`),
            el('div', { class: 'meta' }, `${m.nama_projek} @ ${m.lokasi}`))),
        el('div', { class: 'chips' }, badge(m.status, m.status === 'Selesai' ? 'success' : m.status === 'Dipinjam' ? 'info' : 'warning'), m.lewat ? badge('Lewat', 'danger') : null)),
      el('div', { class: 'meta' }, `Pinjam ${loanDates(m)}`,
        m.status === 'Selesai' ? ` · Disahkan ${formatDate(m.approved_at)} (${m.keadaan_akhir})` : m.status === 'Menunggu pengesahan' ? ' · Admin akan semak fizikal sebelum sahkan' : ''),
      extLine(m) ? el('div', { class: 'meta' }, extLine(m)) : null,
      m.lanjut_menunggu?.amaran ? el('div', { class: 'meta am-warn' }, m.lanjut_menunggu.amaran) : null,
      m.status !== 'Selesai' && m.sejarah_lanjut?.some((e) => e.status === 'Ditolak') ? el('div', { class: 'meta' }, 'Permohonan terakhir: ', extHistText(m.sejarah_lanjut.filter((e) => e.status !== 'Dibatal').at(-1))) : null,
      m.boleh_pulang || m.lanjut_menunggu ? el('div', { class: 'row', style: 'margin-top:8px' },
        m.boleh_pulang ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => returnModal([m], reload) }, icon('undo-2'), 'Pulangkan') : null,
        m.boleh_lanjut ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => extendModal([m], reload) }, icon('calendar'), 'Mohon lanjut') : null,
        m.lanjut_menunggu ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          try { await call('cancelExtension', { ext_id: m.lanjut_menunggu.ext_id }); toast('Permohonan lanjut dibatalkan.', 'success'); await reload(); } catch (er) { toast(er.message, 'danger'); }
        }) }, 'Batal permohonan lanjut') : null) : null);
  };
  const pastHost = el('div', { class: 'am-list' });
  const pastPager = el('div');
  let page = 1;
  const drawPast = () => {
    clear(pastHost); clear(pastPager);
    if (!past.length) { pastHost.append(el('p', { class: 'muted' }, 'Belum ada sejarah pinjaman.')); return; }
    pastHost.append(...past.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(card));
    const pg = pager(past.length, page, (p) => { page = p; drawPast(); });
    if (pg) pastPager.append(pg);
  };
  sync();
  append(host,
    el('section', { class: 'am-section' },
      el('div', { class: 'row-between' }, el('h3', null, `Sedang dipinjam (${active.length})`),
        returnable.length ? el('div', { class: 'row' }, el('label', { class: 'row am-checkall' }, all, 'Pilih semua'), bulkBtn, extBtn) : null),
      active.length ? el('p', { class: 'caption', style: 'margin:0' }, 'Perlu aset lebih lama? Tekan "Mohon lanjut" (boleh pilih sebahagian aset sahaja). Tarikh pulang ialah hari terakhir; lewat dikira mulai hari berikutnya.') : null,
      active.length ? el('div', { class: 'am-list' }, active.map(card)) : emptyState('package', 'Tiada aset sedang dipinjam.', el('a', { class: 'btn', href: '#/mobiliti/pinjam' }, 'Pinjam aset'))),
    el('section', { class: 'am-section' }, el('h3', null, 'Sejarah'), pastHost, pastPager));
  drawPast();
}

/** Senarai tempahan: projek, lokasi, tarikh mula & akhir. Amaran (kalibrasi, lanjutan menunggu) dipapar selepas simpan. */
function reserveModal(getAssets, lokasiList, onChange, done) {
  const today = todayIso();
  const err = errBox();
  const projek = inp({ maxlength: 100, placeholder: 'Contoh: Commissioning Site B' });
  const lokasi = locationPicker(lokasiList, '');
  const mula = inp({ type: 'date', value: addDays(today, 1), min: today, max: addDays(today, 180) });
  const akhir = inp({ type: 'date', value: addDays(today, 3), min: today, max: addDays(today, 545) });
  const catatan = inp({ maxlength: 500 });
  const tempoh = el('span', { class: 'caption' });
  const list = el('div', { class: 'am-items' });
  const title = el('strong');
  const syncDates = () => {
    akhir.min = mula.value || today;
    const n = mula.value && akhir.value ? daysBetween(mula.value, akhir.value) : null;
    clear(tempoh).append(n === null || n < 0 ? 'Tarikh akhir mesti sama atau selepas tarikh mula.' : `Tempoh: ${n + 1} hari (${dmy(mula.value)} hingga ${dmy(akhir.value)})`);
    drawItems();
  };
  const drawItems = () => {
    const assets = getAssets();
    clear(title).append(`${assets.length} aset untuk ditempah`);
    clear(list);
    for (const a of assets) {
      const clash = (a.tempahan || []).filter((t) => !t.saya && mula.value && akhir.value && t.tarikh_mula <= akhir.value && t.tarikh_akhir >= mula.value);
      const calOut = calExp(a) && akhir.value && calExp(a) < akhir.value;
      const rm = el('button', { class: 'btn btn-ghost btn-sm icon-btn', type: 'button', 'aria-label': `Keluarkan ${assetName(a)}` }, icon('x'));
      rm.addEventListener('click', () => { resCart.delete(a.asset_no); onChange(); if (!resCart.size) m.close(); else drawItems(); });
      list.append(el('div', { class: 'am-item' },
        el('div', { class: 'am-item-h' }, el('div', { class: 'grow' }, el('strong', null, assetName(a)),
          el('div', { class: 'caption' }, `SN ${a.serial_no} · ${a.status_pinjaman}${a.pemegang_nama ? ' oleh ' + a.pemegang_nama : ''}`)), rm),
        clash.length ? el('div', { class: 'caption am-bad' }, `Bertindih: sudah ditempah ${clash.map(resText).join('; ')}`) : null,
        calOut ? el('div', { class: 'caption am-warn' }, `Kalibrasi luput ${dmy(a.calib_expiry)} (sebelum tarikh akhir)`) : null));
    }
  };
  mula.addEventListener('change', syncDates);
  akhir.addEventListener('change', syncDates);
  const m = openModal({
    title: 'Tempah aset',
    wide: true,
    body: el('div', { class: 'stack' }, err, title, list,
      el('div', { class: 'am-grid' },
        field('Nama pemohon', inp({ value: myName(), disabled: true }), { cls: 'full' }),
        field('Nama projek', projek, { required: true, cls: 'full' }),
        el('div', { class: 'field full' }, el('span', { class: 'label' }, 'Lokasi', el('span', { class: 'req' }, ' *')), lokasi.node),
        field('Tarikh mula guna', mula, { required: true }), field('Tarikh akhir (pulang)', akhir, { required: true }),
        field('Catatan', catatan, { cls: 'full' })),
      tempoh),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Sahkan tempahan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const assets = getAssets();
        if (!assets.length) { showErr(err, new Error('Senarai kosong.')); return; }
        if (!projek.value.trim() || !lokasi.get()) { showErr(err, new Error('Isi nama projek dan pilih lokasi.')); return; }
        if (!mula.value || !akhir.value || akhir.value < mula.value) { showErr(err, new Error('Tarikh akhir mesti sama atau selepas tarikh mula.')); return; }
        try {
          const r = await call('reserve', { items: assets.map((a) => a.asset_no), nama_projek: projek.value, lokasi: lokasi.get(), tarikh_mula: mula.value, tarikh_akhir: akhir.value, catatan: catatan.value });
          close();
          if (r.amaran?.length) {
            openModal({ title: 'Tempahan disimpan, ada amaran', body: el('div', { class: 'stack' }, el('p', null, `${r.tempahan.length} aset ditempah. Sila ambil perhatian:`), el('ul', null, r.amaran.map((x) => el('li', null, x)))), actions: [{ label: 'Faham' }] });
          } else toast(`${r.tempahan.length} aset ditempah ${dmy(mula.value)} hingga ${dmy(akhir.value)}.`, 'success');
          done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
  syncDates();
}

const RES_KIND = { Aktif: 'info', Diambil: 'success', Dibatal: '', Luput: '' };
function resCard(x, reload, { admin = false } = {}) {
  return el('article', { class: 'am-card' + (x.konflik ? ' warn' : '') },
    el('div', { class: 'top' },
      el('div', { style: 'min-width:0' },
        el('strong', null, x.aset ? `${x.aset.make} ${x.aset.model}` : 'Aset ' + x.asset_no),
        el('div', { class: 'sn' }, `No. ${x.asset_no}${x.aset ? ' · SN ' + x.aset.serial_no : ''}`),
        el('div', { class: 'meta' }, `${admin ? x.pemohon_nama + ' · ' : ''}${x.nama_projek} @ ${x.lokasi}`)),
      el('div', { class: 'chips' }, badge(x.status, RES_KIND[x.status]), x.konflik ? badge('Konflik', 'danger') : null)),
    el('div', { class: 'meta' }, `${dmy(x.tarikh_mula)} hingga ${dmy(x.tarikh_akhir)}`, x.catatan ? ' · ' + x.catatan : '', x.sebab_batal ? ' · dibatal: ' + x.sebab_batal : ''),
    x.konflik ? el('p', { class: 'desc am-bad' }, x.konflik) : null,
    x.boleh_batal ? el('div', { class: 'row', style: 'margin-top:8px' },
      el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => cancelResModal(x, reload) }, icon('x'), 'Batal tempahan')) : null);
}

function cancelResModal(x, done) {
  const need = !x.milik_saya;
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: need ? 'Sebab dibatalkan (dihantar ke pemohon)' : 'Pilihan' });
  const err = errBox();
  openModal({
    title: 'Batal tempahan',
    body: el('div', { class: 'stack' }, err,
      el('p', null, `${x.aset ? x.aset.make + ' ' + x.aset.model : 'Aset ' + x.asset_no}, ${dmy(x.tarikh_mula)} hingga ${dmy(x.tarikh_akhir)}${need ? ' (pemohon: ' + x.pemohon_nama + ')' : ''}.`),
      field('Sebab', why, { required: need })),
    actions: [
      { label: 'Tutup', class: 'btn-secondary' },
      { label: 'Batal tempahan', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (need && why.value.trim().length < 3) { showErr(err, new Error('Nyatakan sebab. Pemohon akan dimaklumkan melalui emel.')); return; }
        try { await call('cancelReservation', { res_id: x.res_id, sebab: why.value }); close(); toast('Tempahan dibatalkan.', 'success'); done && done(); } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

function myReservations(list, reload) {
  const live = list.filter((x) => x.status === 'Aktif');
  const old = list.filter((x) => x.status !== 'Aktif').slice(-10).reverse();
  return el('section', { class: 'am-section' },
    el('h3', null, `Tempahan saya (${live.length})`),
    live.length ? el('div', { class: 'am-list' }, live.map((x) => resCard(x, reload))) : el('p', { class: 'muted' }, 'Tiada tempahan aktif.'),
    old.length ? el('details', null, el('summary', { class: 'caption' }, `Tempahan lepas (${old.length})`), el('div', { class: 'am-list', style: 'margin-top:8px' }, old.map((x) => resCard(x, reload)))) : null);
}

/**
 * Mohon lanjut (peminjam) atau lanjutkan terus (admin). Satu tarikh baharu untuk semua aset dipilih
 * (aset lain dalam troli yang sama tidak terjejas). Sebab wajib.
 */
function extendModal(loans, done, { admin = false } = {}) {
  if (!loans.length) return;
  const today = todayIso();
  const dueMax = loans.map((m) => m.tarikh_jangka_pulang || today).sort().pop();
  const startMin = loans.map((m) => m.tarikh_mula || today).sort()[0];
  const tarikh = inp({ type: 'date', min: addDays(dueMax < today ? today : dueMax, dueMax < today ? 0 : 1), max: addDays(startMin, 365) });
  tarikh.value = addDays(dueMax < today ? today : dueMax, 2);
  const sebab = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: admin ? 'Contoh: Peminjam maklum melalui telefon, kerja di site tertangguh' : 'Contoh: Kerja di site tertangguh sebab hujan, perlu 2 hari lagi' });
  const err = errBox();
  const warn = el('div', { class: 'alert alert-warning', hidden: true });
  const late = loans.filter((m) => m.lewat);
  const luput = loans.filter((m) => calExp(m.aset) && calExp(m.aset) < today);
  const akui = akuiLuput();
  if (!admin) akui.draw(luput.map((m) => ({ nama: assetLabel(m), exp: calExp(m.aset) })));
  const syncWarn = () => {
    const w = [];
    loans.forEach((m) => { if (!admin && luput.includes(m)) return; if (m.aset?.calib_expiry && tarikh.value && m.aset.calib_expiry < tarikh.value) w.push(`${assetLabel(m)}: kalibrasi luput ${dmy(m.aset.calib_expiry)}, sebelum tarikh baharu.`); });
    warn.hidden = !w.length;
    clear(warn).append(...w.map((x) => el('div', null, x)));
  };
  tarikh.addEventListener('change', syncWarn);
  syncWarn();
  let paksa = false;
  openModal({
    title: admin ? 'Lanjutkan tarikh pulang' : loans.length === 1 ? 'Mohon lanjut tarikh pulang' : `Mohon lanjut ${loans.length} aset`,
    wide: loans.length > 1,
    body: el('div', { class: 'stack' }, err,
      el('div', { class: 'am-items' }, loans.map((m) => el('div', { class: 'am-item' },
        el('strong', null, assetLabel(m)),
        el('div', { class: 'caption' }, `${admin ? m.peminjam_nama + ' · ' : ''}Tarikh pulang semasa ${dmy(m.tarikh_jangka_pulang)}${m.bil_lanjut ? ` · sudah dilanjut ${m.bil_lanjut}x` : ''}`, m.lewat ? ' · ' : '', m.lewat ? badge('Lewat', 'danger') : null)))),
      late.length ? el('div', { class: 'alert alert-warning' }, `${late.length} aset sudah melepasi tarikh pulang. Permohonan tetap boleh dihantar, tetapi ditanda "dimohon selepas lewat".`) : null,
      field('Tarikh pulang baharu', tarikh, { required: true, hint: 'Hari terakhir untuk pulang. Dikira lewat mulai hari berikutnya.' }),
      field(admin ? 'Sebab (dihantar ke peminjam)' : 'Sebab lanjutan', sebab, { required: true }),
      warn, akui.node,
      admin ? null : el('p', { class: 'caption', style: 'margin:0' }, 'Admin aset akan dimaklumkan melalui emel. Sehingga diluluskan, tarikh pulang asal masih terpakai.')),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: admin ? 'Lanjutkan' : 'Hantar permohonan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!tarikh.value) { showErr(err, new Error('Pilih tarikh pulang baharu.')); return; }
        if (sebab.value.trim().length < 3) { showErr(err, new Error('Nyatakan sebab lanjutan.')); sebab.focus(); return; }
        if (!akui.valid()) { showErr(err, new Error(AKUI_MSG)); akui.focus(); return; }
        try {
          const ids = loans.map((m) => m.movement_id);
          if (admin) await call('adminExtend', { movement_ids: ids, tarikh_baru: tarikh.value, sebab: sebab.value, paksa });
          else await call('requestExtension', { movement_ids: ids, tarikh_baru: tarikh.value, sebab: sebab.value, akui_luput: akui.get() });
          close(); invalidate();
          toast(admin ? `Tarikh pulang dilanjutkan ke ${dmy(tarikh.value)}. Peminjam dimaklumkan.` : 'Permohonan dihantar. Admin aset akan semak.', 'success');
          done && done();
        } catch (e) {
          if (admin && e.status === 409 && /ditempah/i.test(e.message || '') && !paksa) {
            paksa = true;
            showErr(err, new Error(e.message + ' Tekan "Lanjutkan" sekali lagi untuk teruskan juga (pemohon tempahan perlu dimaklumkan).'));
          } else showErr(err, e);
        }
      }) },
    ],
  });
}

/** Admin: lulus (tarikh boleh dipendekkan) atau tolak (sebab wajib). Bertindih tempahan: perlu sahkan "teruskan juga". */
function decideModal(exts, keputusan, done) {
  const lulus = keputusan === 'Lulus';
  const one = exts.length === 1 ? exts[0] : null;
  const tarikh = one && lulus ? inp({ type: 'date', value: one.tarikh_mohon, max: one.tarikh_mohon, min: addDays(one.tarikh_asal || todayIso(), 1) }) : null;
  const note = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: lulus ? 'Pilihan, dihantar ke peminjam' : 'Sebab ditolak (dihantar ke peminjam)' });
  const err = errBox();
  const clash = exts.filter((x) => x.bertindih);
  let paksa = false;
  openModal({
    title: lulus ? (one ? 'Luluskan lanjutan' : `Luluskan ${exts.length} permohonan`) : (one ? 'Tolak lanjutan' : `Tolak ${exts.length} permohonan`),
    body: el('div', { class: 'stack' }, err,
      el('ul', { class: 'am-plain' }, exts.map((x) => el('li', null, el('strong', null, assetLabel(x)), ` · ${x.peminjam_nama} · ${dmy(x.tarikh_asal)} → ${dmy(x.tarikh_mohon)}`))),
      lulus && clash.length ? el('div', { class: 'alert alert-warning' }, `${clash.length} permohonan bertindih tempahan orang lain. Pilih tarikh lebih awal, atau teruskan juga dan maklumkan pemohon tempahan.`) : null,
      tarikh ? field('Lulus hingga', tarikh, { hint: 'Boleh lebih awal dari tarikh dimohon.' }) : lulus ? el('p', { class: 'caption' }, 'Setiap permohonan diluluskan ikut tarikh yang dimohon.') : null,
      field(lulus ? 'Catatan admin' : 'Sebab tolak', note, { required: !lulus })),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: lulus ? 'Luluskan' : 'Tolak', class: lulus ? '' : 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!lulus && note.value.trim().length < 3) { showErr(err, new Error('Nyatakan sebab tolak.')); note.focus(); return; }
        try {
          await call('decideExtension', { ext_ids: exts.map((x) => x.ext_id), keputusan: lulus ? 'Lulus' : 'Tolak', tarikh_lulus: tarikh?.value || undefined, catatan: note.value, paksa });
          close(); invalidate(); toast(lulus ? 'Lanjutan diluluskan. Peminjam dimaklumkan.' : 'Permohonan ditolak. Peminjam dimaklumkan.', 'success'); done && done();
        } catch (e) {
          if (lulus && e.status === 409 && /ditempah/i.test(e.message || '') && !paksa) {
            paksa = true;
            showErr(err, new Error(e.message + ' Tekan "Luluskan" sekali lagi untuk teruskan juga (pemohon tempahan perlu dimaklumkan).'));
          } else showErr(err, e);
        }
      }) },
    ],
  });
}

async function renderExtAdmin(host) {
  const [pend, res, hist] = await Promise.all([call('listExtensions', { skop: 'menunggu' }), call('listReservations', { skop: 'aktif' }), call('listExtensions', { skop: 'semua' })]);
  const reload = async () => { invalidate(); clear(host); await renderExtAdmin(host); };
  const picked = new Set();
  const lulusBtn = el('button', { class: 'btn btn-sm', type: 'button' });
  const tolakBtn = el('button', { class: 'btn btn-sm btn-secondary', type: 'button' });
  const sync = () => {
    clear(lulusBtn).append(icon('check'), `Lulus dipilih (${picked.size})`);
    clear(tolakBtn).append(icon('x'), `Tolak dipilih (${picked.size})`);
    lulusBtn.disabled = tolakBtn.disabled = !picked.size;
  };
  const sel_ = () => pend.filter((x) => picked.has(x.ext_id));
  lulusBtn.addEventListener('click', () => decideModal(sel_(), 'Lulus', reload));
  tolakBtn.addEventListener('click', () => decideModal(sel_(), 'Tolak', reload));
  const card = (x) => {
    const box = el('input', { type: 'checkbox', class: 'am-check', 'aria-label': `Pilih ${assetLabel(x)}` });
    box.addEventListener('change', () => { box.checked ? picked.add(x.ext_id) : picked.delete(x.ext_id); sync(); });
    const tambah = x.tarikh_asal && x.tarikh_mohon ? daysBetween(x.tarikh_asal, x.tarikh_mohon) : null;
    return el('article', { class: 'am-card' + (x.bertindih || x.lewat_semasa_mohon ? ' warn' : '') },
      el('div', { class: 'top' },
        el('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap;min-width:0' }, box,
          el('div', { style: 'min-width:0' },
            el('strong', null, assetLabel(x)),
            el('div', { class: 'sn' }, `No. ${x.asset_no}${x.aset ? ' · SN ' + x.aset.serial_no : ''}`),
            el('div', { class: 'meta' }, `${x.peminjam_nama}${x.pinjaman ? ' · ' + x.pinjaman.nama_projek + ' @ ' + x.pinjaman.lokasi : ''}`))),
        el('div', { class: 'chips' }, x.lewat_semasa_mohon ? badge('Mohon selepas lewat', 'danger') : null, x.bertindih ? badge('Bertindih tempahan', 'danger') : null,
          x.pinjaman?.bil_lanjut ? badge(`Sudah dilanjut ${x.pinjaman.bil_lanjut}x`, 'warning') : null)),
      el('div', { class: 'meta' }, `${dmy(x.tarikh_asal)} → ${dmy(x.tarikh_mohon)}${tambah !== null ? ` (+${tambah} hari)` : ''} · dimohon ${formatDateTime(x.dimohon_at)}`),
      el('p', { class: 'desc' }, 'Sebab: ' + x.sebab),
      x.amaran ? el('p', { class: 'desc am-warn' }, x.amaran) : null,
      el('div', { class: 'row', style: 'margin-top:8px' },
        el('button', { class: 'btn btn-sm', type: 'button', onclick: () => decideModal([x], 'Lulus', reload) }, icon('check'), 'Lulus'),
        el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => decideModal([x], 'Tolak', reload) }, icon('x'), 'Tolak')));
  };
  const done = hist.filter((x) => x.status !== 'Menunggu').slice(0, 20);
  sync();
  append(host,
    el('section', { class: 'am-section' },
      el('div', { class: 'row-between' }, el('h3', null, `Permohonan lanjut menunggu (${pend.length})`), pend.length > 1 ? el('div', { class: 'row' }, lulusBtn, tolakBtn) : null),
      pend.length ? el('div', { class: 'am-list' }, pend.map(card)) : emptyState('circle-check', 'Tiada permohonan lanjut menunggu.')),
    el('section', { class: 'am-section' },
      el('h3', null, `Tempahan aktif (${res.length})`),
      el('p', { class: 'caption', style: 'margin:0' }, '"Konflik": aset masih dipinjam orang lain melepasi tarikh mula tempahan. Hubungi peminjam atau batalkan tempahan.'),
      res.length ? el('div', { class: 'am-list' }, res.map((x) => resCard(x, reload, { admin: true }))) : el('p', { class: 'muted' }, 'Tiada tempahan aktif.')),
    done.length ? el('section', { class: 'am-section' },
      el('h3', null, 'Keputusan lanjutan terkini'),
      el('ol', { class: 'timeline' }, done.map((x) => el('li', null,
        el('div', null, el('strong', null, assetLabel(x)), ' · ', x.peminjam_nama, ' ', badge(x.status, x.status === 'Lulus' ? 'success' : x.status === 'Ditolak' ? 'danger' : '')),
        el('div', { class: 't' }, extHistText(x)),
        x.decided_by_name ? el('div', { class: 't' }, `${x.decided_by_name} · ${formatDateTime(x.decided_at)}`) : null)))) : null);
}

/** Pulang satu atau beberapa aset sekali gus. Rosak: catatan + gambar wajib bagi aset itu sahaja. */
function returnModal(loans, done) {
  if (!loans.length) return;
  const today = todayIso();
  const minDate = loans.map((m) => m.tarikh_mula || (m.tarikh_pinjam || '').slice(0, 10)).filter(Boolean).sort().pop() || '';
  const tarikh = inp({ type: 'date', max: today, min: minDate, value: today });
  const err = errBox();
  const rows = loans.map((m) => {
    const note = el('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'Nyatakan kerosakan / komponen hilang (wajib)' });
    const pic = filePicker({ label: 'Gambar bukti', accept: 'image/*', pdf: false, camera: true, hint: 'Wajib bila rosak.' });
    const extra = el('div', { class: 'stack', hidden: true }, note, pic.node);
    const seg = segmented([['Baik', 'Baik'], ['Rosak', 'Rosak / hilang komponen']], 'Baik', (k) => { extra.hidden = k === 'Baik'; });
    const node = el('div', { class: 'am-item' },
      el('div', { class: 'am-item-h' }, el('div', { class: 'grow' }, el('strong', null, m.aset ? `${m.aset.make} ${m.aset.model}` : 'Aset ' + m.asset_no), el('div', { class: 'caption' }, `No. ${m.asset_no}${m.aset ? ' · SN ' + m.aset.serial_no : ''}`)), seg.node),
      // Tempat asal supaya staf simpan semula di tempat yang betul
      m.aset?.lokasi_asal ? el('div', { class: 'am-home' }, icon('map-pin'), 'Simpan semula di ' + [m.aset.lokasi_asal, rakText(m.aset)].filter(Boolean).join(' · ')) : null,
      extra);
    return { m, seg, note, pic, extra, node };
  });
  const allGood = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('circle-check'), 'Semua baik');
  allGood.addEventListener('click', () => rows.forEach((r) => { r.seg.set('Baik'); r.extra.hidden = true; }));
  openModal({
    title: loans.length === 1 ? 'Pulangkan aset' : `Pulangkan ${loans.length} aset`,
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('div', { class: 'row-between' }, el('strong', null, 'Keadaan semasa pulang'), loans.length > 1 ? allGood : null),
      el('div', { class: 'am-items' }, rows.map((r) => r.node)),
      field('Tarikh pulang', tarikh, { required: true })),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Hantar pemulangan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const bad = rows.find((r) => r.seg.get() === 'Rosak' && (r.note.value.trim().length < 3 || !r.pic.get()));
        if (bad) { showErr(err, new Error(`Aset rosak (${bad.m.asset_no}): isi catatan dan tangkap gambar bukti.`)); return; }
        try {
          await call('returnAssets', {
            tarikh_pulang: tarikh.value,
            items: rows.map((r) => ({ movement_id: r.m.movement_id, keadaan_pulang: r.seg.get(), catatan: r.seg.get() === 'Rosak' ? r.note.value : '', gambar: r.seg.get() === 'Rosak' ? upload(r.pic) : undefined })),
          });
          close(); toast(`${rows.length} aset dipulangkan. Status: menunggu pengesahan admin.`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/** Admin sahkan pemulangan (sistem lama: approve_return) atau terima terus aset yang masih dipinjam. */
function approveModal(target, lokasiList, done) {
  const asset = target.asset || target.aset || {};
  const keadaan = sel([['Baik', 'Baik (sempurna / tiada kerosakan)'], ['Rosak', 'Rosak'], ['Hilang komponen', 'Hilang komponen']], target.keadaan_pulang === 'Rosak' ? 'Rosak' : 'Baik');
  const lokasi = locationPicker(lokasiList, asset.lokasi_asal || 'HQ');
  const note = inp({ maxlength: 500 });
  const rak = inp({ maxlength: 20, value: asset.rak || '', placeholder: 'Contoh: B' });
  const level = inp({ maxlength: 20, value: asset.level || '', placeholder: 'Contoh: 3' });
  const err = errBox();
  openModal({
    title: 'Sahkan pemulangan',
    body: el('div', { class: 'stack' }, err,
      el('p', null, el('strong', null, asset.make ? `${asset.make} ${asset.model}` : 'Aset ' + (target.asset_no || '')), asset.serial_no ? ` · SN ${asset.serial_no}` : ''),
      target.peminjam_nama ? el('p', { class: 'caption' }, `Peminjam: ${target.peminjam_nama}${target.keadaan_pulang ? ' · dilapor ' + target.keadaan_pulang : ''}${target.catatan_pulang ? ' · ' + target.catatan_pulang : ''}`) : null,
      target.ada_gambar_pulang ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: target.movement_id })) }, 'Lihat gambar dari peminjam') : null,
      field('Keadaan akhir (semakan fizikal)', keadaan, { required: true }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Lokasi simpanan', el('span', { class: 'req' }, ' *')), lokasi.node),
      CIRI.rak ? el('div', { class: 'am-grid' }, field('Rak', rak, { hint: 'Betulkan jika disimpan di rak lain.' }), field('Level', level)) : null,
      field('Catatan', note)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Sahkan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!lokasi.get()) { showErr(err, new Error('Pilih atau taip lokasi simpanan.')); return; }
        // Rak / Level dihantar bila diubah sahaja (undefined = kekal)
        const changed = (input, old) => (CIRI.rak && input.value.trim() !== String(old || '').trim() ? input.value : undefined);
        try {
          await call('approveReturn', { movement_id: target.movement_id, asset_no: target.movement_id ? undefined : target.asset_no, keadaan_akhir: keadaan.value, lokasi_akhir: lokasi.get(), catatan: note.value,
            rak: changed(rak, asset.rak), level: changed(level, asset.level) });
          close(); invalidate(); toast(`Aset kini Tersedia di ${lokasi.get()}.`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

async function renderApprovals(host) {
  const [rows, d] = await Promise.all([loadMovements('aktif'), loadAssets()]);
  const pending = rows.filter((m) => m.status === 'Menunggu pengesahan');
  const out = rows.filter((m) => m.status === 'Dipinjam');
  const reload = async () => { invalidate(); clear(host); await renderApprovals(host); };
  const card = (m) => el('article', { class: 'am-card' + (m.lewat ? ' warn' : '') },
    el('div', { class: 'top' },
      el('div', { style: 'min-width:0' },
        el('strong', null, m.aset ? `${m.aset.make} ${m.aset.model}` : 'Aset ' + m.asset_no),
        el('div', { class: 'sn' }, `No. ${m.asset_no}${m.aset ? ' · SN ' + m.aset.serial_no : ''}`),
        el('div', { class: 'meta' }, `${m.peminjam_nama} · ${m.nama_projek} @ ${m.lokasi}`)),
      el('div', { class: 'chips' }, m.keadaan_pulang ? badge(m.keadaan_pulang, m.keadaan_pulang === 'Baik' ? 'success' : 'warning') : null, m.lewat ? badge('Lewat', 'danger') : null)),
    el('div', { class: 'meta' }, `Pinjam ${loanDates(m)}`, m.tarikh_pulang ? ` · pulang ${formatDate(m.tarikh_pulang)}` : '',
      m.keadaan_pinjam && m.keadaan_pinjam !== 'Baik' ? ` · semasa ambil: ${m.keadaan_pinjam}` : ''),
    extLine(m) ? el('div', { class: 'meta' }, extLine(m), m.lanjut_menunggu ? el('a', { href: '#/mobiliti/lanjut', style: 'margin-left:6px' }, 'Semak') : null) : null,
    akuiLine(m),
    m.catatan_pulang ? el('p', { class: 'desc' }, m.catatan_pulang) : null,
    el('div', { class: 'row', style: 'margin-top:8px' },
      m.ada_gambar_pulang ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: m.movement_id })) }, icon('camera'), 'Gambar') : null,
      el('button', { class: 'btn btn-sm', type: 'button', onclick: () => approveModal(m, d.lokasi_list || [], reload) }, icon('check'), m.status === 'Dipinjam' ? 'Terima terus' : 'Sahkan'),
      m.status === 'Dipinjam' && !m.lanjut_menunggu ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => extendModal([m], reload, { admin: true }) }, icon('calendar'), 'Lanjutkan') : null));
  append(host,
    el('section', { class: 'am-section' }, el('h3', null, `Menunggu pengesahan (${pending.length})`),
      pending.length ? el('div', { class: 'am-list' }, pending.map(card)) : emptyState('circle-check', 'Tiada pemulangan menunggu pengesahan.')),
    el('section', { class: 'am-section' }, el('h3', null, `Sedang dipinjam (${out.length})`),
      el('p', { class: 'caption', style: 'margin:0' }, 'Guna "Terima terus" bila staf pulangkan aset tangan ke tangan tanpa rekod di portal.'),
      out.length ? el('div', { class: 'am-list' }, out.map(card)) : el('p', { class: 'muted' }, 'Tiada aset sedang dipinjam.')));
}

// ------------------------------------------------------------------ kenderaan (21/12/2026, dipindah dari Compliance)
// Peraturan & role di Apps Script (Kenderaan.gs). Butiran penuh (roadtax, audit, kandungan) hanya dihantar kepada
// admin, auditor, roadtax dan PIC kenderaan itu; emel PIC & dokumen roadtax untuk admin + roadtax sahaja.
const KAT_KENDERAAN = ['Kereta', 'Motosikal', 'Van', 'Pikap', 'Lori'];
const RT_KIND = { Tamat: 'danger', 'Hampir tamat': 'warning', Aktif: 'success', 'Tiada tarikh': '' };
const fullV = (k) => k.roadtax_status !== undefined;
const vName = (k) => [k.make, k.model].filter(Boolean).join(' ');
const hrefV = (no, sub = '') => '#/kenderaan/' + (sub ? sub + '/' : '') + encodeURIComponent(no);
/** Kunci padanan lokasi: sama dengan compactLoc_ di Apps Script. */
const compactLoc = (s) => String(s ?? '').toUpperCase().replace(/\s*-\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\s*$/, '').replace(/[^A-Z0-9]/g, '');
/** No. plat muncul sebagai perkataan dalam teks lokasi: sama dengan plateInText_ di Apps Script. */
function plateInText(plate, text) {
  const c = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 2) return false;
  return new RegExp('(^|[^A-Z0-9])' + c.split('').join('[\\s.\\-]*') + '($|[^A-Z0-9])').test(String(text || '').toUpperCase());
}
function rtText(k) {
  if (k.roadtax_hari === null || k.roadtax_hari === undefined) return '';
  return k.roadtax_hari < 0 ? `tamat ${Math.abs(k.roadtax_hari)} hari lalu` : k.roadtax_hari === 0 ? 'tamat hari ini' : `${k.roadtax_hari} hari lagi`;
}
function rtBadge(k) {
  if (!k.roadtax_status) return null;
  return badge(k.roadtax_status === 'Tiada tarikh' ? 'Tiada tarikh roadtax' : 'Roadtax ' + k.roadtax_status.toLowerCase(), RT_KIND[k.roadtax_status]);
}
function vAuditBadge(k) {
  if (!fullV(k)) return null;
  return k.diaudit_bulan_ini ? badge(`Diaudit: ${k.audit_status || '-'}`, k.audit_status === 'Rosak' ? 'danger' : 'success') : badge('Belum audit bulan ini', 'warning');
}
const notActive = () => el('div', { class: 'alert alert-info' }, el('span', null, 'Ciri kenderaan aktif selepas Apps Script AMS dikemas kini.',
  isAdmin() ? ' Admin: tampal kod AMS terkini, kemudian jalankan setupSystem() dalam editor Apps Script AMS.' : ''));

async function routeVehicles(v, h) {
  const rest = h.split('?')[0].slice('#/kenderaan'.length).replace(/^\//, '');
  if (!rest) return renderVehicles(v, new URLSearchParams(h.split('?')[1] || ''));
  if (rest === 'baru') return renderVehicleForm(v, null);
  if (rest === 'maintenance') return renderMaintenance(v, new URLSearchParams(h.split('?')[1] || ''));
  if (rest.startsWith('ubah/')) return renderVehicleForm(v, decodeURIComponent(rest.slice(5)));
  if (rest.startsWith('audit/')) return renderVehicleAudit(v, decodeURIComponent(rest.slice(6)));
  return renderVehicleDetail(v, decodeURIComponent(rest));
}

/** Papan pemuka: kenderaan jagaan pengguna (PIC) dengan butang audit bulan ini. */
function myVehicles(d) {
  const mine = CIRI.kenderaan ? (d.kenderaan || []).filter((k) => k.pic_saya) : [];
  if (!mine.length) return null;
  return el('section', { class: 'card stack' },
    el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, `Kenderaan jagaan anda (${mine.length})`),
      el('a', { class: 'btn btn-ghost btn-sm', href: '#/kenderaan?f=saya' }, 'Lihat', icon('chevron-right'))),
    el('ul', { class: 'am-act-list' }, mine.map((k) => el('li', null,
      el('div', { class: 'am-act am-act-static' },
        el('div', { class: 'grow' }, el('a', { href: hrefV(k.asset_no) }, el('strong', { class: 'am-plate' }, k.serial_no)),
          el('div', { class: 'caption' }, [k.kategori, vName(k), k.lokasi].filter(Boolean).join(' · '))),
        el('div', { class: 'end' }, el('div', { class: 'chips' }, maintBadge(k), rtBadge(k), vAuditBadge(k)),
          canLapor(k) ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => laporModal(k, () => route()) }, icon('triangle-alert'), 'Lapor masalah') : null,
          !k.diaudit_bulan_ini && CIRI.audit_kenderaan ? el('a', { class: 'btn btn-sm', href: hrefV(k.asset_no, 'audit') }, icon('clipboard-check'), 'Audit sekarang') : null))))));
}

/** Papan pemuka: ringkasan kenderaan untuk admin, auditor dan roadtax. */
function vehicleSummary(d) {
  const K = d.kenderaan || [];
  if (!CIRI.kenderaan || !K.length || !(canRoadtax() || canAudit())) return null;
  const n = (f) => K.filter(f).length;
  return el('section', { class: 'stack' },
    el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Kenderaan'), el('a', { class: 'btn btn-ghost btn-sm', href: '#/kenderaan' }, 'Buka kenderaan', icon('chevron-right'))),
    vehicleKpis(K, n));
}
function vehicleKpis(K, n) {
  return kpiRow(
    kpi('Jumlah kenderaan', K.length, { href: '#/kenderaan' }),
    kpi('Roadtax tamat', n((k) => k.roadtax_status === 'Tamat'), { tone: 'bad', href: '#/kenderaan?f=tamat' }),
    kpi('Roadtax ≤ 30 hari', n((k) => k.roadtax_status === 'Hampir tamat'), { tone: 'warn', href: '#/kenderaan?f=hampir' }),
    kpi('Belum audit bulan ini', n((k) => !k.diaudit_bulan_ini), { tone: 'warn', href: '#/kenderaan?f=belum_audit' }),
    // keadaan dari rekod maintenance: admin + auditor sahaja
    ...(CIRI.maintenance && canAudit() ? [['Good', 'good', 'tiada masalah direkod'], ['Satisfactory', 'info', 'ada masalah, boleh guna'], ['Need to repair', 'bad', 'belum dihantar'], ['Repairing', 'warn', 'di bengkel']]
      .map(([x, tone, sub]) => kpi(x, n((k) => k.maint?.keadaan === x), { tone, sub, href: '#/kenderaan?f=' + encodeURIComponent('m:' + x) })) : []));
}

const V_FILTERS = [['', 'Semua kenderaan'], ['saya', 'Jagaan saya'], ['tamat', 'Roadtax tamat'], ['hampir', 'Roadtax tamat ≤ 30 hari'], ['rt90', 'Roadtax tamat ≤ 90 hari'],
  ['tiada_rt', 'Tiada tarikh roadtax'], ['belum_audit', 'Belum audit bulan ini'], ['tiada_pic', 'Tiada PIC']];
function matchV(k, f) {
  if (f.startsWith('m:')) return k.maint?.keadaan === f.slice(2);
  switch (f) {
    case 'saya': return k.pic_saya;
    case 'tamat': return k.roadtax_status === 'Tamat';
    case 'hampir': return k.roadtax_status === 'Hampir tamat';
    case 'rt90': return typeof k.roadtax_hari === 'number' && k.roadtax_hari <= 90;
    case 'tiada_rt': return k.roadtax_status === 'Tiada tarikh';
    case 'belum_audit': return fullV(k) && !k.diaudit_bulan_ini;
    case 'tiada_pic': return !k.pic_nama;
    case 'tanpa_emel': return Boolean(k.pic_nama) && !k.pic_email;
    default: return true;
  }
}

function vehicleCard(k) {
  const card = el('article', { class: 'am-acard', tabindex: '0', role: 'button', 'aria-label': `${k.serial_no}, buka butiran` },
    el('div', { class: 'am-acard-top' }, el('span', { class: 'am-cat' }, k.kategori || 'Kenderaan'), k.pic_saya ? badge('Jagaan anda', 'info') : null),
    el('h4', { class: 'am-plate' }, k.serial_no),
    vName(k) ? el('div', { class: 'caption', style: 'margin-top:-4px' }, vName(k)) : null,
    el('dl', { class: 'am-mini' },
      el('div', null, el('dt', null, 'Lokasi'), el('dd', null, dash(k.lokasi))),
      el('div', null, el('dt', null, 'PIC'), el('dd', null, k.pic_nama || el('span', { class: 'am-warn' }, 'Tiada PIC')))),
    fullV(k) ? el('div', { class: 'am-acard-foot' }, el('div', { class: 'chips' }, maintBadge(k), rtBadge(k), vAuditBadge(k)),
      typeof k.bil_kandungan === 'number' ? el('span', { class: 'caption num' }, `${k.bil_kandungan} barang`) : null) : null);
  const open = () => { location.hash = hrefV(k.asset_no); };
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return card;
}

const V_COLS = [['No.', 6], ['No. Plat', 14], ['Jenis', 12], ['Jenama', 14], ['Model', 16], ['Lokasi', 18], ['PIC', 22], ['Emel PIC', 26], ['Roadtax Tamat', 14],
  ['Status Roadtax', 14], ['Audit Terakhir', 13], ['Status Audit', 12], ['Bil. Barang', 10], ['Nama Lokasi Dalam AMS', 30], ['Catatan', 36]];
function vehicleXlsx(rows) {
  const bytes = buildXlsx([{ name: 'Kenderaan', columns: V_COLS.map(([header, width]) => ({ header, width })), rows: rows.map((k) => [
    k.asset_no, k.serial_no, dash(k.kategori), dash(k.make), dash(k.model), dash(k.lokasi), dash(k.pic_nama), dash(k.pic_email),
    k.roadtax_expiry ? formatDate(k.roadtax_expiry) : '-', dash(k.roadtax_status), k.last_audit_date ? formatDate(k.last_audit_date) : '-', dash(k.audit_status),
    typeof k.bil_kandungan === 'number' ? k.bil_kandungan : '-', (k.nama_lokasi || []).join(' | ') || '-', dash(k.catatan)]) }]);
  downloadBytes(bytes, XLSX_MIME, `Senarai_Kenderaan_${stamp()}.xlsx`);
  toast(`${rows.length} kenderaan dimuat turun sebagai Excel.`, 'success');
}

async function renderVehicles(v, params) {
  const d = await loadAssets();
  if (!CIRI.kenderaan) { append(clear(v), el('h2', null, 'Kenderaan'), notActive()); return; }
  const K = d.kenderaan;
  const full = canRoadtax() || canAudit();
  const n = (f) => K.filter(f).length;
  const filters = full ? [...V_FILTERS, ...(CIRI.maintenance && canAudit() ? Object.keys(KEADAAN_KIND).map((x) => ['m:' + x, 'Keadaan: ' + x]) : []), ...(canRoadtax() ? [['tanpa_emel', 'PIC tanpa emel']] : [])] : [['', 'Semua kenderaan'], ['saya', 'Jagaan saya'], ['tiada_pic', 'Tiada PIC']];
  const kats = [...new Set(K.map((k) => k.kategori).filter(Boolean))].sort();
  const q = inp({ type: 'search', placeholder: 'Cari no. plat, jenama, model, lokasi, PIC', 'aria-label': 'Cari kenderaan' });
  const kat = sel([['', 'Semua jenis'], ...kats.map((x) => [x, x])], params.get('jenis') || '');
  const st = sel(filters, params.get('f') || '');
  kat.setAttribute('aria-label', 'Jenis kenderaan');
  st.setAttribute('aria-label', 'Tapis kenderaan');
  const count = el('span', { class: 'caption' });
  const host = el('div', { class: 'am-cards' });
  const pagerHost = el('div');
  let shown = [];
  let page = 1;
  const draw = () => {
    clear(host); clear(pagerHost);
    if (!shown.length) { host.append(emptyState('car', K.length ? 'Tiada kenderaan sepadan.' : 'Belum ada kenderaan didaftar.')); return; }
    host.append(...shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(vehicleCard));
    const pg = pager(shown.length, page, (p) => { page = p; draw(); host.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    if (pg) pagerHost.append(pg);
  };
  const filter = () => {
    const term = q.value.trim().toLowerCase();
    const termC = compactLoc(term);
    shown = K.filter((k) => matchV(k, st.value) && (!kat.value || k.kategori === kat.value)
      && (!term || `${k.asset_no} ${k.serial_no} ${k.kategori} ${k.make} ${k.model} ${k.lokasi} ${k.pic_nama} ${(k.nama_lokasi || []).join(' ')}`.toLowerCase().includes(term)
        || (termC && compactLoc(k.serial_no).includes(termC))));
    clear(count).append(`${shown.length} daripada ${K.length} kenderaan`);
    page = 1;
    draw();
  };
  q.addEventListener('input', filter);
  [kat, st].forEach((s) => s.addEventListener('change', filter));
  const xls = canRoadtax() ? el('button', { class: 'btn btn-secondary', type: 'button' }, icon('file-spreadsheet'), 'Excel') : null;
  xls?.addEventListener('click', () => (shown.length ? vehicleXlsx(shown) : toast('Tiada kenderaan untuk dimuat turun.', 'info')));
  const noPic = n((k) => !k.pic_nama);
  append(clear(v),
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'Kenderaan'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, full ? 'Roadtax, PIC dan audit kenderaan' : 'Kenderaan syarikat, lokasi dan PIC')),
      el('div', { class: 'row' }, CIRI.maintenance && canAudit() ? el('a', { class: 'btn btn-secondary', href: '#/kenderaan/maintenance' }, icon('wrench'), 'Maintenance') : null, xls,
        isAdmin() ? el('a', { class: 'btn', href: '#/kenderaan/baru' }, icon('plus'), 'Tambah kenderaan') : null)),
    full && K.length ? vehicleKpis(K, n) : null,
    // .alert ialah flex: bungkus dalam satu span supaya teks + pautan mengalir sebagai satu ayat
    full && noPic ? el('div', { class: 'alert alert-warning' }, el('span', null, `${noPic} kenderaan belum ada PIC. `,
      isAdmin() ? 'Isi PIC melalui Kemaskini kenderaan supaya PIC boleh audit dan terima peringatan roadtax. ' : '',
      el('a', { href: '#/kenderaan?f=tiada_pic' }, 'Lihat senarai'))) : null,
    el('div', { class: 'am-filters' }, q, kat, st), count, host, pagerHost);
  filter();
}

/** Satu baris peralatan dalam / berkaitan kenderaan. */
function itemLine(x, out = false) {
  const label = [x.make, x.model].filter(Boolean).join(' ') || x.kategori || 'Aset ' + x.asset_no;
  const where = x.status_pinjaman && x.status_pinjaman !== 'Tersedia' ? `${x.status_pinjaman}${x.pemegang_nama ? ' oleh ' + x.pemegang_nama : ''}` : `kini di ${x.lokasi_semasa || x.lokasi_asal || '-'}`;
  return el('li', null, el('a', { href: '#/aset/' + encodeURIComponent(x.asset_no) }, label), ` · No. ${x.asset_no}${x.serial_no ? ' · SN ' + x.serial_no : ''}`,
    el('span', { class: 'caption' }, out ? ' · ' + where : rakText(x) ? ' · ' + rakText(x) : ''));
}

async function renderVehicleDetail(v, no) {
  const k = await call('getAsset', { asset_no: no });
  if (!isVeh(k)) { location.replace('#/aset/' + encodeURIComponent(no)); return; }
  const reload = () => { invalidate(); route(); };
  const kv = (label, val) => [el('dt', null, label), el('dd', null, val === null || val === undefined || val === '' ? '-' : val)];
  const full = fullV(k);
  const kand = k.kandungan;
  const fileBtn = (label, payload, title) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile(payload, title)) }, label);
  const btns = [
    canRoadtax() ? el('button', { class: 'btn', type: 'button', onclick: () => roadtaxModal(k, reload) }, icon('calendar'), 'Kemas kini roadtax') : null,
    canRoadtax() && k.ada_roadtax ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ asset_no: no, jenis: 'roadtax' }, 'Roadtax · ' + k.serial_no)) }, icon('file-text'), 'Lihat roadtax') : null,
    k.boleh_audit && CIRI.audit_kenderaan ? el('a', { class: canRoadtax() ? 'btn btn-secondary' : 'btn', href: hrefV(no, 'audit') }, icon('clipboard-check'), 'Audit kenderaan') : null,
    isAdmin() ? el('a', { class: 'btn btn-secondary', href: hrefV(no, 'ubah') }, icon('pencil'), 'Kemaskini') : null,
    isAdmin() ? el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => disposeModal(k) }, icon('x'), 'Lupus') : null,
  ];
  append(clear(v),
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: '#/kenderaan' }, icon('arrow-left'), 'Senarai kenderaan')),
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { class: 'am-plate', style: 'margin:0' }, k.serial_no), el('p', { class: 'caption', style: 'margin:2px 0 0' }, [k.kategori, vName(k)].filter(Boolean).join(' · '))),
      el('div', { class: 'chips' }, maintBadge(k, true), rtBadge(k), vAuditBadge(k), k.pic_saya ? badge('Jagaan anda', 'info') : null)),
    el('section', { class: 'card stack' },
      el('div', { class: 'am-detail-page' },
        el('dl', { class: 'kv' },
          kv('No. aset', k.asset_no), kv('Jenis', k.kategori), kv('Jenama / model', vName(k)), kv('Lokasi', k.lokasi_asal),
          kv('PIC', k.pic_nama ? `${k.pic_nama}${k.pic_email ? ' · ' + k.pic_email : ''}` : el('span', { class: 'am-warn' }, 'Tiada PIC')),
          ...(k.maint ? kv('Keadaan', k.maint.keadaan + (k.maint.nota ? ` (${k.maint.nota})` : '')) : []),
          ...(full ? [
            kv('Roadtax tamat', k.roadtax_expiry ? `${formatDate(k.roadtax_expiry)}${rtText(k) ? ' (' + rtText(k) + ')' : ''}` : null),
            kv('Audit terakhir', k.last_audit_date ? `${formatDate(k.last_audit_date)} · ${k.audit_status}${k.audit_remark ? ' · ' + k.audit_remark : ''}` : null),
            kv('Nama lokasi peralatan', (k.nama_lokasi || []).length ? k.nama_lokasi.join(' · ') : null),
            kv('Catatan', k.catatan)] : [])),
        photoBox(k, 'side')),
      btns.some(Boolean) ? el('div', { class: 'row' }, btns) : null),
    maintSection(k, reload),
    k.roadtax_log ? el('section', { class: 'card stack' }, el('h3', null, 'Sejarah roadtax'),
      k.roadtax_log.length ? el('ol', { class: 'timeline' }, k.roadtax_log.map((l) => el('li', null,
        el('div', null, el('strong', null, l.tarikh_tamat ? 'Tamat ' + formatDate(l.tarikh_tamat) : 'Tiada tarikh'), ` · ${l.oleh_nama || '-'}`),
        el('div', { class: 't' }, `Direkod ${formatDateTime(l.dikemas_kini)}`, l.catatan ? ' · ' + l.catatan : ''),
        l.ada_dokumen ? fileBtn('Lihat dokumen', { asset_no: no, jenis: 'roadtax_log', log_id: l.log_id }, 'Roadtax · ' + k.serial_no) : null)))
        : el('p', { class: 'muted' }, 'Belum ada rekod roadtax.')) : null,
    kand ? el('section', { class: 'card stack' }, el('h3', null, `Barang dalam kenderaan (${kand.dijangka.length})`),
      el('p', { class: 'caption', style: 'margin:0' }, 'Peralatan yang lokasinya kenderaan ini dan tidak dipinjam. Disemak dalam audit kenderaan.'),
      kand.dijangka.length ? el('ul', { class: 'am-plain' }, kand.dijangka.map((x) => itemLine(x))) : el('p', { class: 'muted' }, 'Tiada peralatan direkod dalam kenderaan ini.'),
      kand.di_luar.length ? el('details', null, el('summary', { class: 'caption' }, `Barang kenderaan ini yang sedang di luar / dipinjam (${kand.di_luar.length})`),
        el('ul', { class: 'am-plain', style: 'margin-top:8px' }, kand.di_luar.map((x) => itemLine(x, true)))) : null) : null,
    k.audit ? el('section', { class: 'card stack' }, el('h3', null, 'Sejarah audit kenderaan'),
      k.audit.length ? el('ol', { class: 'timeline' }, k.audit.map((x) => el('li', null,
        el('div', null, el('strong', null, formatDate(x.tarikh)), ' ', badge(x.keadaan, x.keadaan === 'Rosak' ? 'danger' : 'success'), ` oleh ${x.auditor_nama || '-'}`),
        el('div', { class: 't' }, `Barang: ${x.kandungan.ada} Ada · ${x.kandungan.tiada} Tiada · ${x.kandungan.rosak} Rosak`),
        x.catatan ? el('div', null, x.catatan) : null,
        x.masalah.length ? el('ul', { class: 'am-plain am-bad' }, x.masalah.map((m) => el('li', null, `${m.status}: ${m.label || 'Aset ' + m.asset_no} (No. ${m.asset_no})${m.catatan ? ' · ' + m.catatan : ''}`))) : null,
        x.ada_gambar ? fileBtn('Lihat gambar', { asset_no: no, jenis: 'audit', audit_id: x.audit_id }, 'Audit ' + k.serial_no + ' · ' + formatDate(x.tarikh)) : null)))
        : el('p', { class: 'muted' }, 'Belum ada audit kenderaan.')) : null);
}

/** HR / admin: tarikh tamat baharu (wajib) + dokumen (pilihan). Sejarah disimpan; dokumen lama tidak dipadam. */
function roadtaxModal(k, done) {
  const tarikh = inp({ type: 'date' });
  const dok = filePicker({ label: 'Dokumen roadtax', hint: 'Pilihan: PDF atau gambar roadtax baharu. Dokumen lama tetap disimpan.' });
  const note = inp({ maxlength: 500, placeholder: 'Contoh: Diperbaharui 12 bulan' });
  const err = errBox();
  openModal({
    title: 'Kemas kini roadtax ' + k.serial_no,
    body: el('div', { class: 'stack' }, err,
      el('p', { class: 'caption', style: 'margin:0' }, `Tarikh tamat sekarang: ${k.roadtax_expiry ? formatDate(k.roadtax_expiry) + (rtText(k) ? ' (' + rtText(k) + ')' : '') : 'tiada'}`),
      field('Tarikh tamat baharu', tarikh, { required: true, hint: 'Ikut tarikh pada roadtax. Tarikh lebih awal dibenarkan untuk pembetulan.' }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Dokumen roadtax'), dok.node),
      field('Catatan', note)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan roadtax', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!tarikh.value) { showErr(err, new Error('Pilih tarikh tamat roadtax.')); return; }
        try {
          await call('updateRoadtax', { asset_no: k.asset_no, tarikh_tamat: tarikh.value, dokumen: upload(dok), catatan: note.value });
          close(); invalidate(); toast(`Roadtax ${k.serial_no} dikemas kini: tamat ${formatDate(tarikh.value)}.`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/**
 * Nama lokasi peralatan yang bermaksud kenderaan ini (contoh "Hilux (VBA 1234)"). No. plat sentiasa dipadankan.
 * Pilihan dari lokasi peralatan sedia ada (dengan bilangan barang), cadangan yang mengandungi no. plat, atau nama ditaip.
 */
function aliasPicker(d, others, initial, getPlate) {
  const groups = new Map();   // kunci -> { label, n }
  d.peralatan.forEach((a) => {
    const seen = new Set();
    [String(a.lokasi_semasa || '').trim() || a.lokasi_asal, a.lokasi_asal].forEach((raw) => {
      const key = compactLoc(raw);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const g = groups.get(key) || { label: String(raw).trim(), n: 0 };
      g.n += 1;
      groups.set(key, g);
    });
  });
  const owner = new Map();    // kunci milik kenderaan lain -> no. plat (tak boleh dipilih)
  others.forEach((x) => [x.serial_no, ...(x.nama_lokasi || [])].forEach((s) => { const c = compactLoc(s); if (c && !owner.has(c)) owner.set(c, x.serial_no); }));
  const picked = new Map();   // kunci -> label
  initial.forEach((s) => { const c = compactLoc(s); if (c) picked.set(c, s); });
  const info = el('div', { class: 'caption' });
  const list = el('div', { class: 'am-alias' });
  const q = inp({ type: 'search', placeholder: 'Cari nama lokasi peralatan', 'aria-label': 'Cari nama lokasi peralatan' });
  const custom = inp({ maxlength: 100, placeholder: 'Atau taip nama lain', 'aria-label': 'Nama lokasi lain' });
  const add = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('plus'), 'Tambah');
  const row = (key, label, n, suggest) => {
    const own = owner.get(key);
    const box = el('input', { type: 'checkbox', checked: picked.has(key), disabled: Boolean(own) });
    box.addEventListener('change', () => {
      if (!box.checked) { picked.delete(key); return; }
      if (picked.size >= 10) { box.checked = false; toast('Maksimum 10 nama lokasi setiap kenderaan.', 'warning'); return; }
      picked.set(key, label);
    });
    return el('label', { class: own ? 'off' : null }, box, el('span', { class: 'grow' }, label,
      el('span', { class: 'caption' }, ` · ${n ? n + ' barang' : 'tiada barang'}`, own ? ` · sudah dipadankan ke ${own}` : '', suggest ? ' · cadangan' : '')));
  };
  function draw() {
    const plate = getPlate();
    const pk = compactLoc(plate);
    const auto = pk && groups.get(pk);
    clear(info).append(pk
      ? `No. plat sentiasa dipadankan${auto ? ` (${auto.n} barang di "${auto.label}")` : ''}. Tanda nama lokasi lain yang juga bermaksud kenderaan ini.`
      : 'Isi no. plat dahulu. Kemudian tanda nama lokasi lain yang bermaksud kenderaan ini.');
    const term = compactLoc(q.value);
    const rows = [];
    const done = new Set();
    picked.forEach((label, key) => { done.add(key); rows.push(row(key, label, groups.get(key)?.n || 0, false)); });
    groups.forEach((g, key) => { if (!done.has(key) && key !== pk && plateInText(plate, g.label)) { done.add(key); rows.push(row(key, g.label, g.n, true)); } });
    if (term) {
      let c = 0;
      groups.forEach((g, key) => { if (c < 30 && !done.has(key) && key !== pk && key.includes(term)) { done.add(key); c += 1; rows.push(row(key, g.label, g.n, false)); } });
    }
    clear(list).append(...(rows.length ? rows : [el('p', { class: 'caption', style: 'margin:4px' }, term ? 'Tiada nama lokasi sepadan.' : 'Tiada cadangan. Cari nama lokasi peralatan di atas, atau taip nama lain.')]));
  }
  q.addEventListener('input', draw);
  const addCustom = () => {
    const s = custom.value.trim();
    const key = compactLoc(s);
    if (!key) return;
    if (key === compactLoc(getPlate())) { toast('Itu no. plat kenderaan ini: sudah dipadankan.', 'info'); return; }
    if (owner.has(key)) { toast(`Nama itu sudah dipadankan ke ${owner.get(key)}.`, 'warning'); return; }
    if (!picked.has(key) && picked.size >= 10) { toast('Maksimum 10 nama lokasi setiap kenderaan.', 'warning'); return; }
    picked.set(key, s);
    custom.value = '';
    draw();
  };
  add.addEventListener('click', addCustom);
  custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
  draw();
  return { node: el('div', { class: 'stack' }, info, q, list, el('div', { class: 'row am-alias-add' }, custom, add)), get: () => [...picked.values()], refresh: draw };
}

async function renderVehicleForm(v, no) {
  if (!isAdmin()) { append(clear(v), el('div', { class: 'alert alert-danger' }, 'Hanya admin aset boleh tambah atau ubah kenderaan.')); return; }
  const [k, d] = await Promise.all([no ? call('getAsset', { asset_no: no }) : null, loadAssets()]);
  if (!CIRI.kenderaan) { append(clear(v), el('h2', null, 'Kenderaan'), notActive()); return; }
  if (k && !isVeh(k)) { location.replace('#/ubah/' + encodeURIComponent(no)); return; }
  const kats = [...new Set([...KAT_KENDERAAN, ...d.kenderaan.map((x) => x.kategori).filter(Boolean)])];
  const pics = new Map();   // NAMA -> { nama, email } dari kenderaan lain (autolengkap)
  d.kenderaan.forEach((x) => {
    const key = String(x.pic_nama || '').trim().toUpperCase();
    if (key && (!pics.has(key) || (!pics.get(key).email && x.pic_email))) pics.set(key, { nama: x.pic_nama.trim(), email: x.pic_email || '' });
  });
  const lists = el('div', { hidden: true },
    el('datalist', { id: 'vkat-list' }, kats.map((x) => el('option', { value: x }))),
    el('datalist', { id: 'vlok-list' }, (d.lokasi_list || []).map((x) => el('option', { value: x }))),
    el('datalist', { id: 'vpic-list' }, [...pics.values()].map((p) => el('option', { value: p.nama }))),
    el('datalist', { id: 'vpicmail-list' }, [...new Set([...pics.values()].map((p) => p.email).filter(Boolean))].map((x) => el('option', { value: x }))));
  const f = {
    plat: inp({ value: k?.serial_no || '', maxlength: 15, autocapitalize: 'characters', placeholder: 'Contoh: VBA 1234', class: 'input am-upper' }),
    kategori: inp({ value: k?.kategori || '', maxlength: 100, list: 'vkat-list', placeholder: 'Kereta, Motosikal, Van, Pikap, Lori' }),
    make: inp({ value: k?.make || '', maxlength: 100, placeholder: 'Contoh: Toyota' }),
    model: inp({ value: k?.model || '', maxlength: 100, placeholder: 'Contoh: Hilux' }),
    lokasi: inp({ value: k?.lokasi_asal || 'HQ', maxlength: 100, list: 'vlok-list' }),
    pic_nama: inp({ value: k?.pic_nama || '', maxlength: 100, list: 'vpic-list', placeholder: 'Nama PIC' }),
    pic_email: inp({ type: 'email', value: k?.pic_email || '', maxlength: 100, list: 'vpicmail-list', inputmode: 'email', placeholder: 'emel PIC' }),
    roadtax: inp({ type: 'date' }),
    catatan: el('textarea', { class: 'input', rows: 2, maxlength: 500 }),
  };
  f.catatan.value = k?.catatan || '';
  f.pic_nama.addEventListener('change', () => {
    const p = pics.get(f.pic_nama.value.trim().toUpperCase());
    if (p?.email && !f.pic_email.value.trim()) f.pic_email.value = p.email;
  });
  const dok = k ? null : filePicker({ label: 'Dokumen roadtax', hint: 'Pilihan: PDF atau gambar roadtax.' });
  const gambar = filePicker({ label: 'Gambar kenderaan', accept: 'image/*', pdf: false, hint: k?.ada_gambar ? 'Gambar sedia ada disimpan. Pilih untuk ganti.' : 'Pilihan.' });
  const alias = aliasPicker(d, d.kenderaan.filter((x) => x.asset_no !== k?.asset_no), k?.nama_lokasi || [], () => f.plat.value);
  f.plat.addEventListener('input', () => alias.refresh());
  const err = errBox();
  const save = el('button', { class: 'btn', type: 'button' }, icon('check'), k ? 'Simpan perubahan' : 'Tambah kenderaan');
  save.addEventListener('click', () => busy(save, async () => {
    err.hidden = true;
    const miss = [['plat', 'No. plat'], ['kategori', 'Jenis kenderaan'], ['lokasi', 'Lokasi']].find(([x]) => !f[x].value.trim());
    if (miss) { showErr(err, new Error(`Isi ${miss[1]}.`)); return; }
    if (f.pic_email.value.trim() && !f.pic_nama.value.trim()) { showErr(err, new Error('Isi nama PIC bagi emel PIC itu.')); return; }
    try {
      const r = await call('saveAsset', {
        asset_no: k?.asset_no, jenis_aset: 'Kenderaan', serial_no: f.plat.value, kategori: f.kategori.value, make: f.make.value, model: f.model.value,
        lokasi_asal: f.lokasi.value, pic_nama: f.pic_nama.value, pic_email: f.pic_email.value, nama_lokasi: alias.get(), catatan: f.catatan.value,
        gambar: upload(gambar), roadtax_expiry: k ? undefined : f.roadtax.value, dokumen_roadtax: dok ? upload(dok) : undefined,
      });
      invalidate();
      toast(k ? `${r.serial_no} dikemas kini.` : `${r.serial_no} didaftar (No. ${r.asset_no}).`, 'success');
      location.hash = hrefV(r.asset_no);
    } catch (e) { showErr(err, e); }
  }));
  append(clear(v),
    el('h2', null, k ? `Ubah kenderaan ${k.serial_no}` : 'Tambah kenderaan'),
    el('form', { class: 'am-form', onsubmit: (e) => e.preventDefault(), novalidate: true }, err, lists,
      el('div', { class: 'am-grid' },
        field('No. plat', f.plat, { required: true }), field('Jenis kenderaan', f.kategori, { required: true }),
        field('Jenama', f.make), field('Model', f.model),
        field('Lokasi', f.lokasi, { required: true, cls: 'full', hint: 'Tempat kenderaan biasanya diletakkan, contoh HQ atau Plant Gemas.' }),
        field('Nama PIC', f.pic_nama, { hint: 'Pilih PIC sedia ada atau taip baharu.' }),
        field('Emel PIC', f.pic_email, { hint: 'PIC boleh audit kenderaan ini dan terima peringatan roadtax.' }),
        k ? null : field('Tarikh tamat roadtax', f.roadtax, { cls: 'full', hint: 'Pilihan. Selepas daftar, guna butang "Kemas kini roadtax" (sejarah disimpan).' })),
      k ? el('p', { class: 'caption', style: 'margin:0' }, 'Tarikh dan dokumen roadtax dikemas kini melalui butang "Kemas kini roadtax" di halaman kenderaan.')
        : el('div', { class: 'field' }, el('span', { class: 'label' }, 'Dokumen roadtax'), dok.node),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Nama lokasi peralatan untuk kenderaan ini'), alias.node),
      field('Catatan', f.catatan),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Gambar kenderaan'), gambar.node),
      el('div', { class: 'row' }, save, el('a', { class: 'btn btn-ghost', href: k ? hrefV(k.asset_no) : '#/kenderaan' }, 'Batal'))));
}

/** Audit tab Audit: kad kenderaan dengan butang audit. */
function vehicleAuditCard(k) {
  return el('article', { class: 'am-card' },
    el('div', { class: 'top' },
      el('div', { style: 'min-width:0' }, el('a', { class: 'am-link', href: hrefV(k.asset_no) }, el('strong', { class: 'am-plate' }, k.serial_no)),
        el('div', { class: 'sn' }, `No. ${k.asset_no} · ${[k.kategori, vName(k)].filter(Boolean).join(' · ')}`),
        el('div', { class: 'meta' }, icon('map-pin'), ' ', k.lokasi || '-', ` · PIC ${k.pic_nama || 'tiada'}`, typeof k.bil_kandungan === 'number' ? ` · ${k.bil_kandungan} barang` : '')),
      el('div', { class: 'chips' }, vAuditBadge(k))),
    k.last_audit_date ? el('div', { class: 'meta' }, `Audit terakhir ${formatDate(k.last_audit_date)} (${k.audit_status || '-'})`) : null,
    el('div', { class: 'row', style: 'margin-top:8px' },
      el('a', { class: 'btn btn-sm' + (k.diaudit_bulan_ini ? ' btn-secondary' : ''), href: hrefV(k.asset_no, 'audit') }, icon('clipboard-check'), k.diaudit_bulan_ini ? 'Audit semula' : 'Audit kenderaan')));
}

/**
 * Audit kenderaan (PIC / auditor / admin): keadaan Baik / Rosak, setiap barang Ada / Tiada / Rosak (tiada pilihan
 * lalai: mesti ditanda), satu gambar kenderaan (wajib). Status barang dalam sistem tidak diubah; admin dimaklumkan.
 */
async function renderVehicleAudit(v, no) {
  const c = await call('vehicleChecklist', { asset_no: no });
  const k = c.kenderaan;
  const state = new Map(c.dijangka.map((x) => [x.asset_no, { status: '', catatan: '' }]));
  const err = errBox();
  const prog = el('strong', { class: 'num' });
  const syncProg = () => {
    const done = [...state.values()].filter((s) => s.status).length;
    clear(prog).append(`${done} / ${state.size} barang ditanda`);
  };
  const vNote = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Contoh: tayar belakang botak, lampu brek kiri tak menyala' });
  const vHint = el('span', { class: 'hint' }, 'Pilihan bila Baik.');
  const keadaan = segmented([['Baik', 'Baik'], ['Rosak', 'Rosak']], '', (x) => { clear(vHint).append(x === 'Rosak' ? 'Wajib: nyatakan kerosakan.' : 'Pilihan bila Baik.'); });
  const pic = filePicker({ label: 'Gambar kenderaan', accept: 'image/*', pdf: false, camera: true, hint: 'Wajib: tangkap gambar kenderaan sekarang.' });
  const rows = c.dijangka.map((x) => {
    const s = state.get(x.asset_no);
    const note = el('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'Catatan, contoh: tak jumpa dalam kenderaan / kabel putus', hidden: true });
    note.addEventListener('input', () => { s.catatan = note.value; });
    const node = el('div', { class: 'am-item' });
    const seg = segmented([['Ada', 'Ada'], ['Tiada', 'Tiada'], ['Rosak', 'Rosak']], '', (st) => {
      s.status = st; note.hidden = st === 'Ada'; node.classList.toggle('bad', st !== 'Ada'); syncProg();
    });
    Object.assign(s, { seg, note, node });
    append(node,
      el('div', { class: 'am-item-h' },
        el('div', { class: 'grow' }, el('strong', null, [x.make, x.model].filter(Boolean).join(' ') || x.kategori || 'Aset ' + x.asset_no),
          el('div', { class: 'caption' }, `No. ${x.asset_no}${x.serial_no ? ' · SN ' + x.serial_no : ''}${x.kategori ? ' · ' + x.kategori : ''}`),
          x.status_lepas && x.status_lepas !== 'Ada' ? el('div', { class: 'caption am-warn' }, `Audit lepas: ${x.status_lepas}`) : null),
        seg.node),
      note);
    return node;
  });
  const allAda = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('circle-check'), 'Tanda semua Ada');
  allAda.addEventListener('click', () => { state.forEach((s) => { s.status = 'Ada'; s.seg.set('Ada'); s.note.hidden = true; s.node.classList.remove('bad'); }); syncProg(); });
  const submit = el('button', { class: 'btn', type: 'button' }, icon('check'), 'Simpan audit');
  submit.addEventListener('click', () => busy(submit, async () => {
    err.hidden = true;
    const kd = keadaan.get();
    if (!kd) { showErr(err, new Error('Pilih keadaan kenderaan: Baik atau Rosak.')); return; }
    if (kd === 'Rosak' && vNote.value.trim().length < 3) { showErr(err, new Error('Nyatakan kerosakan kenderaan.')); return; }
    const left = c.dijangka.filter((x) => !state.get(x.asset_no).status).length;
    if (left) { showErr(err, new Error(`${left} barang belum ditanda. Tandakan setiap barang Ada, Tiada atau Rosak.`)); return; }
    if (!pic.get()) { showErr(err, new Error('Tangkap gambar kenderaan (wajib).')); return; }
    try {
      const r = await call('recordVehicleAudit', {
        asset_no: no, keadaan: kd, catatan: vNote.value, gambar: upload(pic),
        items: c.dijangka.map((x) => { const s = state.get(x.asset_no); return { asset_no: x.asset_no, status: s.status, catatan: s.status === 'Ada' ? '' : s.catatan }; }),
      });
      invalidate();
      const b = r.ringkasan;
      toast(`Audit ${k.serial_no} disimpan: ${b.ada} Ada, ${b.tiada} Tiada, ${b.rosak} Rosak.${r.emel_admin ? ' Admin aset dimaklumkan melalui emel.' : ''}`, 'success', 6000);
      location.hash = hrefV(no);
    } catch (e) {
      showErr(err, e);
      if (e.status === 409) err.append(' ', el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => route() }, icon('refresh-cw'), 'Muat semula senarai'));
    }
  }));
  syncProg();
  append(clear(v),
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: hrefV(no) }, icon('arrow-left'), k.serial_no)),
    el('div', null, el('h2', { style: 'margin:0' }, 'Audit kenderaan ', el('span', { class: 'am-plate' }, k.serial_no)),
      el('p', { class: 'caption', style: 'margin:2px 0 0' }, [k.kategori, vName(k), k.lokasi].filter(Boolean).join(' · '), c.audit_lepas ? ` · audit lepas ${formatDate(c.audit_lepas)}` : ' · belum pernah diaudit dalam sistem')),
    err,
    el('section', { class: 'card stack' },
      el('h3', { style: 'margin:0' }, '1. Keadaan kenderaan'),
      keadaan.node,
      el('div', { class: 'field' }, el('label', null, 'Catatan kenderaan'), vNote, vHint)),
    el('section', { class: 'card stack' },
      el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, `2. Barang dalam kenderaan (${rows.length})`), rows.length ? allAda : null),
      rows.length ? el('div', { class: 'caption' }, prog, '. Tiada / Rosak: tambah catatan. Status barang dalam sistem tidak berubah; admin aset akan semak.') : null,
      rows.length ? el('div', { class: 'am-items' }, rows) : el('p', { class: 'muted', style: 'margin:0' }, 'Tiada peralatan direkod dalam kenderaan ini. Audit keadaan kenderaan sahaja.'),
      c.di_luar.length ? el('details', null, el('summary', { class: 'caption' }, `Tidak perlu disemak: ${c.di_luar.length} barang kenderaan ini sedang di luar / dipinjam`),
        el('ul', { class: 'am-plain', style: 'margin-top:8px' }, c.di_luar.map((x) => itemLine(x, true)))) : null),
    el('section', { class: 'card stack' },
      el('h3', { style: 'margin:0' }, '3. Gambar kenderaan', el('span', { class: 'req' }, ' *')),
      pic.node),
    el('div', { class: 'row' }, submit, el('a', { class: 'btn btn-ghost', href: hrefV(no) }, 'Batal')));
}

// ------------------------------------------------------------------ maintenance kenderaan (28/12/2026)
// Dilapor -> Di bengkel -> Siap (atau Dibatal). Peraturan & role di Apps Script (Maintenance.gs). Kos, invois dan quotation
// hanya dihantar kepada admin + auditor. Keadaan kenderaan dikira di server dari rekod terbuka (k.maint).
const MAINT_JENIS = ['Servis', 'Repair', 'Tayar', 'Kemalangan', 'Lain-lain'];
const MAINT_KOMPONEN = ['Brek', 'Bush', 'Tayar', 'Bateri', 'Enjin', 'Minyak hitam', 'Oil cooler', 'Gearbox', 'Clutch', 'Suspension', 'Aircond', 'Radiator', 'Elektrik', 'Lampu', 'Badan kenderaan'];
const KEADAAN_KIND = { Good: 'success', Satisfactory: 'info', 'Need to repair': 'danger', Repairing: 'warning' };
const MSTATUS_KIND = { Dilapor: 'danger', 'Di bengkel': 'warning', Siap: 'success', Dibatal: '' };
const TAHAP = [['Boleh guna', 'Masih boleh guna'], ['Perlu dibaiki', 'Perlu dibaiki']];
const terbuka = (m) => m.status === 'Dilapor' || m.status === 'Di bengkel';
const mTarikh = (m) => m.tarikh_siap || m.tarikh_hantar || m.tarikh_lapor;
const mTahun = (m) => mTarikh(m).slice(0, 4);
const jumlahKos = (rows) => Math.round(rows.reduce((n, m) => n + (m.status === 'Siap' ? Math.round((m.kos || 0) * 100) : 0), 0)) / 100;
const canLapor = (k) => CIRI.maintenance && (isAdmin() || k.pic_saya);
const km = (n) => (typeof n === 'number' ? `${n.toLocaleString('en-MY')} km` : '');
/** Badge keadaan. Good tidak dipapar dalam kad (kurangkan bising) melainkan all. */
function maintBadge(k, all = false) {
  if (!k.maint || (!all && k.maint.keadaan === 'Good')) return null;
  return badge(k.maint.keadaan, KEADAAN_KIND[k.maint.keadaan]);
}
const komponenList = () => el('datalist', { id: 'komp-list' }, MAINT_KOMPONEN.map((x) => el('option', { value: x })));

/** PIC / admin: lapor masalah kenderaan. Admin aset terima emel. */
function laporModal(k, done) {
  let tahap = '';
  const seg = segmented(TAHAP, '', (x) => { tahap = x; });
  const komponen = inp({ maxlength: 100, list: 'komp-list', placeholder: 'Contoh: Brek' });
  const masalah = el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Contoh: brek berbunyi dan kurang makan' });
  const odo = inp({ inputmode: 'numeric', maxlength: 9, placeholder: 'Contoh: 125000' });
  const gambar = filePicker({ label: 'Gambar masalah', accept: 'image/*', pdf: false, hint: 'Pilihan, tapi sangat membantu.' });
  const err = errBox();
  openModal({
    title: 'Lapor masalah ' + k.serial_no,
    body: el('div', { class: 'stack' }, komponenList(), err,
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Kenderaan masih boleh guna?', el('span', { class: 'req' }, ' *')), seg.node),
      field('Masalah', masalah, { required: true }), field('Komponen', komponen, { hint: 'Pilih atau taip sendiri.' }), field('Odometer (km)', odo),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Gambar masalah'), gambar.node)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Hantar laporan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!tahap) { showErr(err, new Error('Pilih sama ada kenderaan masih boleh guna.')); return; }
        if (masalah.value.trim().length < 3) { showErr(err, new Error('Nyatakan masalah kenderaan.')); return; }
        try {
          const r = await call('reportMaintenance', { kenderaan_no: k.asset_no, tahap, masalah: masalah.value, komponen: komponen.value, odometer: odo.value, gambar: upload(gambar) });
          close(); invalidate(); toast(`Masalah ${k.serial_no} direkod.${r.emel_admin ? ' Admin aset dimaklumkan melalui emel.' : ''}`, 'success', 5000); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/**
 * Admin: rekod repair baharu atau kemas kini. o: { k? kenderaan, list? pilihan kenderaan, m? rekod, status? status cadangan }.
 * Medan ikut status: Di bengkel tambah bengkel + tarikh hantar; Siap tambah kerja, kos dan invois.
 */
function maintModal({ k, list = [], m, status }, done) {
  const today = todayIso();
  const pilih = k || m ? null : sel([['', 'Pilih kenderaan...'], ...list.map((x) => [x.asset_no, [x.serial_no, vName(x)].filter(Boolean).join(' · ')])]);
  const f = {
    jenis: sel(MAINT_JENIS.map((x) => [x, x]), m?.jenis || 'Repair'),
    komponen: inp({ maxlength: 100, list: 'komp-list', value: m?.komponen || '', placeholder: 'Contoh: Brek' }),
    masalah: el('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'Contoh: brek berbunyi' }),
    odometer: inp({ inputmode: 'numeric', maxlength: 9, value: m?.odometer ?? '', placeholder: 'Contoh: 125000' }),
    tarikh_lapor: inp({ type: 'date', max: today, value: m?.tarikh_lapor || '' }),
    bengkel: inp({ maxlength: 100, value: m?.bengkel || '', placeholder: 'Nama bengkel' }),
    tarikh_hantar: inp({ type: 'date', max: today, value: m?.tarikh_hantar || (m && status === 'Di bengkel' ? today : '') }),
    tarikh_siap: inp({ type: 'date', max: today, value: m?.tarikh_siap || (m && status === 'Siap' ? today : '') }),
    kerja_dibuat: el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Contoh: tukar brake pad depan, bush lower arm' }),
    kos: inp({ inputmode: 'decimal', maxlength: 14, value: typeof m?.kos === 'number' ? m.kos.toFixed(2) : '', placeholder: 'Contoh: 1108.00' }),
    no_invois: inp({ maxlength: 100, value: m?.no_invois || '' }),
  };
  f.masalah.value = m?.masalah || '';
  f.kerja_dibuat.value = m?.kerja_dibuat || '';
  let tahap = m?.tahap || '';
  const tahapSeg = segmented(TAHAP, tahap, (x) => { tahap = x; });
  const ada = (x) => (x ? 'Fail sedia ada disimpan. Pilih untuk ganti.' : null);
  const gambar = filePicker({ label: 'Gambar', accept: 'image/*', pdf: false, hint: ada(m?.ada_gambar) || 'Pilihan.' });
  const quotation = filePicker({ label: 'Quotation', hint: ada(m?.ada_quotation) || 'Pilihan: PDF atau gambar.' });
  const invois = filePicker({ label: 'Invois', hint: ada(m?.ada_invois) || 'Digalakkan: PDF atau gambar. Rekod tanpa invois ditanda.' });
  const file = (label, p) => el('div', { class: 'field full' }, el('span', { class: 'label' }, label), p.node);
  const bengkelBox = el('div', { class: 'am-grid' });
  const siapBox = el('div', { class: 'am-grid' });
  const tahapBox = el('div', { class: 'field' }, el('span', { class: 'label' }, 'Kenderaan masih boleh guna?', el('span', { class: 'req' }, ' *')), tahapSeg.node);
  append(bengkelBox, field('Bengkel', f.bengkel), field('Tarikh hantar', f.tarikh_hantar), file('Quotation', quotation));
  append(siapBox, field('Tarikh siap', f.tarikh_siap, { required: true, hint: 'Kos dikira pada tarikh ini.' }), field('Kos (RM)', f.kos, { required: true, hint: 'Isi 0 jika percuma / warranty.' }),
    field('Kerja dibuat', f.kerja_dibuat, { required: true, cls: 'full' }), field('No. invois', f.no_invois, { cls: 'full' }), file('Invois', invois));
  const sync = (s) => { bengkelBox.hidden = s === 'Dilapor'; siapBox.hidden = s !== 'Siap'; tahapBox.hidden = s === 'Siap'; };
  const st = segmented([['Dilapor', 'Dilapor'], ['Di bengkel', 'Di bengkel'], ['Siap', 'Siap']], status || m?.status || 'Siap', sync);
  sync(st.get());
  const err = errBox();
  openModal({
    title: m ? `${m.maint_id}${k ? ' · ' + k.serial_no : ''}` : `Rekod repair${k ? ' ' + k.serial_no : ''}`, wide: true,
    body: el('div', { class: 'stack' }, komponenList(), err,
      pilih ? field('Kenderaan', pilih, { required: true }) : null,
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Status'), st.node),
      el('div', { class: 'am-grid' }, field('Jenis', f.jenis, { required: true }), field('Komponen', f.komponen, { hint: 'Pilih atau taip sendiri.' }),
        field('Masalah / sebab', f.masalah, { cls: 'full' }), field('Tarikh lapor', f.tarikh_lapor, { hint: 'Kosong = ikut tarikh hantar / siap.' }), field('Odometer (km)', f.odometer)),
      tahapBox, bengkelBox, siapBox,
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Gambar'), gambar.node)),
    actions: [
      { label: 'Tutup', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const s = st.get();
        const no = k?.asset_no || pilih?.value;
        const val = (x) => f[x].value.trim();
        const miss = !m && !no ? 'Pilih kenderaan.'
          : s !== 'Siap' && !tahap ? 'Pilih sama ada kenderaan masih boleh guna.'
            : s !== 'Siap' && val('masalah').length < 3 ? 'Nyatakan masalah kenderaan.'
              : s === 'Di bengkel' && !val('bengkel') ? 'Isi nama bengkel.'
                : s === 'Di bengkel' && !val('tarikh_hantar') ? 'Pilih tarikh hantar.'
                  : s === 'Siap' && !val('tarikh_siap') ? 'Pilih tarikh siap.'
                    : s === 'Siap' && !val('kos') ? 'Isi kos (0 jika percuma / warranty).'
                      : s === 'Siap' && val('kerja_dibuat').length < 3 ? 'Isi kerja yang dibuat.' : '';
        if (miss) { showErr(err, new Error(miss)); return; }
        const p = { maint_id: m?.maint_id, kenderaan_no: no, status: s, tahap, gambar: upload(gambar) };
        ['jenis', 'komponen', 'masalah', 'odometer', 'tarikh_lapor'].forEach((x) => { p[x] = f[x].value; });
        if (s !== 'Dilapor') { ['bengkel', 'tarikh_hantar'].forEach((x) => { p[x] = f[x].value; }); p.quotation = upload(quotation); }
        if (s === 'Siap') { ['tarikh_siap', 'kerja_dibuat', 'kos', 'no_invois'].forEach((x) => { p[x] = f[x].value; }); p.invois = upload(invois); }
        try {
          const r = await call('saveMaintenance', p);
          close(); invalidate(); toast(`${r.maint_id} disimpan (${r.status}).`, 'success'); done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

function batalMaintModal(m, done) {
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: 'Contoh: tersalah kenderaan / rekod berganda' });
  const err = errBox();
  openModal({
    title: 'Batalkan ' + m.maint_id,
    body: el('div', { class: 'stack' }, err, el('p', { style: 'margin:0' }, 'Rekod kekal dalam sejarah sebagai Dibatal, tapi tidak dikira dalam kos dan keadaan kenderaan. Tindakan ini tak boleh dibuat asal.'),
      field('Sebab', why, { required: true })),
    actions: [
      { label: 'Tutup', class: 'btn-secondary' },
      { label: 'Batalkan rekod', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        try { await call('cancelMaintenance', { maint_id: m.maint_id, sebab: why.value }); close(); invalidate(); toast(m.maint_id + ' dibatalkan.', 'success'); done && done(); } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/** Satu rekod maintenance. veh: papar no. plat + pautan (skrin Maintenance). */
function maintItem(m, k, reload, { veh = false } = {}) {
  const fail = (medan, label) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button',
    onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'maintenance', maint_id: m.maint_id, medan }, `${label} · ${m.maint_id}`)) }, icon(medan === 'gambar' ? 'image' : 'file-text'), label);
  const edit = (label, status, cls = 'btn-secondary') => el('button', { class: 'btn btn-sm ' + cls, type: 'button', onclick: () => maintModal({ k, m, status }, reload) }, label);
  const tajuk = [m.jenis, m.komponen].filter(Boolean).join(' · ');
  const tarikh = [m.status === 'Siap' ? 'Siap ' + dmy(m.tarikh_siap) : m.status === 'Di bengkel' ? 'Dihantar ' + dmy(m.tarikh_hantar) : 'Dilapor ' + dmy(m.tarikh_lapor), m.bengkel, km(m.odometer)];
  const acts = [m.ada_gambar ? fail('gambar', 'Gambar') : null, m.ada_quotation ? fail('quotation', 'Quotation') : null, m.ada_invois ? fail('invois', 'Invois') : null];
  if (isAdmin() && m.status !== 'Dibatal') {
    acts.push(m.status === 'Dilapor' ? edit('Hantar bengkel', 'Di bengkel', '') : null, m.status === 'Di bengkel' ? edit('Tanda siap', 'Siap', '') : null, edit('Kemaskini'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => batalMaintModal(m, reload) }, 'Batalkan'));
  }
  return el('li', { class: 'am-maint' + (m.status === 'Dibatal' ? ' off' : '') },
    el('div', { class: 'am-maint-h' },
      el('div', { class: 'grow' },
        veh ? el('a', { href: hrefV(m.kenderaan_no) }, el('strong', { class: 'am-plate' }, k?.serial_no || m.kenderaan_no)) : null, veh ? ' · ' : null, el('strong', null, tajuk || 'Repair'),
        el('div', { class: 'caption' }, tarikh.filter(Boolean).join(' · '))),
      el('div', { class: 'end' }, typeof m.kos === 'number' && m.status === 'Siap' ? el('strong', { class: 'num' }, formatRM(m.kos)) : null,
        el('div', { class: 'chips' }, badge(m.status, MSTATUS_KIND[m.status]),
          terbuka(m) && m.tahap === 'Boleh guna' ? badge('Masih boleh guna', 'info') : null,
          m.status === 'Siap' && m.ada_invois === false ? badge('Tiada invois', 'warning') : null))),
    m.masalah ? el('div', null, m.masalah) : null,
    m.kerja_dibuat ? el('div', null, el('span', { class: 'caption' }, 'Kerja: '), m.kerja_dibuat) : null,
    m.status === 'Siap' && !m.masalah && !m.kerja_dibuat ? el('div', { class: 'caption am-warn' }, 'Butiran belum diisi') : null,
    m.sebab_batal ? el('div', { class: 'am-warn' }, 'Dibatalkan: ' + m.sebab_batal) : null,
    el('div', { class: 'caption' }, [m.maint_id, m.dilapor_nama ? 'direkod oleh ' + m.dilapor_nama : '', m.pic_nama ? 'PIC ' + m.pic_nama : '', m.no_invois ? 'invois ' + m.no_invois : ''].filter(Boolean).join(' · ')),
    acts.some(Boolean) ? el('div', { class: 'row' }, acts) : null);
}

/** Audit terakhir Rosak tetapi tiada rekod maintenance terbuka / siap selepas audit itu. */
const auditTergantung = (k, rekod) => k.audit_status === 'Rosak' && !rekod.some((m) => terbuka(m) || (m.status === 'Siap' && m.tarikh_siap >= k.last_audit_date));

/** Halaman kenderaan: rekod maintenance + kos (admin / auditor) + butang lapor (PIC) / rekod (admin). */
function maintSection(k, reload) {
  const R = k.maintenance;
  if (!R) return null;
  const th = todayIso().slice(0, 4);
  const siap = R.filter((m) => m.status === 'Siap');
  const host = el('ul', { class: 'am-maint-list' });
  let all = false;
  const more = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'justify-self:start' });
  const draw = () => { clear(host).append(...(all ? R : R.slice(0, 5)).map((m) => maintItem(m, k, reload))); more.hidden = all || R.length <= 5; clear(more).append(`Lihat semua (${R.length})`); };
  more.addEventListener('click', () => { all = true; draw(); });
  draw();
  return el('section', { class: 'card stack' },
    el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Maintenance'),
      el('div', { class: 'row' },
        canLapor(k) ? el('button', { class: 'btn btn-sm' + (isAdmin() ? ' btn-secondary' : ''), type: 'button', onclick: () => laporModal(k, reload) }, icon('triangle-alert'), 'Lapor masalah') : null,
        isAdmin() ? el('button', { class: 'btn btn-sm', type: 'button', onclick: () => maintModal({ k }, reload) }, icon('plus'), 'Rekod repair') : null)),
    auditTergantung(k, R) ? el('div', { class: 'alert alert-warning' }, `Audit ${dmy(k.last_audit_date)} menanda kenderaan ini Rosak, tapi belum ada masalah atau repair direkod.`) : null,
    canAudit() && siap.length ? el('p', { style: 'margin:0' }, `Kos ${th}: `, el('strong', { class: 'num' }, formatRM(jumlahKos(siap.filter((m) => mTahun(m) === th)))),
      el('span', { class: 'caption' }, ` · keseluruhan ${formatRM(jumlahKos(siap))} (${siap.length} repair)`)) : null,
    R.length ? host : el('p', { class: 'muted', style: 'margin:0' }, 'Belum ada rekod maintenance.'), more);
}

/** Admin / auditor: semua repair, kos ikut tahun, report. */
async function renderMaintenance(v, params) {
  const back = el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: '#/kenderaan' }, icon('arrow-left'), 'Senarai kenderaan'));
  if (!canAudit()) { append(clear(v), back, el('div', { class: 'alert alert-danger' }, 'Halaman ini untuk admin aset dan auditor sahaja.')); return; }
  const d = await loadAssets();
  if (!CIRI.maintenance) { append(clear(v), back, el('h2', null, 'Maintenance'), notActive()); return; }
  const r = await call('listMaintenance');
  const reload = () => { invalidate(); route(); };
  const V = new Map(r.kenderaan.map((x) => [x.kenderaan_no, { ...x, asset_no: x.kenderaan_no, serial_no: x.no_plat, kategori: x.jenis }]));
  const R = r.rekod;
  const kini = r.hari_ini.slice(0, 4);
  const years = [...new Set([kini, ...R.map(mTahun)])].sort().reverse();
  const year = sel([...years.map((y) => [y, 'Tahun ' + y]), ['', 'Semua tahun']], params.has('tahun') ? params.get('tahun') : kini);
  const st = sel([['', 'Semua status'], ['terbuka', 'Belum siap'], ['Dilapor', 'Dilapor'], ['Di bengkel', 'Di bengkel'], ['Siap', 'Siap'], ['tiada_invois', 'Siap tanpa invois'], ['Dibatal', 'Dibatal']], params.get('f') || '');
  const kend = sel([['', 'Semua kenderaan'], ...[...V.values()].map((x) => [x.kenderaan_no, x.no_plat + (x.dilupus ? ' (dilupus)' : '')])], params.get('k') || '');
  const q = inp({ type: 'search', placeholder: 'Cari plat, bengkel, kerja, invois', 'aria-label': 'Cari maintenance' });
  year.setAttribute('aria-label', 'Tahun'); st.setAttribute('aria-label', 'Status'); kend.setAttribute('aria-label', 'Kenderaan');
  const kpis = el('div'), chart = el('div'), count = el('span', { class: 'caption' }), list = el('ul', { class: 'am-maint-list' }), pg = el('div');
  let page = 1, shown = [];
  const drawList = () => {
    clear(pg);
    clear(list).append(...(shown.length ? shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => maintItem(m, V.get(m.kenderaan_no), reload, { veh: true }))
      : [el('li', null, emptyState('wrench', R.length ? 'Tiada rekod sepadan.' : 'Belum ada rekod maintenance.'))]));
    const x = pager(shown.length, page, (p) => { page = p; drawList(); list.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    if (x) pg.append(x);
  };
  const draw = () => {
    const y = year.value;
    // rekod belum siap sentiasa dipapar, walaupun dilapor tahun lain
    const base = R.filter((m) => (!y || mTahun(m) === y || terbuka(m)) && (!kend.value || m.kenderaan_no === kend.value));
    const siap = base.filter((m) => m.status === 'Siap');
    const n = (s) => base.filter((m) => m.status === s).length;
    const kos = new Map();
    siap.forEach((m) => kos.set(m.kenderaan_no, [...(kos.get(m.kenderaan_no) || []), m]));
    const tanpa = siap.filter((m) => !m.ada_invois).length;
    clear(kpis).append(kpiRow(
      kpi('Kos ' + (y || 'semua tahun'), formatRM(jumlahKos(siap)), { sub: `${siap.length} repair siap` }), kpi('Dilapor', n('Dilapor'), { tone: 'bad', sub: 'belum dihantar' }),
      kpi('Di bengkel', n('Di bengkel'), { tone: 'warn' }), kpi('Tanpa invois', tanpa, { tone: tanpa ? 'warn' : '' })));
    clear(chart).append(rankBars({ title: 'Kos ikut kenderaan', fmt: formatRM, empty: 'Tiada kos dalam tempoh ini.',
      rows: [...kos].map(([no, rows]) => ({ label: V.get(no)?.no_plat || no, n: jumlahKos(rows), sub: `${rows.length} repair`, href: hrefV(no) })).sort((a, b) => b.n - a.n) }));
    const term = q.value.trim().toLowerCase(), f = st.value;
    shown = base.filter((m) => (f === 'terbuka' ? terbuka(m) : f === 'tiada_invois' ? m.status === 'Siap' && !m.ada_invois : f ? m.status === f : m.status !== 'Dibatal')
      && (!term || [V.get(m.kenderaan_no)?.no_plat, m.maint_id, m.jenis, m.komponen, m.masalah, m.kerja_dibuat, m.bengkel, m.no_invois, m.pic_nama].join(' ').toLowerCase().includes(term)));
    shown.sort((a, b) => terbuka(b) - terbuka(a));   // belum siap di atas; susunan tarikh server kekal
    clear(count).append(`${shown.length} rekod`);
    page = 1; drawList();
  };
  [year, st, kend].forEach((x) => x.addEventListener('change', draw));
  q.addEventListener('input', draw);
  append(clear(v), back,
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'Maintenance kenderaan'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, 'Servis, repair dan kos ikut tarikh siap')),
      el('div', { class: 'row' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => maintReportModal(r, d, year.value || kini, years) }, icon('file-text'), 'Report'),
        isAdmin() ? el('button', { class: 'btn', type: 'button', onclick: () => maintModal({ list: d.kenderaan }, reload) }, icon('plus'), 'Rekod repair') : null)),
    kpis, chart, el('div', { class: 'am-filters' }, q, year, st, kend), count, list, pg);
  draw();
}

/** Transport Condition Report (keadaan semasa) + Expenses (ikut tahun), PDF atau Excel. */
function maintReportModal(r, d, tahun, years) {
  const jenis = [...new Set(r.kenderaan.map((x) => x.jenis || 'Lain-lain'))].sort();
  const ticks = jenis.map((x) => [x, el('input', { type: 'checkbox', checked: true })]);
  const y = sel(years.map((x) => [x, x]), tahun);
  const err = errBox();
  const run = (fn) => ({ close, button }) => busy(button, async () => {
    err.hidden = true;
    const pilih = ticks.filter(([, t]) => t.checked).map(([x]) => x);
    if (!pilih.length) { showErr(err, new Error('Pilih sekurang-kurangnya satu jenis kenderaan.')); return; }
    try { await fn(maintReportData(r, d, y.value, pilih)); close(); } catch (e) { showErr(err, e); }
  });
  openModal({
    title: 'Report maintenance',
    body: el('div', { class: 'stack' }, err, field('Expenses tahun', y),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Jenis kenderaan'), el('div', { class: 'am-alias' }, ticks.map(([x, t]) => el('label', null, t, el('span', { class: 'grow' }, x))))),
      el('p', { class: 'caption', style: 'margin:0' }, 'Keadaan kenderaan ikut rekod hari ini. Expenses ikut tarikh siap dalam tahun dipilih.')),
    actions: [{ label: 'Tutup', class: 'btn-secondary' }, { label: 'Excel', class: 'btn-secondary', onClick: run(maintXlsx) }, { label: 'PDF', onClick: run(maintPdf) }],
  });
}

function maintReportData(r, d, tahun, jenis) {
  const K = r.kenderaan.filter((x) => jenis.includes(x.jenis || 'Lain-lain'));
  const model = (x) => (x.model || x.make || '-').toUpperCase();
  const pic = (x) => (x.pic_nama || '-').toUpperCase();
  const cond = K.filter((x) => !x.dilupus).map((x) => {
    const a = d.vByNo.get(x.kenderaan_no);
    const gap = a && auditTergantung(a, r.rekod.filter((m) => m.kenderaan_no === x.kenderaan_no)) ? `AUDIT ${dmy(a.last_audit_date)}: ROSAK` : '';
    const nota = [x.state.nota.toUpperCase(), gap].filter(Boolean).join('; ');
    return [x.no_plat, model(x), pic(x), x.state.keadaan.toUpperCase() + (nota ? ` (${nota})` : '')];
  });
  const exp = K.map((x) => {
    const rows = r.rekod.filter((m) => m.kenderaan_no === x.kenderaan_no && m.status === 'Siap' && mTahun(m) === tahun).sort((a, b) => a.tarikh_siap.localeCompare(b.tarikh_siap));
    return { plat: x.no_plat, model: model(x), pic: pic(x), rows, jumlah: jumlahKos(rows) };
  }).filter((x) => x.rows.length);
  const by = new Map(K.map((x) => [x.kenderaan_no, x]));
  const semua = r.rekod.filter((m) => by.has(m.kenderaan_no) && m.status !== 'Dibatal' && (mTahun(m) === tahun || terbuka(m)))
    .sort((a, b) => mTarikh(a).localeCompare(mTarikh(b))).map((m) => ({ ...m, no_plat: by.get(m.kenderaan_no).no_plat }));
  return { tahun, cond, exp, semua, jumlah: jumlahKos(exp.flatMap((x) => x.rows)) };
}

async function maintPdf(R) {
  const { doc, logo } = await newReport({ orientation: 'landscape' });
  const info = `Setakat ${formatDate(todayIso())} · dijana oleh ${myName() || '-'}`;
  const opt = { theme: 'grid', styles: { fontSize: 10, halign: 'center', valign: 'middle' }, margin: { left: 14, right: 14 }, rowPageBreak: 'avoid' };
  let y = brandHeader(doc, logo, { title: 'Transport Condition Report', lines: [info] });
  table(doc, { ...opt, startY: y, head: [['NO', 'VEHICLE PLATE NO', 'MODEL', 'PIC', 'STATUS CONDITION']], body: R.cond.map((x, i) => [i + 1, ...x]),
    columnStyles: { 0: { cellWidth: 14 }, 1: { cellWidth: 48 }, 2: { cellWidth: 45 }, 3: { cellWidth: 62 } } });
  doc.addPage();
  y = brandHeader(doc, logo, { title: 'Expenses ' + R.tahun, lines: [info] });
  table(doc, { ...opt, startY: y, head: [['NO', 'VEHICLE PLATE NO', 'MODEL', 'PIC', 'DATE', 'REPAIR COST']],
    body: R.exp.length ? R.exp.map((x, i) => [i + 1, x.plat, x.model, x.pic, x.rows.map((m) => `${formatDate(m.tarikh_siap)} - ${formatRM(m.kos)}`).join('\n'), formatRM(x.jumlah)])
      : [[{ content: `Tiada expenses pada ${R.tahun}.`, colSpan: 6 }]],
    foot: [[{ content: 'JUMLAH', colSpan: 5, styles: { halign: 'right' } }, formatRM(R.jumlah)]], showFoot: 'lastPage', footStyles: { fillColor: [232, 240, 254], textColor: [15, 27, 51], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 14 }, 1: { cellWidth: 42 }, 2: { cellWidth: 40 }, 3: { cellWidth: 52 }, 5: { cellWidth: 44, fontStyle: 'bold' } } });
  brandFooters(doc, 'Maintenance Kenderaan ' + R.tahun);
  doc.save(`Maintenance_Kenderaan_${R.tahun}_${stamp()}.pdf`);
  toast('Report PDF dimuat turun.', 'success');
}

function maintXlsx(R) {
  const col = (list) => list.map(([header, width]) => ({ header, width }));
  const t = (iso) => (iso ? formatDate(iso) : '-');
  const bytes = buildXlsx([
    { name: 'Condition', columns: col([['No', 6], ['No. Plat', 14], ['Model', 18], ['PIC', 24], ['Status Condition', 40]]), rows: R.cond.map((x, i) => [i + 1, ...x]) },
    { name: 'Expenses ' + R.tahun, columns: col([['No', 6], ['No. Plat', 14], ['Model', 18], ['PIC', 24], ['Bil. Repair', 11], ['Jumlah Kos (RM)', 16]]),
      rows: [...R.exp.map((x, i) => [i + 1, x.plat, x.model, x.pic, x.rows.length, x.jumlah]), ['', 'JUMLAH', '', '', R.exp.reduce((n, x) => n + x.rows.length, 0), R.jumlah]] },
    { name: 'Senarai repair', columns: col([['No. Rekod', 18], ['No. Plat', 14], ['PIC', 22], ['Status', 12], ['Jenis', 12], ['Komponen', 18], ['Masalah', 36], ['Kerja Dibuat', 40], ['Bengkel', 24], ['Odometer', 11],
      ['Tarikh Lapor', 13], ['Tarikh Hantar', 13], ['Tarikh Siap', 13], ['Kos (RM)', 12], ['No. Invois', 16], ['Fail Invois', 11]]),
    rows: R.semua.map((m) => [m.maint_id, m.no_plat, dash(m.pic_nama), m.status, dash(m.jenis), dash(m.komponen), dash(m.masalah), dash(m.kerja_dibuat), dash(m.bengkel), m.odometer ?? '-',
      t(m.tarikh_lapor), t(m.tarikh_hantar), t(m.tarikh_siap), typeof m.kos === 'number' && m.status === 'Siap' ? m.kos : '-', dash(m.no_invois), m.ada_invois ? 'Ada' : 'Tiada']) },
  ]);
  downloadBytes(bytes, XLSX_MIME, `Maintenance_Kenderaan_${R.tahun}_${stamp()}.xlsx`);
  toast('Report Excel dimuat turun.', 'success');
}

// ------------------------------------------------------------------ mula
async function start() {
  try {
    ctx = await bootModule(MODULE, 'AMS');
  } catch {
    return;
  }
  const main = document.getElementById('main');
  root = el('div', { id: 'view' }, el('div', { class: 'skeleton', style: 'height:120px' }));
  append(clear(main), root);
  main.removeAttribute('aria-busy');
  // Muat awal (tab pertama & seterusnya segera) dan tentukan menu ikut `ciri` Apps Script.
  // Apps Script lama (tiada `ciri`): menu lama. Sheet belum setupSystem: tab Kenderaan untuk admin sahaja (notis).
  const first = await loadAssets().catch(() => null);
  const vehTab = Boolean(first?.ciri) && (Boolean(first.ciri.kenderaan) || isAdmin());
  KALIB_DALAM_ASET = vehTab;
  if (!vehiclesOnly()) {   // role roadtax sahaja: satu skrin (kenderaan), tiada menu
    const items = [
      { href: '#/', label: 'Papan pemuka', ikon: 'house', match: (h) => h === '#/' || h === '' },
      { href: '#/aset', label: 'Aset', ikon: 'package', match: (h) => h.startsWith('#/aset') || h.startsWith('#/ubah') || (vehTab && h.startsWith('#/kalibrasi')) },
    ];
    if (vehTab) items.push({ href: '#/kenderaan', label: 'Kenderaan', ikon: 'car', match: (h) => h.startsWith('#/kenderaan') });
    items.push({ href: '#/mobiliti', label: 'Mobiliti', ikon: 'undo-2', match: (h) => h.startsWith('#/mobiliti') });
    if (canAudit()) items.push({ href: '#/audit', label: 'Audit', ikon: 'clipboard-check', match: (h) => h.startsWith('#/audit') });
    // Menu maksimum 5 item: bila tab Kenderaan ada, Kalibrasi dibuka dari butang dalam Aset & papan pemuka
    if (isAdmin() && !vehTab) items.push({ href: '#/kalibrasi', label: 'Kalibrasi', ikon: 'wrench', match: (h) => h.startsWith('#/kalibrasi') });
    renderModuleNav(main, items);
  }
  window.addEventListener('hashchange', route);
  await route();
}

start();
