// AMS (F-40 hingga F-43; AFD S-40 hingga S-43; IPD 2C). Klien untuk paparan sahaja: semua peraturan dan semakan role
// di Apps Script.
// Kemas kini 08/12/2026 (arahan pemilik, ikut rupa sistem AMS lama + tema portal):
//   - Papan pemuka: KPI berwarna, carta donut status kalibrasi & pinjaman, ringkasan audit, Tindakan segera (halaman)
//   - Aset: klik mana-mana bahagian kad -> popup bergambar; butiran aset ada gambar di kanan; eksport PDF & Excel
//   - Mobiliti: grid kad bertanda (tick) 20 sehalaman, tanda TIDAK lukis semula senarai (tiada lompat ke atas),
//     troli: tarikh pinjam & jangka pulang, "Semua baik" + kerosakan setiap aset; pulang pukal; lokasi pilih / tambah
//   - Audit: gambar wajib (Baik / Rosak) terus dari kamera; Hilang tanpa gambar
//   - Sijil PDF dipapar terus (pdf.js) dengan Muat turun; data disimpan sementara supaya tukar tab segera
import { bootModule } from '/shared/lib/page.js';
import { api } from '/shared/lib/api.js';
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState, renderModuleNav } from '/shared/ui/components.js';
import { prepareFile } from '/shared/lib/fileprep.js';
import { openFileViewer, b64ToBytes, downloadBytes } from '/shared/ui/fileviewer.js';
import { buildXlsx, XLSX_MIME } from '/shared/lib/xlsx.js';

const MODULE = 'ams';
const PAGE_SIZE = 20;
const TTL = 60000;
let ctx;
let root;
const cart = new Set();    // troli pinjaman (asset_no)

const has = (r) => ctx.roles.includes(r) || (r === 'admin' && ctx.superadmin);
const isAdmin = () => has('admin');
const canAudit = () => isAdmin() || has('auditor');
const myName = () => ctx.me?.staff?.nama || '';

// Palet status (rujukan carta, disahkan): baik / amaran / serius / kritikal + neutral. Warna tak pernah berdiri
// sendiri: setiap segmen ada label, bilangan dan peratus dalam legenda.
const C = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', neutral: '#94a3b8', blue: '#0B4FE6' };
const CAL_KIND = { 'Telah Luput': 'danger', 'Lagi Seminggu': 'warning', 'Lagi Sebulan': 'warning', 'Masih Aktif': 'success', 'Tiada Data': '' };
const PINJAM_KIND = { Tersedia: 'success', Dipinjam: 'info', 'Menunggu pengesahan': 'warning' };
const AUDIT_KIND = { Baik: 'success', Rosak: 'warning', Hilang: 'danger' };
const CAL_FILTERS = [['', 'Semua status kalibrasi'], ['Masih Aktif', 'Masih Aktif'], ['Hampir Luput', 'Semua hampir luput'], ['Lagi Sebulan', '  Lagi sebulan'], ['Lagi Seminggu', '  Lagi seminggu'], ['Telah Luput', 'Telah Luput'], ['Tiada Data', 'Tiada kalibrasi']];

const call = (action, payload) => api(MODULE, action, payload || {}, { onSlow: () => toast('Masih memproses...', 'info', 2500) });

// ------------------------------------------------------------------ data (disimpan sementara: tukar tab segera)
let assetCache = null;     // { at, data, p }
const movCache = new Map(); // skop -> { at, data }
const photos = new Map();   // asset_no|dikemas_kini -> Promise<url|null>

async function loadAssets(force = false) {
  if (!force && assetCache?.data && Date.now() - assetCache.at < TTL) return assetCache.data;
  if (!force && assetCache?.p) return assetCache.p;
  const p = call('listAssets');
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
const stamp = () => todayIso().replace(/-/g, '');

function calBadge(a) { return badge(a.calib_status === 'Tiada Data' ? 'Tiada kalibrasi' : a.calib_status, CAL_KIND[a.calib_status]); }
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
const FILE_TITLE = { sijil: 'Sijil kalibrasi', gambar: 'Gambar aset', audit: 'Gambar audit', pulang: 'Gambar semasa pulang', sijil_log: 'Sijil kalibrasi' };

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
      kv('Pemegang semasa', dash(a.pemegang_nama)), kv('Audit terakhir', a.last_audit_date ? formatDate(a.last_audit_date) : '-'),
      kv('Status audit', a.audit_status ? badge(a.audit_status, AUDIT_KIND[a.audit_status]) : '-'),
      kv('Catatan', dash(a.audit_remark || a.catatan), true)));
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
    if (h.startsWith('#/aset/baru')) await renderAssetForm(v, null);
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
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); kids.forEach((k) => n.append(k)); return n; };

/** Donut status: segmen dengan jarak 2px, jumlah di tengah, legenda (label + bilangan + %) boleh diklik. */
function donut({ title, segs, centre }) {
  const total = segs.reduce((n, s) => n + s.n, 0);
  const R = 74, W = 22, CIRC = 2 * Math.PI * R;
  const g = svg('g', { transform: 'rotate(-90 100 100)' });
  g.append(svg('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#E6EDF7', 'stroke-width': W }));
  const live = segs.filter((s) => s.n > 0);
  const gap = live.length > 1 ? 2 : 0;
  let off = 0;
  const arcs = new Map();
  for (const s of live) {
    const len = (s.n / total) * CIRC;
    const c = svg('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: s.color, 'stroke-width': W, 'stroke-dasharray': `${Math.max(len - gap, 0.5)} ${CIRC}`, 'stroke-dashoffset': String(-off), class: 'am-arc' });
    c.append(svg('title', {}, `${s.label}: ${s.n} (${Math.round((s.n / total) * 100)}%)`));
    g.append(c);
    arcs.set(s.label, c);
    off += len;
  }
  const chart = svg('svg', { viewBox: '0 0 200 200', class: 'am-donut', role: 'img', 'aria-label': `${title}: ` + segs.map((s) => `${s.label} ${s.n}`).join(', ') },
    g, svg('text', { x: 100, y: 98, 'text-anchor': 'middle', class: 'am-donut-v' }, String(total)), svg('text', { x: 100, y: 120, 'text-anchor': 'middle', class: 'am-donut-l' }, centre));
  const legend = el('ul', { class: 'am-legend' }, segs.map((s) => {
    const pct = total ? Math.round((s.n / total) * 100) : 0;
    const inner = [el('span', { class: 'sw', style: `background:${s.color}` }), el('span', { class: 'lbl' }, s.label), el('span', { class: 'n num' }, String(s.n)), el('span', { class: 'p num' }, pct + '%')];
    const item = s.href ? el('a', { href: s.href }, inner) : el('span', null, inner);
    const li = el('li', null, item);
    const arc = arcs.get(s.label);
    if (arc) {
      li.addEventListener('mouseenter', () => arc.classList.add('hl'));
      li.addEventListener('mouseleave', () => arc.classList.remove('hl'));
    }
    return li;
  }));
  return el('section', { class: 'card stack am-chart' }, el('h3', null, title), el('div', { class: 'am-donut-wrap' }, chart, legend));
}

function kpi(label, value, { tone = '', href, sub } = {}) {
  const inner = [el('div', { class: 'label' }, label), el('div', { class: 'v num' }, String(value)), sub ? el('div', { class: 'sub' }, sub) : null];
  return href ? el('a', { class: 'am-kpi ' + tone, href }, inner) : el('div', { class: 'am-kpi ' + tone }, inner);
}

async function renderDashboard(v, force = false) {
  const d = await loadAssets(force);
  const A = d.aset;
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
  const maxLoc = locRows.length ? locRows[0][1] : 1;

  append(clear(v),
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'Papan pemuka'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, 'Analisis kalibrasi, audit & pinjaman aset')),
      el('div', { class: 'row' }, refresh, isAdmin() ? el('a', { class: 'btn btn-sm', href: '#/aset/baru' }, icon('plus'), 'Tambah aset') : null)),
    el('div', { class: 'am-kpis' },
      kpi('Jumlah aset', A.length, { href: '#/aset' }),
      kpi('Aktif & sah', cal.aktif, { tone: 'good', href: '#/aset?cal=Masih%20Aktif' }),
      kpi('Hampir luput', cal.bulan + cal.minggu, { tone: 'warn', href: '#/aset?cal=Hampir%20Luput', sub: `${d.amaran_hari} hari` }),
      kpi('Telah luput', cal.luput, { tone: 'bad', href: '#/aset?cal=Telah%20Luput' })),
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
    el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Aset ikut lokasi'),
      locRows.length ? el('ul', { class: 'am-bars' }, locRows.slice(0, 12).map(([loc, c]) => el('li', null,
        el('a', { href: '#/aset?lokasi=' + encodeURIComponent(loc) },
          el('span', { class: 'lbl' }, icon('map-pin'), ' ', loc),
          el('span', { class: 'bar' }, el('span', { style: `width:${Math.max(3, Math.round((c / maxLoc) * 100))}%` })),
          el('span', { class: 'n num' }, String(c)))))) : el('p', { class: 'muted' }, 'Tiada aset.'),
      locRows.length > 12 ? el('a', { href: '#/aset' }, `Lihat semua lokasi (${locRows.length})`) : null));
}

// ------------------------------------------------------------------ S-40 senarai aset
function matchCal(a, f) {
  if (!f) return true;
  if (f === 'Hampir Luput') return a.calib_status === 'Lagi Sebulan' || a.calib_status === 'Lagi Seminggu';
  return a.calib_status === f;
}

const EXPORT_COLS = [
  ['No.', 6], ['Kategori', 22], ['Jenama (Make)', 16], ['Model', 18], ['Siri (S/N)', 18], ['Lokasi Asal', 16], ['Lokasi Semasa', 18], ['Pemegang Semasa', 20],
  ['Status Pinjaman', 16], ['Tarikh Luput Sijil', 14], ['Status Luput', 14], ['Dikalibrasi Oleh', 18], ['Audit Terakhir', 13], ['Status Audit', 12], ['Catatan (Remark)', 36],
];
function exportRow(a) {
  const no = /^\d+$/.test(a.asset_no) ? Number(a.asset_no) : a.asset_no;
  return [no, dash(a.kategori), dash(a.make), dash(a.model), dash(a.serial_no), dash(a.lokasi_asal), dash(a.lokasi_semasa || a.lokasi), dash(a.pemegang_nama),
    a.status_pinjaman || 'Tersedia', a.calib_expiry ? formatDate(a.calib_expiry) : '-', a.calib_status === 'Tiada Data' ? 'Tiada kalibrasi' : dash(a.calib_status), dash(a.calib_by),
    a.last_audit_date ? formatDate(a.last_audit_date) : '-', dash(a.audit_status), dash(a.audit_remark || a.catatan)];
}

function downloadXlsx(rows) {
  const bytes = buildXlsx([{ name: 'Senarai Aset', columns: EXPORT_COLS.map(([header, width]) => ({ header, width })), rows: rows.map(exportRow) }]);
  downloadBytes(bytes, XLSX_MIME, `Senarai_Aset_${stamp()}.xlsx`);
  toast(`${rows.length} aset dimuat turun sebagai Excel.`, 'success');
}

let jsPdfP = null;
function loadJsPdf() {
  const load = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Gagal memuat pustaka PDF. Semak sambungan dan cuba lagi.'));
    document.head.append(s);
  });
  if (!jsPdfP) {
    jsPdfP = (async () => {
      if (!(window.jspdf && window.jspdf.jsPDF)) { await load('/shared/vendor/jspdf.umd.min.js'); await load('/shared/vendor/jspdf.plugin.autotable.min.js'); }
      return window.jspdf.jsPDF;
    })().catch((e) => { jsPdfP = null; throw e; });
  }
  return jsPdfP;
}
async function logoDataUrl() {
  try {
    const r = await fetch('/shared/ui/report-logo.png');
    const b = await r.blob();
    return await new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => res(null); f.readAsDataURL(b); });
  } catch { return null; }
}
async function downloadPdf(rows, tapis) {
  const [J, logo] = await Promise.all([loadJsPdf(), logoDataUrl()]);
  const doc = new J({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  if (logo) doc.addImage(logo, 'PNG', 10, 8, 16, 15);
  doc.setFontSize(15); doc.setTextColor(11, 23, 52); doc.text('Senarai Aset', logo ? 30 : 10, 15);
  doc.setFontSize(9); doc.setTextColor(90, 105, 130);
  doc.text(`Voltake Energy Services · Dijana ${formatDate(todayIso())} oleh ${myName() || '-'} · ${rows.length} aset${tapis ? ' · Tapisan: ' + tapis : ''}`, logo ? 30 : 10, 21);
  doc.autoTable({
    startY: 27, head: [EXPORT_COLS.map(([h]) => h)], body: rows.map((a) => exportRow(a).map(String)), theme: 'striped',
    headStyles: { fillColor: [11, 79, 230], fontSize: 7, cellPadding: 1.6 }, styles: { fontSize: 6.8, cellPadding: 1.4, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 8 }, 14: { cellWidth: 36 } }, margin: { left: 8, right: 8 },
    didDrawPage: () => { doc.setFontSize(7); doc.setTextColor(140); doc.text(`© Copyright by Voltake Core · Halaman ${doc.internal.getNumberOfPages()}`, W - 8, doc.internal.pageSize.getHeight() - 5, { align: 'right' }); },
  });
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
    el('div', { class: 'am-acard-foot' }, calBadge(a),
      el('span', { class: 'caption num' }, a.calib_expiry ? formatDate(a.calib_expiry) : '', a.pemegang_nama ? ` · ${a.pemegang_nama}` : '')));
  const open = () => (onOpen ? onOpen(a) : openAssetModal(a));
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  return card;
}

async function renderAssets(v, params) {
  const d = await loadAssets();
  const locs = [...new Set(d.aset.map((a) => a.lokasi || 'TIDAK DINYATAKAN'))].sort();
  const q = inp({ type: 'search', placeholder: 'Cari jenama, model, siri, kategori, lokasi', 'aria-label': 'Cari aset' });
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
    shown = d.aset.filter((a) => matchCal(a, cal.value)
      && (!lok.value || (a.lokasi || 'TIDAK DINYATAKAN') === lok.value)
      && (!pin.value || a.status_pinjaman === pin.value)
      && (!term || `${a.asset_no} ${a.make} ${a.model} ${a.serial_no} ${a.kategori} ${a.lokasi} ${a.lokasi_asal}`.toLowerCase().includes(term)));
    clear(count).append(`${shown.length} daripada ${d.aset.length} aset`);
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
      el('div', { class: 'row' }, pdf, xls, isAdmin() ? el('a', { class: 'btn', href: '#/aset/baru' }, icon('plus'), 'Tambah aset') : null)),
    el('div', { class: 'am-filters' }, q, cal, lok, pin), count, host, pagerHost);
  filter();
}

// ------------------------------------------------------------------ S-41 butiran aset
async function renderAssetDetail(v, no) {
  const a = await call('getAsset', { asset_no: no });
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
          kv('Lokasi asal', a.lokasi_asal), kv('Lokasi semasa', a.lokasi_semasa), kv('Pemegang', a.pemegang_nama),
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
    m.status === 'Selesai' ? el('div', { class: 't' }, `Disahkan ${m.approved_by_name || '-'} · ${formatDateTime(m.approved_at)} · ${m.keadaan_akhir} · ${m.lokasi_akhir}`) : null,
    m.ada_gambar_pulang ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: m.movement_id })) }, 'Gambar semasa pulang') : null);
}

function disposeModal(a) {
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: 'Contoh: Rosak teruk, tidak ekonomik dibaiki' });
  const err = errBox();
  openModal({
    title: 'Lupus aset ' + a.asset_no,
    body: el('div', { class: 'stack' }, err, el('p', null, `${assetName(a)} · SN ${a.serial_no}`), field('Sebab (wajib)', why, { required: true, hint: 'Aset hilang dari senarai. Rekod dan fail disimpan dalam Sheet/Drive.' })),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Lupus aset', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        try { await call('disposeAsset', { asset_no: a.asset_no, sebab: why.value }); close(); invalidate(); toast(`Aset ${a.asset_no} dilupus.`, 'success'); location.hash = '#/aset'; } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

// ------------------------------------------------------------------ tambah / ubah aset (admin)
async function renderAssetForm(v, no) {
  if (!isAdmin()) { append(clear(v), el('div', { class: 'alert alert-danger' }, 'Hanya admin aset boleh tambah atau ubah aset.')); return; }
  const [a, d] = await Promise.all([no ? call('getAsset', { asset_no: no }) : null, loadAssets()]);
  const kategori = [...new Set(d.aset.map((x) => x.kategori).filter(Boolean))].sort();
  const dl = el('datalist', { id: 'kat-list' }, kategori.map((k) => el('option', { value: k })));
  const dlLoc = el('datalist', { id: 'lok-list' }, (d.lokasi_list || []).map((k) => el('option', { value: k })));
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
  };
  f.catatan.value = a?.catatan || '';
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
      });
      invalidate();
      toast(a ? `Aset ${r.asset_no} dikemas kini.` : `Aset ${r.asset_no} ditambah.`, 'success');
      location.hash = '#/aset/' + encodeURIComponent(r.asset_no);
    } catch (e) { showErr(err, e); }
  }));
  append(clear(v),
    el('h2', null, a ? `Ubah aset ${a.asset_no}` : 'Tambah aset'),
    el('form', { class: 'am-form', onsubmit: (e) => e.preventDefault(), novalidate: true }, err, dl, dlLoc,
      el('div', { class: 'am-grid' },
        field('Kategori', f.kategori, { required: true, cls: 'full' }),
        field('Make (jenama)', f.make, { required: true }), field('Model', f.model, { required: true }),
        field('No. siri', f.serial_no, { required: true }), field('Lokasi asal', f.lokasi_asal, { required: true }),
        a ? field('Lokasi semasa', f.lokasi_semasa, { cls: 'full', hint: a.status_pinjaman !== 'Tersedia' ? 'Aset sedang dipinjam: lokasi ditukar bila pemulangan disahkan.' : '' }) : null,
        field('Tarikh luput kalibrasi', f.calib_expiry, { hint: 'Kosongkan jika aset tak perlu kalibrasi.' }), field('Dikalibrasi oleh', f.calib_by)),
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
  const order = { 'Telah Luput': 1, 'Lagi Seminggu': 2, 'Lagi Sebulan': 3, 'Masih Aktif': 4, 'Tiada Data': 5 };
  const q = inp({ type: 'search', placeholder: 'Cari jenama, model, siri', 'aria-label': 'Cari aset' });
  const host = el('div', { class: 'am-list' });
  const pagerHost = el('div');
  let page = 1;
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const rows = d.aset.filter((a) => (term ? `${a.make} ${a.model} ${a.serial_no} ${a.kategori}`.toLowerCase().includes(term) : order[a.calib_status] <= 3))
      .sort((x, y) => order[x.calib_status] - order[y.calib_status] || (x.calib_hari ?? 9e9) - (y.calib_hari ?? 9e9));
    clear(host); clear(pagerHost);
    if (!rows.length) { host.append(emptyState('circle-check', term ? 'Tiada aset sepadan.' : 'Tiada aset luput atau hampir luput. Cari aset untuk kalibrasi awal.')); return; }
    host.append(...rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((a) => listCard(a, [el('button', { class: 'btn btn-sm', type: 'button', onclick: () => recalibModal(a, async () => { await renderRecalib(v); }) }, icon('wrench'), 'Kalibrasi semula')])));
    const pg = pager(rows.length, page, (p) => { page = p; draw(); });
    if (pg) pagerHost.append(pg);
  };
  q.addEventListener('input', () => { page = 1; draw(); });
  append(clear(v), el('h2', null, 'Kalibrasi semula'),
    el('p', { class: 'muted' }, 'Senarai aset yang luput atau hampir luput. Cari untuk aset lain. Setiap kalibrasi direkod dalam sejarah aset bersama sijil.'), q, host, pagerHost);
  draw();
}

/** Kad senarai dengan butang tindakan (kalibrasi, audit). Klik pada nama buka popup aset. */
function listCard(a, actions) {
  const name = el('button', { type: 'button', class: 'am-link' }, el('strong', null, assetName(a)));
  name.addEventListener('click', () => openAssetModal(a));
  return el('article', { class: 'am-card', dataset: { no: a.asset_no } },
    el('div', { class: 'top' },
      el('div', { style: 'min-width:0' }, name,
        el('div', { class: 'sn' }, `No. ${a.asset_no} · SN ${a.serial_no} · ${a.kategori}`),
        el('div', { class: 'meta' }, icon('map-pin'), ' ', a.lokasi || '-', a.pemegang_nama ? ` · ${a.pemegang_nama}` : '')),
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
  const A = d.aset;
  const q = inp({ type: 'search', placeholder: 'Cari jenama, model, siri, lokasi', 'aria-label': 'Cari aset' });
  const st = sel([['', 'Semua status'], ['Baik', 'Baik sahaja'], ['RosakHilang', 'Rosak / Hilang']]);
  st.setAttribute('aria-label', 'Status audit');
  const host = el('div', { class: 'am-list' });
  const pagerHost = el('div');
  const progLbl = el('span', { class: 'num' });
  const bar = el('span');
  const tabBelum = el('a', { href: '#/audit/belum', 'aria-selected': String(tab !== 'selesai') });
  const tabSelesai = el('a', { href: '#/audit/selesai', 'aria-selected': String(tab === 'selesai') });
  let page = 1;
  const counts = () => {
    const done = A.filter((a) => a.diaudit_bulan_ini).length;
    const pct = A.length ? Math.round((done / A.length) * 100) : 0;
    clear(progLbl).append(`${done} / ${A.length} (${pct}%)`);
    bar.style.width = pct + '%';
    clear(tabBelum).append(`Belum diaudit (${A.length - done})`);
    clear(tabSelesai).append(`Selesai (${done})`);
  };
  // Selepas audit: kemas kini data tempatan & buang kad sahaja (tiada lukis semula: kedudukan skrol kekal)
  const applied = (a, card) => (r) => {
    Object.assign(a, r || {}, { diaudit_bulan_ini: true });
    counts();
    if (tab !== 'selesai' && card) { card.remove(); if (!host.querySelector('.am-card')) draw(); } else draw();
  };
  const draw = () => {
    const term = q.value.trim().toLowerCase();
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
      el('p', { class: 'caption', style: 'margin:0' }, 'Baik: tekan dan tangkap gambar, terus disimpan. Rosak: catatan + gambar. Hilang: catatan sahaja. Gambar terbaru jadi gambar aset.')),
    el('nav', { class: 'tabs', 'aria-label': 'Bahagian audit' }, tabBelum, tabSelesai),
    el('div', { class: 'am-filters', style: 'margin-top:12px' }, q, tab === 'selesai' ? st : null), host, pagerHost);
  counts();
  draw();
}

// ------------------------------------------------------------------ S-43 mobiliti
async function renderMobiliti(v, tab) {
  const tabs = [['pinjam', 'Pinjam aset'], ['saya', 'Pinjaman saya']];
  if (isAdmin()) tabs.push(['sahkan', 'Sahkan pemulangan']);
  const host = el('div', { class: 'stack', style: 'margin-top:16px' });
  if (tab === 'saya') await renderMyLoans(host);
  else if (tab === 'sahkan' && isAdmin()) await renderApprovals(host);
  else await renderBorrow(host);
  append(clear(v), el('h2', null, 'Mobiliti aset'), el('p', { class: 'caption', style: 'margin:-8px 0 0' }, 'Pilih aset untuk pinjaman, atau semak status pemulangan.'),
    el('nav', { class: 'tabs', 'aria-label': 'Bahagian mobiliti' }, tabs.map(([id, t]) => el('a', { href: '#/mobiliti/' + id, 'aria-selected': String(id === tab) }, t))), host);
}

async function renderBorrow(host) {
  const d = await loadAssets();
  const byNo = new Map(d.aset.map((a) => [a.asset_no, a]));
  [...cart].forEach((no) => { if (!byNo.get(no)?.boleh_pinjam) cart.delete(no); });
  const q = inp({ type: 'search', placeholder: 'Cari aset, S/N, model, kategori', 'aria-label': 'Cari aset' });
  const which = sel([['boleh', 'Boleh dipinjam sahaja'], ['semua', 'Semua aset']], 'boleh');
  which.setAttribute('aria-label', 'Tapis aset');
  const grid = el('div', { class: 'am-pgrid' });
  const pagerHost = el('div');
  const cartBtn = el('button', { class: 'btn am-cart-btn', type: 'button' });
  const bar = el('div', { class: 'am-cartbar', hidden: true });
  const openCheckout = () => checkoutModal(() => [...cart].map((no) => byNo.get(no)).filter(Boolean), d.lokasi_list || [], () => { syncCart(); grid.querySelectorAll('.am-pcard').forEach(paint); }, async () => {
    cart.clear(); invalidate(); location.hash = '#/mobiliti/saya';
  });
  cartBtn.addEventListener('click', openCheckout);
  const syncCart = () => {
    clear(cartBtn).append(icon('package'), 'Troli pinjaman', el('span', { class: 'am-count num' }, String(cart.size)));
    cartBtn.disabled = !cart.size;
    bar.hidden = !cart.size;
    clear(bar).append(el('span', null, el('strong', { class: 'num' }, String(cart.size)), ' aset dipilih'),
      el('button', { class: 'btn btn-sm btn-secondary', type: 'button', onclick: () => { cart.clear(); syncCart(); grid.querySelectorAll('.am-pcard').forEach(paint); } }, 'Kosongkan'),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: openCheckout }, 'Teruskan', icon('chevron-right')));
  };
  const why = (a) => (a.status_pinjaman !== 'Tersedia' ? `${a.status_pinjaman}${a.pemegang_nama ? ' oleh ' + a.pemegang_nama : ''}` : !a.boleh_pinjam ? 'Kalibrasi luput: tak boleh dipinjam' : '');
  // Tanda (tick) mengubah kad itu SAHAJA: senarai tak dilukis semula, jadi skrin tak lompat ke atas.
  function paint(card) {
    const picked = cart.has(card.dataset.no);
    card.classList.toggle('pick', picked);
    card.setAttribute('aria-checked', String(picked));
    const t = card.querySelector('.am-tick');
    if (t) clear(t).append(icon(picked ? 'circle-check' : 'circle'));
  }
  const toggle = (a, card) => {
    if (why(a)) return;
    if (cart.has(a.asset_no)) cart.delete(a.asset_no);
    else if (cart.size >= 30) { toast('Maksimum 30 aset satu pinjaman.', 'warning'); return; }
    else cart.add(a.asset_no);
    paint(card); syncCart();
  };
  const pcard = (a) => {
    const reason = why(a);
    const info = el('button', { class: 'am-info', type: 'button', 'aria-label': `Info ${assetName(a)}` }, 'Info', icon('external-link'));
    info.addEventListener('click', (e) => {
      e.stopPropagation();
      openAssetModal(a, reason ? {} : { extra: { label: cart.has(a.asset_no) ? 'Keluarkan dari troli' : 'Tambah ke troli', class: '', onClick: ({ close }) => { toggle(a, card); close(); } } });
    });
    const card = el('article', { class: 'am-pcard' + (reason ? ' off' : ''), dataset: { no: a.asset_no }, role: 'checkbox', 'aria-checked': 'false', 'aria-disabled': reason ? 'true' : 'false', tabindex: reason ? '-1' : '0', 'aria-label': `${assetName(a)}, SN ${a.serial_no}` },
      el('div', { class: 'am-pcard-top' }, el('span', { class: 'am-cat' }, a.kategori || 'Aset'), pinjamBadge(a), el('span', { class: 'am-tick', 'aria-hidden': 'true' })),
      el('h4', null, assetName(a)),
      el('dl', { class: 'am-mini' },
        el('div', null, el('dt', null, 'Siri (S/N)'), el('dd', null, dash(a.serial_no))),
        el('div', null, el('dt', null, 'Lokasi semasa'), el('dd', null, dash(a.lokasi_semasa || a.lokasi)))),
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
    rows = d.aset.filter((a) => (which.value === 'semua' || !why(a)) && (!term || `${a.make} ${a.model} ${a.serial_no} ${a.kategori} ${a.lokasi}`.toLowerCase().includes(term)));
    page = 1;
    draw();
  };
  q.addEventListener('input', filter);
  which.addEventListener('change', filter);
  syncCart();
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
  const syncDates = () => {
    pulang.min = mula.value && mula.value > today ? mula.value : today;
    const n = mula.value && pulang.value ? daysBetween(mula.value, pulang.value) : null;
    clear(tempoh).append(n === null || n < 0 ? 'Pilih tarikh pulang selepas tarikh pinjam.' : n === 0 ? 'Pulang hari yang sama.' : `Tempoh: ${n} hari`);
  };
  mula.addEventListener('change', syncDates);
  pulang.addEventListener('change', syncDates);
  syncDates();
  const list = el('div', { class: 'am-items' });
  const title = el('strong');
  const drawItems = () => {
    const assets = getAssets();
    clear(title).append(`${assets.length} aset dalam troli`);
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
      rm.addEventListener('click', () => { cart.delete(a.asset_no); state.delete(a.asset_no); onCartChange(); if (!cart.size) m.close(); else drawItems(); });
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
      tempoh),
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
        try {
          await call('checkout', {
            items: assets.map((a) => ({ asset_no: a.asset_no, keadaan_pinjam: state.get(a.asset_no).keadaan, catatan: state.get(a.asset_no).catatan })),
            nama_projek: projek.value, lokasi: lokasi.get(), tarikh_mula: mula.value, tarikh_jangka_pulang: pulang.value,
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
    all.checked = returnable.length > 0 && picked.size === returnable.length;
  };
  bulkBtn.addEventListener('click', () => returnModal(returnable.filter((m) => picked.has(m.movement_id)), reload));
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
      m.boleh_pulang ? el('div', { class: 'row', style: 'margin-top:8px' }, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => returnModal([m], reload) }, icon('undo-2'), 'Pulangkan')) : null);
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
        returnable.length ? el('div', { class: 'row' }, el('label', { class: 'row am-checkall' }, all, 'Pilih semua'), bulkBtn) : null),
      active.length ? el('div', { class: 'am-list' }, active.map(card)) : emptyState('package', 'Tiada aset sedang dipinjam.', el('a', { class: 'btn', href: '#/mobiliti/pinjam' }, 'Pinjam aset'))),
    el('section', { class: 'am-section' }, el('h3', null, 'Sejarah'), pastHost, pastPager));
  drawPast();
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
  const err = errBox();
  openModal({
    title: 'Sahkan pemulangan',
    body: el('div', { class: 'stack' }, err,
      el('p', null, el('strong', null, asset.make ? `${asset.make} ${asset.model}` : 'Aset ' + (target.asset_no || '')), asset.serial_no ? ` · SN ${asset.serial_no}` : ''),
      target.peminjam_nama ? el('p', { class: 'caption' }, `Peminjam: ${target.peminjam_nama}${target.keadaan_pulang ? ' · dilapor ' + target.keadaan_pulang : ''}${target.catatan_pulang ? ' · ' + target.catatan_pulang : ''}`) : null,
      target.ada_gambar_pulang ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: target.movement_id })) }, 'Lihat gambar dari peminjam') : null,
      field('Keadaan akhir (semakan fizikal)', keadaan, { required: true }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Lokasi simpanan', el('span', { class: 'req' }, ' *')), lokasi.node),
      field('Catatan', note)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Sahkan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!lokasi.get()) { showErr(err, new Error('Pilih atau taip lokasi simpanan.')); return; }
        try {
          await call('approveReturn', { movement_id: target.movement_id, asset_no: target.movement_id ? undefined : target.asset_no, keadaan_akhir: keadaan.value, lokasi_akhir: lokasi.get(), catatan: note.value });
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
    m.catatan_pulang ? el('p', { class: 'desc' }, m.catatan_pulang) : null,
    el('div', { class: 'row', style: 'margin-top:8px' },
      m.ada_gambar_pulang ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => viewFile({ jenis: 'pulang', movement_id: m.movement_id })) }, icon('camera'), 'Gambar') : null,
      el('button', { class: 'btn btn-sm', type: 'button', onclick: () => approveModal(m, d.lokasi_list || [], reload) }, icon('check'), m.status === 'Dipinjam' ? 'Terima terus' : 'Sahkan')));
  append(host,
    el('section', { class: 'am-section' }, el('h3', null, `Menunggu pengesahan (${pending.length})`),
      pending.length ? el('div', { class: 'am-list' }, pending.map(card)) : emptyState('circle-check', 'Tiada pemulangan menunggu pengesahan.')),
    el('section', { class: 'am-section' }, el('h3', null, `Sedang dipinjam (${out.length})`),
      el('p', { class: 'caption', style: 'margin:0' }, 'Guna "Terima terus" bila staf pulangkan aset tangan ke tangan tanpa rekod di portal.'),
      out.length ? el('div', { class: 'am-list' }, out.map(card)) : el('p', { class: 'muted' }, 'Tiada aset sedang dipinjam.')));
}

// ------------------------------------------------------------------ mula
async function start() {
  try {
    ctx = await bootModule(MODULE, 'AMS');
  } catch {
    return;
  }
  const main = document.getElementById('main');
  root = el('div', { id: 'view' });
  const items = [
    { href: '#/', label: 'Papan pemuka', ikon: 'house', match: (h) => h === '#/' || h === '' },
    { href: '#/aset', label: 'Aset', ikon: 'package', match: (h) => h.startsWith('#/aset') || h.startsWith('#/ubah') },
    { href: '#/mobiliti', label: 'Mobiliti', ikon: 'undo-2', match: (h) => h.startsWith('#/mobiliti') },
  ];
  if (canAudit()) items.push({ href: '#/audit', label: 'Audit', ikon: 'clipboard-check', match: (h) => h.startsWith('#/audit') });
  if (isAdmin()) items.push({ href: '#/kalibrasi', label: 'Kalibrasi', ikon: 'wrench', match: (h) => h.startsWith('#/kalibrasi') });
  append(clear(main), root);
  renderModuleNav(main, items);
  main.removeAttribute('aria-busy');
  window.addEventListener('hashchange', route);
  loadAssets().catch(() => {});   // muat awal: tab pertama & seterusnya segera
  await route();
}

start();
