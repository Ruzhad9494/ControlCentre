// ClaimPro (F-50 hingga F-53; AFD S-50 hingga S-54; IPD 2B).
// Peraturan perniagaan ikut sistem lama voltake-energy/claimpro (had makan ikut sesi, had perubatan tahunan,
// pax wajib, sehingga 10 resit, rekod bayaran berkelompok dengan bukti). Klien papar had untuk kemudahan
// sahaja: semua peraturan dan asingan tugas disemak di Apps Script.
import '/shared/lib/host.js';   // alamat pages.dev -> portal.voltake.com (mesti pertama)
import { bootModule } from '/shared/lib/page.js';
import { api } from '/shared/lib/api.js';
import { el, clear, append } from '/shared/lib/escape.js';
import { formatRM, formatDate, formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, confirmDialog, busy, badge, emptyState, renderModuleNav } from '/shared/ui/components.js';
import { prepareFile, MAX_FILES } from '/claimpro/receipt.js';
import { exportReportPdf, exportStaffPdf, exportPayPdf, groupByStaff, oldFormatCsv, amounts, payStatus, reportXlsx, XLSX_MIME } from '/claimpro/pdf.js';
import { C, kpi, kpiRow, donut, rankBars, columns, timeline, rmShort } from '/shared/ui/charts.js';
import { viewRemoteFile, downloadBytes } from '/shared/ui/fileviewer.js';

const MODULE = 'claimpro';
const main = document.getElementById('main');
let ctx;
let view;

// superadmin = pelulus ganti Head of HR (08/12/2026); server tetap menyemak setiap tindakan
const isAdmin = () => ctx.superadmin || ['admin', 'ketua', 'superadmin'].some((r) => (ctx.roles || []).includes(r));
const STATUS_KIND = { Draf: '', Dihantar: 'info', Lulus: 'success', Ditolak: 'danger', Dibayar: 'success' };
// Label sesi dari server (tab MealSessions, 09/12/2026); jadual ini hanya untuk respons server versi lama
const SESI_LABEL = { siang: 'Siang', malam: 'Malam', 'siang+malam': 'Siang + Malam' };
const sesiName = (c) => (c.sesi_makan ? c.sesi_label || SESI_LABEL[c.sesi_makan] || c.sesi_makan : '');
const REMIND_DAYS = 14;
const MAX_AMOUNT = 50000;
const BATCH_B64 = 10 * 1024 * 1024; // saiz base64 maksimum satu permintaan (had gateway 15MB)

const call = (action, payload) => api(MODULE, action, payload || {}, { onSlow: () => toast('Masih memproses...', 'info', 2500) });

function field(label, input, { hint, required, cls } = {}) {
  const id = 'f' + Math.random().toString(36).slice(2);
  input.id = id;
  return el('div', { class: 'field' + (cls ? ' ' + cls : '') },
    el('label', { for: id }, label, required ? el('span', { class: 'req' }, ' *') : null), input,
    hint ? el('span', { class: 'hint' }, hint) : null);
}
const inp = (attrs) => el('input', { class: 'input', autocomplete: 'off', ...attrs });
const errBox = () => el('div', { class: 'alert alert-danger', role: 'alert', hidden: true });
const showErr = (box, e) => { clear(box).append(e.message || String(e)); box.hidden = false; box.scrollIntoView({ block: 'nearest' }); };
const loadTypes = (tahun) => call('listClaimTypes', tahun ? { tahun } : {});

// ------------------------------------------------------------------ fail
const FILE_TITLE = { resit: 'Resit', bukti: 'Bukti terima (staf)', bayaran: 'Bukti bayaran syarikat' };

/** Papar resit / bukti terus dalam popup (gambar & PDF dilukis), dengan Muat turun. */
function viewFile(claimId, jenis, index = 0) {
  return viewRemoteFile(call, { claim_id: claimId, jenis, index }, `${FILE_TITLE[jenis]}${jenis === 'resit' ? ' ' + (index + 1) : ''} · ${claimId}`);
}

/** Dua cara: pilih fail/gambar dari galeri, atau buka kamera terus (capture). */
function pickButtons(onFiles, { multiple = false, label = 'Resit' } = {}) {
  const gallery = el('input', { type: 'file', accept: 'image/*,application/pdf', class: 'sr-only', 'aria-label': label + ': pilih fail', ...(multiple ? { multiple: true } : {}) });
  const camera = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'sr-only', 'aria-label': label + ': kamera' });
  const pickBtn = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('image'), multiple ? 'Pilih fail(s) / gambar' : 'Pilih fail / gambar');
  const camBtn = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('camera'), 'Buka kamera');
  pickBtn.addEventListener('click', () => gallery.click());
  camBtn.addEventListener('click', () => camera.click());
  for (const input of [gallery, camera]) {
    input.addEventListener('change', () => { const files = [...(input.files || [])]; input.value = ''; if (files.length) onFiles(files); });
  }
  return { node: el('div', { class: 'cp-pick' }, pickBtn, camBtn, gallery, camera), set disabled(v) { pickBtn.disabled = v; camBtn.disabled = v; } };
}

/** Satu fail (bukti bayaran / bukti terima). Pulang { node, get() }. */
function filePicker({ label, hint }) {
  let prepared = null;
  const status = el('div', { class: 'caption' });
  const preview = el('div');
  const box = el('div', { class: 'file-pick' });
  const rm = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', hidden: true }, icon('x'), 'Buang');
  const pick = pickButtons(async ([f]) => {
    try { prepared = await prepareFile(f); } catch (e) { toast(e.message, 'danger'); }
    draw();
  }, { label });
  const draw = () => {
    clear(status);
    clear(preview);
    box.classList.toggle('has', Boolean(prepared));
    rm.hidden = !prepared;
    if (prepared) {
      status.append(`${prepared.nama} (${(prepared.size / 1024).toFixed(0)} KB)`);
      if (/^image\/(jpeg|png|webp)$/.test(prepared.mime)) preview.append(el('img', { src: URL.createObjectURL(prepared.blob), alt: 'Preview ' + label }));
    } else status.append(hint || 'Belum ada fail.');
  };
  rm.addEventListener('click', () => { prepared = null; draw(); });
  append(box, el('div', { class: 'stack' }, el('div', { class: 'row', style: 'justify-content:center' }, pick.node, rm), status, preview));
  draw();
  return { node: box, get: () => prepared };
}

/**
 * Sehingga 10 resit (sistem lama: MAX_FILES_PER_CLAIM). Resit sedia ada boleh dilihat/dibuang; fail baharu ditambah.
 * Pulang { node, files(), removedIdx(), count() }.
 */
function receiptPicker({ claimId, existing = 0, onChange }) {
  const added = [];
  const removed = new Set();
  const list = el('ul', { class: 'file-list' });
  const status = el('div', { class: 'caption' });
  const box = el('div', { class: 'file-pick' });
  const pick = pickButtons(async (files) => {
    for (const f of files) {
      if (count() >= MAX_FILES) { toast(`Maksimum ${MAX_FILES} fail satu tuntutan.`, 'warning'); break; }
      try { added.push(await prepareFile(f)); } catch (e) { toast(`${f.name}: ${e.message}`, 'danger'); }
    }
    draw();
  }, { multiple: true });
  const count = () => existing - removed.size + added.length;
  const draw = () => {
    clear(list);
    for (let i = 0; i < existing; i++) {
      if (removed.has(i)) continue;
      list.append(el('li', null, icon('receipt'), el('span', { class: 'grow' }, `Resit ${i + 1} (tersimpan)`),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => viewFile(claimId, 'resit', i) }, icon('external-link'), 'Lihat'),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Buang resit ${i + 1}`, onclick: () => { removed.add(i); draw(); } }, icon('x'))));
    }
    added.forEach((p, i) => {
      list.append(el('li', null, icon('receipt'), el('span', { class: 'grow' }, `${p.nama} (${(p.size / 1024).toFixed(0)} KB)`),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Buang ${p.nama}`, onclick: () => { added.splice(i, 1); draw(); } }, icon('x'))));
    });
    box.classList.toggle('has', count() > 0);
    pick.disabled = count() >= MAX_FILES;
    clear(status).append(count() ? `${count()} daripada maksimum ${MAX_FILES} fail. Resit yang sama tak boleh digunakan dalam dua tuntutan.`
      : 'Pilih fail/gambar dari galeri, atau buka kamera untuk tangkap resit (JPG, PNG, HEIC, WEBP, PDF; maksimum 10MB sefail, 10 fail).');
    onChange && onChange();
  };
  append(box, el('div', { class: 'stack' }, list, pick.node, status));
  draw();
  return { node: box, files: () => [...added], removedIdx: () => [...removed], count };
}

/** Label butang ubah ikut status (cara lama: staf betulkan sebelum lulus; HR ubah mana-mana). */
function editLabel(c) {
  if (c.ubah_sebagai_admin) return 'Ubah (HR)';
  if (c.status === 'Dihantar') return 'Betulkan';
  if (c.status === 'Ditolak') return 'Betulkan & hantar semula';
  return 'Ubah draf';
}
const editLink = (c, cls = 'btn btn-secondary btn-sm') => (c.boleh_ubah ? el('a', { class: cls, href: '#/e/' + encodeURIComponent(c.claim_id) }, icon('pencil'), editLabel(c)) : null);

// ------------------------------------------------------------------ router
async function route() {
  const h = location.hash || '#/';
  clear(view);
  window.scrollTo(0, 0);
  try {
    if (h.startsWith('#/baru')) await renderForm(null);
    else if (h.startsWith('#/e/')) await renderForm(decodeURIComponent(h.slice(4)));
    else if (h.startsWith('#/c/')) await renderDetail(decodeURIComponent(h.slice(4)));
    else if (h.startsWith('#/lulus')) await renderApprovals();
    else if (h.startsWith('#/laporan')) await renderReports(h.split('/')[2] || 'dashboard');
    else await renderMine();
  } catch (e) {
    if (e.status !== 401) append(clear(view), el('div', { class: 'alert alert-danger' }, e.message));
  }
}

// ------------------------------------------------------------------ S-50 Tuntutan saya
function paidBadge(c) {
  if (!c.ada_bukti_bayar) return null;
  return badge(c.separa ? `Separa dibayar ${formatRM(c.bayar_jumlah_rm)}` : 'Bayaran direkod', c.separa ? 'warning' : 'info');
}

/** Amaran untuk pelulus: tuntutan lain staf sama dengan tarikh, jenis dan amaun sama. */
function dupAlert(c) {
  return el('div', { class: 'alert alert-warning' }, icon('triangle-alert'), 'Kemungkinan pendua: ',
    c.pendua.map((id, i) => [i ? ', ' : '', el('a', { href: '#/c/' + encodeURIComponent(id) }, id)]),
    ' (staf, tarikh, jenis dan amaun sama). Semak resit sebelum lulus.');
}

function claimCard(c, { actions } = {}) {
  const overdue = c.status === 'Lulus' && c.hari_lulus !== null && c.hari_lulus >= REMIND_DAYS;
  return el('article', { class: 'cp-card' + (overdue ? ' warn' : '') },
    el('div', { class: 'top' },
      el('div', null,
        el('a', { href: '#/c/' + encodeURIComponent(c.claim_id) }, el('strong', null, c.claim_id)),
        el('div', { class: 'meta' }, `${c.jenis}${c.sesi_makan ? ' (' + sesiName(c) + ')' : ''} · ${formatDate(c.tarikh)} · ${c.pax} pax · ${c.bil_resit} resit`)),
      el('div', { style: 'text-align:right' }, el('div', { class: 'amt' }, formatRM(c.amaun_rm)),
        el('div', { class: 'chips', style: 'justify-content:flex-end' }, badge(c.status, STATUS_KIND[c.status]), paidBadge(c)))),
    el('p', { class: 'desc' }, c.keterangan),
    c.status === 'Ditolak' ? el('div', { class: 'alert alert-danger' }, 'Ditolak: ', c.sebab_tolak) : null,
    c.pendua?.length ? dupAlert(c) : null,
    c.boleh_sahkan ? el('div', { class: 'alert ' + (overdue ? 'alert-warning' : 'alert-info') },
      c.ada_bukti_bayar ? `Syarikat merekod bayaran ${formatRM(c.bayar_jumlah_rm)} pada ${formatDate(c.bayar_tarikh)}. Selepas semak akaun bank, sila sahkan.${c.auto_sah_pada ? ` Jika tiada pengesahan, sistem sahkan automatik pada ${formatDate(c.auto_sah_pada)}.` : ''}`
        : overdue ? `Diluluskan ${c.hari_lulus} hari lalu. Dah terima bayaran? Sila sahkan.` : 'Diluluskan. Selepas terima bayaran, sila sahkan.') : null,
    actions ? el('div', { class: 'row' }, actions) : null);
}

// ------------------------------------------------------------------ carta (staf & admin)
const BULAN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
const yearStart = () => todayIso().slice(0, 4) + '-01-01';
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const rmFmt = (n) => formatRM(n);
const APPROVED = ['Lulus', 'Dibayar'];

/** Senarai bulan YYYY-MM dari dari..hingga (maksimum 36). Tanpa dari: 12 bulan terakhir data. */
function monthKeys(dari, hingga, claims) {
  const end = (hingga || todayIso()).slice(0, 7);
  let start = (dari || '').slice(0, 7);
  if (!start) start = claims.reduce((m, c) => (c.tarikh && c.tarikh.slice(0, 7) < m ? c.tarikh.slice(0, 7) : m), end);
  const out = [];
  let [y, m] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  if ((ey - y) * 12 + (em - m) >= 36) { y = ey - 3; m = em + 1; if (m > 12) { m -= 12; y++; } }
  while (out.length < 36) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > end) break;
    out.push(k);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
const monthLabel = (k, multiYear) => BULAN[Number(k.slice(5)) - 1] + (multiYear ? ' ' + k.slice(2, 4) : '');

/** Ringkasan tuntutan untuk carta. Kasar/dibayar/baki hanya untuk tuntutan diluluskan (Lulus + Dibayar). */
function summarize(claims, dari, hingga) {
  const appr = claims.filter((c) => APPROVED.includes(c.status));
  const t = { kasar: 0, dibayar: 0, baki: 0, n: appr.length, tunggu: 0, nTunggu: 0, ditolak: 0 };
  const st = { selesai: 0, separa: 0, belum: 0 };
  const keys = monthKeys(dari, hingga, claims);
  const mk = new Map(keys.map((k) => [k, { kasar: 0, dibayar: 0 }]));
  const jenis = new Map();
  const staf = new Map();
  for (const c of claims) {
    if (c.status === 'Dihantar') { t.tunggu = r2(t.tunggu + c.amaun_rm); t.nTunggu++; }
    if (c.status === 'Ditolak') t.ditolak++;
  }
  for (const c of appr) {
    const a = amounts(c);
    t.kasar = r2(t.kasar + a.kasar); t.dibayar = r2(t.dibayar + a.dibayar); t.baki = r2(t.baki + a.baki);
    st[payStatus(a).key]++;
    const m = mk.get((c.tarikh || '').slice(0, 7));
    if (m) { m.kasar = r2(m.kasar + a.kasar); m.dibayar = r2(m.dibayar + a.dibayar); }
    jenis.set(c.jenis, r2((jenis.get(c.jenis) || 0) + a.kasar));
    const sk = `${c.staff_name}|${c.staff_id}`;
    const g = staf.get(sk) || { label: c.staff_name, sub: c.department, n: 0 };
    g.n = r2(g.n + a.kasar);
    staf.set(sk, g);
  }
  const multiYear = keys.length && keys[0].slice(0, 4) !== keys.at(-1).slice(0, 4);
  return {
    t, st,
    labels: keys.map((k) => monthLabel(k, multiYear)),
    kasarM: keys.map((k) => mk.get(k).kasar), dibayarM: keys.map((k) => mk.get(k).dibayar),
    jenis: [...jenis.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n),
    staf: [...staf.values()].sort((a, b) => b.n - a.n),
  };
}

/** Penapis Mula / Akhir + Tapis + Segar semula (ikut sistem lama). */
function rangeBar({ dari, hingga, onApply, onRefresh }) {
  const a = inp({ type: 'date', value: dari || '', max: todayIso() });
  const b = inp({ type: 'date', value: hingga || '', max: todayIso() });
  const go = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('search'), 'Tapis');
  const rf = el('button', { class: 'btn btn-ghost', type: 'button', 'aria-label': 'Segar semula' }, icon('refresh-cw'), 'Segar semula');
  const apply = () => {
    if (a.value && b.value && a.value > b.value) { toast('Tarikh Mula mesti sebelum Akhir.', 'warning'); return; }
    busy(go, () => onApply(a.value, b.value));
  };
  go.addEventListener('click', apply);
  rf.addEventListener('click', () => busy(rf, () => onRefresh(a.value, b.value)));
  return el('div', { class: 'vc-range' }, field('Mula', a), field('Akhir', b), go, rf);
}
const tempohText = (dari, hingga) => (dari || hingga ? `${dari ? formatDate(dari) : 'awal'} hingga ${hingga ? formatDate(hingga) : 'kini'}` : 'Semua tarikh');

/** Carta papan pemuka. who: 'staf' (tuntutan sendiri) | 'admin'. */
function dashCharts(S, who, dari) {
  const ytd = dari === yearStart() ? ' (YTD)' : '';
  const kpis = who === 'admin'
    ? kpiRow(
      kpi('Jumlah kasar', rmFmt(S.t.kasar), { sub: `${S.t.n} tuntutan diluluskan` }),
      kpi('Baki perlu dibayar', rmFmt(S.t.baki), { tone: S.t.baki > 0 ? 'bad' : 'good', href: '#/laporan/bayar', sub: `${S.st.belum + S.st.separa} tuntutan ada baki` }),
      kpi('Telah dibayar' + ytd, rmFmt(S.t.dibayar), { tone: 'good', sub: `${S.st.selesai} selesai dibayar` }),
      kpi('Menunggu kelulusan', rmFmt(S.t.tunggu), { tone: S.t.nTunggu ? 'warn' : '', href: '#/lulus', sub: `${S.t.nTunggu} tuntutan` }))
    : kpiRow(
      kpi('Jumlah diluluskan', rmFmt(S.t.kasar), { sub: `${S.t.n} tuntutan` }),
      kpi('Telah diterima' + ytd, rmFmt(S.t.dibayar), { tone: 'good', sub: `${S.st.selesai} selesai dibayar` }),
      kpi('Baki belum dibayar', rmFmt(S.t.baki), { tone: S.t.baki > 0 ? 'warn' : 'good', sub: `${S.st.belum + S.st.separa} tuntutan` }),
      kpi('Menunggu kelulusan', rmFmt(S.t.tunggu), { tone: S.t.nTunggu ? 'info' : '', sub: `${S.t.nTunggu} tuntutan` }));
  const statusDonut = donut({ title: 'Status pembayaran', centre: 'tuntutan', centreValue: S.t.n, segs: [
    { label: 'Selesai dibayar', n: S.st.selesai, color: C.good },
    { label: 'Separa dibayar', n: S.st.separa, color: C.warning },
    { label: 'Menunggu bayaran', n: S.st.belum, color: C.critical }] });
  const line = timeline({ title: 'Garis masa perbelanjaan', labels: S.labels, fmt: rmFmt, short: rmShort, series: [
    { name: 'Jumlah kasar', values: S.kasarM, color: C.blue, area: true },
    { name: 'Telah dibayar', values: S.dibayarM, color: C.good }] });
  const cat = columns({ title: 'Kategori perbelanjaan', rows: S.jenis, fmt: rmFmt, short: rmShort, empty: 'Tiada tuntutan diluluskan dalam julat ini.' });
  return el('div', { class: 'stack' }, kpis,
    el('div', { class: 'vc-dash' }, el('div', { class: 'span2' }, line), cat, statusDonut,
      who === 'admin' ? el('div', { class: 'span2' }, rankBars({ title: 'Perbelanjaan mengikut staf (10 teratas)', rows: S.staf, fmt: rmFmt, empty: 'Tiada tuntutan diluluskan dalam julat ini.',
        action: el('a', { class: 'btn btn-ghost btn-sm', href: '#/laporan/laporan' }, 'Laporan penuh', icon('chevron-right')) })) : null));
}

// ------------------------------------------------------------------ S-50 Tuntutan saya
async function renderMine() {
  let rows = [], types = [];
  let range = { dari: yearStart(), hingga: todayIso() };
  const filter = el('select', { class: 'input', 'aria-label': 'Tapis status' },
    [['', 'Semua status'], ['Draf', 'Draf'], ['Dihantar', 'Dihantar'], ['Lulus', 'Lulus (belum disahkan)'], ['Ditolak', 'Ditolak'], ['Dibayar', 'Dibayar']].map(([v, t]) => el('option', { value: v }, t)));
  const chartsHost = el('div', null, el('div', { class: 'skeleton', style: 'height:300px' }));
  const limits = el('div');
  const host = el('div', null, el('div', { class: 'skeleton', style: 'height:160px' }));
  const drawCharts = () => {
    const inR = rows.filter((c) => (!range.dari || c.tarikh >= range.dari) && (!range.hingga || c.tarikh <= range.hingga));
    clear(chartsHost).append(dashCharts(summarize(inR, range.dari, range.hingga), 'staf', range.dari));
  };
  const drawList = () => {
    const list = filter.value ? rows.filter((r) => r.status === filter.value) : rows;
    clear(host);
    if (!list.length) {
      host.append(emptyState('receipt', filter.value ? 'Tiada tuntutan berstatus ini.' : 'Belum ada tuntutan. Buat tuntutan pertama anda.',
        el('a', { class: 'btn', href: '#/baru' }, icon('plus'), 'Tuntutan baru')));
      return;
    }
    host.append(el('div', { class: 'cp-list' }, list.map((c) => claimCard(c, {
      actions: [
        c.boleh_sahkan ? el('a', { class: 'btn btn-sm', href: '#/c/' + encodeURIComponent(c.claim_id) }, icon('circle-check'), 'Sahkan terima bayaran') : null,
        editLink(c),
      ],
    }))));
  };
  const load = async () => {
    [rows, types] = await Promise.all([call('listMyClaims', {}), loadTypes()]);
    const had = types.filter((t) => t.had_tahunan_rm);
    clear(limits);
    if (had.length) limits.append(el('div', { class: 'vc-kpis' }, had.map((t) => kpi(`Baki ${t.jenis} ${t.tahun}`, formatRM(t.baki_rm), { tone: t.baki_rm > 0 ? '' : 'bad', sub: `daripada ${formatRM(t.had_tahunan_rm)} setahun` }))));
    drawCharts();
    drawList();
  };
  filter.addEventListener('change', drawList);
  append(view,
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'Tuntutan saya'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, 'Ringkasan perbelanjaan dan status bayaran tuntutan anda')),
      el('a', { class: 'btn btn-brand', href: '#/baru' }, icon('plus'), 'Tuntutan baru')),
    el('section', { class: 'card' }, rangeBar({ ...range,
      onApply: async (d, h) => { range = { dari: d, hingga: h }; drawCharts(); },
      onRefresh: async (d, h) => { range = { dari: d, hingga: h }; await load(); toast('Data dikemas kini.', 'success', 1800); } })),
    chartsHost, limits,
    el('div', { class: 'row-between', style: 'margin-top:8px' }, el('h3', { style: 'margin:0' }, 'Senarai tuntutan'), el('div', { style: 'min-width:220px' }, filter)),
    host);
  await load();
}

// ------------------------------------------------------------------ S-51 Borang tuntutan
/** Sesi makan jenis ini [{kod, label, kadar_rm, aktif}]. Server lama (sebelum MealSessions) hantar kadar_makan. */
function mealSessions(t) {
  if (Array.isArray(t?.sesi_makan)) return t.sesi_makan;
  const k = t?.kadar_makan;
  if (!k) return [];
  return [['siang', 'Siang', k.siang], ['malam', 'Malam', k.malam], ['siang+malam', 'Siang + Malam', k.kedua]].map(([kod, label, kadar_rm]) => ({ kod, label, kadar_rm, aktif: true }));
}

function mealCap(t, sesi, pax) {
  const m = mealSessions(t).find((x) => x.kod === sesi);
  return m ? Math.round(m.kadar_rm * pax * 100) / 100 : null;
}

/** Bahagikan fail kepada kelompok supaya setiap permintaan bawah had gateway. */
function batches(files) {
  const out = [[]];
  let size = 0;
  for (const f of files) {
    if (size + f.data.length > BATCH_B64 && out[out.length - 1].length) { out.push([]); size = 0; }
    out[out.length - 1].push(f);
    size += f.data.length;
  }
  return out;
}

async function renderForm(claimId) {
  const existing = claimId ? await call('getClaim', { claim_id: claimId }) : null;
  if (existing && !existing.boleh_ubah) { location.replace('#/c/' + encodeURIComponent(claimId)); return; }
  // mode: 'baru' | 'Draf' | 'Dihantar' | 'Ditolak' (pemilik) | 'admin' (HR ubah tuntutan staf, status kekal)
  const mode = !existing ? 'baru' : existing.ubah_sebagai_admin ? 'admin' : existing.status;
  const startDate = existing ? existing.tarikh : todayIso();
  let tp = await loadTypes(startDate.slice(0, 4));
  const f = {
    jenis: el('select', { class: 'input' }),
    tarikh: inp({ type: 'date', max: todayIso(), value: startDate }),
    pax: inp({ type: 'number', inputmode: 'numeric', min: '1', max: '100', step: '1', value: existing?.pax ?? 1 }),
    amaun: inp({ type: 'number', inputmode: 'decimal', min: '0', max: String(MAX_AMOUNT), step: '0.01', value: existing?.amaun_rm ?? '', placeholder: '0.00' }),
    keterangan: el('textarea', { class: 'input', rows: 3, maxlength: 500, placeholder: 'Contoh: Tol dan minyak ke site Tanjung Malim' }),
  };
  const fillTypes = () => {
    const cur = f.jenis.value || existing?.jenis || '';
    const names = tp.map((t) => t.jenis);
    if (existing && !names.includes(existing.jenis)) names.push(existing.jenis); // jenis lama yang dah tak aktif
    append(clear(f.jenis), el('option', { value: '' }, 'Pilih jenis'), names.map((n) => el('option', { value: n }, n)));
    f.jenis.value = cur;
  };
  fillTypes();
  f.keterangan.value = existing?.keterangan || '';
  // Sesi makan: pilihan dari Admin HR (sesi aktif + sesi tuntutan ini jika dah tak aktif). Satu pilihan = dipilih automatik.
  let chosenSesi = existing?.sesi_makan || '';
  const sesiRow = el('div', { class: 'row', role: 'radiogroup' });
  const sesiBox = el('fieldset', { class: 'field', style: 'border:0;padding:0;margin:0' },
    el('legend', { class: 'label' }, 'Sesi makan', el('span', { class: 'req' }, ' *')), sesiRow);
  const sesiOptions = (t) => mealSessions(t).filter((m) => m.aktif || m.kod === existing?.sesi_makan);
  const fillSesi = (t) => {
    const opts = sesiOptions(t);
    if (!opts.some((m) => m.kod === chosenSesi)) chosenSesi = opts.length === 1 ? opts[0].kod : '';
    append(clear(sesiRow), opts.length ? opts.map((m) => el('label', { class: 'check' },
      el('input', { type: 'radio', name: 'cp-sesi', value: m.kod, checked: m.kod === chosenSesi, onchange: () => { chosenSesi = m.kod; updateHint(); } }),
      `${m.label} (${formatRM(m.kadar_rm)}/pax)`)) : el('span', { class: 'muted' }, 'Tiada sesi makan aktif. Hubungi Admin HR.'));
  };
  const typeHint = el('div', { class: 'alert alert-info', hidden: true });
  const picker = receiptPicker({ claimId, existing: existing?.bil_resit || 0 });
  const err = errBox();
  const type = () => tp.find((x) => x.jenis === f.jenis.value) || (existing && f.jenis.value === existing.jenis ? { jenis: existing.jenis, perlu_resit: true } : undefined);
  // Baki tahunan: amaun tuntutan ini sendiri (jika dah dikira) dikembalikan. HR: baki ialah milik staf, disemak di server.
  const counted = existing && ['Dihantar', 'Lulus', 'Dibayar'].includes(existing.status);
  const baki = (t) => {
    if (mode === 'admin' || !t?.had_tahunan_rm) return null;
    const back = counted && existing.jenis === t.jenis && existing.tarikh.slice(0, 4) === t.tahun ? existing.amaun_rm : 0;
    return Math.round((t.baki_rm + back) * 100) / 100;
  };
  const sebabUbah = el('textarea', { class: 'input', rows: 2, maxlength: 300, placeholder: 'Contoh: Staf tersilap taip amaun, disahkan dengan resit' });
  const sesi = () => (type()?.guna_sesi_makan ? chosenSesi : '');

  const updateHint = () => {
    const t = type();
    sesiBox.hidden = !t?.guna_sesi_makan;
    const parts = [];
    if (t?.guna_sesi_makan) {
      if (sesiRow.dataset.jenis !== t.jenis) { fillSesi(t); sesiRow.dataset.jenis = t.jenis; }
      const rates = sesiOptions(t).map((m) => `${m.label} ${formatRM(m.kadar_rm)}`);
      if (rates.length) parts.push(`Had makan setiap pax: ${rates.join(', ')}.`);
      const cap = mealCap(t, sesi(), Number(f.pax.value) || 0);
      if (cap !== null) parts.push(`Had tuntutan ini: ${formatRM(cap)}.`);
    }
    if (baki(t) !== null) parts.push(`Baki ${t.jenis} ${t.tahun}: ${formatRM(baki(t))} daripada ${formatRM(t.had_tahunan_rm)}.`);
    if (t?.had_rm) parts.push(`Had setiap tuntutan: ${formatRM(t.had_rm)}.`);
    if (t && !t.perlu_resit) parts.push('Resit tak wajib untuk jenis ini.');
    clear(typeHint).append(parts.join(' '));
    typeHint.hidden = !parts.length;
  };
  f.jenis.addEventListener('change', updateHint);
  f.pax.addEventListener('input', updateHint);
  f.tarikh.addEventListener('change', async () => {
    const y = (f.tarikh.value || '').slice(0, 4);
    if (/^\d{4}$/.test(y) && y !== (tp.find((t) => t.tahun)?.tahun || y)) { tp = await loadTypes(y); fillTypes(); }
    updateHint();
  });
  updateHint();

  const clientCheck = (hantar) => {
    const t = type();
    const pax = Number(f.pax.value);
    const amt = Number(f.amaun.value);
    if (!t) return 'Pilih jenis tuntutan';
    if (!f.tarikh.value) return 'Isi tarikh perbelanjaan';
    if (!Number.isInteger(pax) || pax < 1 || pax > 100) return 'Pax mesti nombor bulat 1 hingga 100';
    if (!amt || amt <= 0) return 'Isi amaun lebih daripada 0';
    if (amt > MAX_AMOUNT) return `Amaun maksimum ${formatRM(MAX_AMOUNT)}`;
    if (t.guna_sesi_makan && !sesi()) return 'Pilih sesi makan';
    const cap = mealCap(t, sesi(), pax);
    if (cap !== null && amt > cap + 0.001) return `Melebihi had makan ${formatRM(cap)}`;
    if (baki(t) !== null && amt > baki(t) + 0.001) return `Melebihi baki ${t.jenis} ${t.tahun} (${formatRM(baki(t))})`;
    if (!f.keterangan.value.trim()) return 'Isi keterangan';
    if (mode === 'admin' && sebabUbah.value.trim().length < 3) return 'Isi sebab perubahan (staf akan dimaklumkan)';
    if (hantar && t.perlu_resit && picker.count() === 0) return 'Sekurang-kurangnya satu resit diperlukan';
    return '';
  };

  async function save(hantar, btn) {
    err.hidden = true;
    // Dihantar & admin: resit wajib kekal (status bukan Draf)
    const bad = clientCheck(hantar || mode === 'Dihantar' || (mode === 'admin' && existing.status !== 'Draf'));
    if (bad) { showErr(err, new Error(bad)); return; }
    if (hantar && !(await confirmDialog(mode === 'Ditolak' ? 'Hantar semula?' : 'Hantar tuntutan?',
      `RM ${Number(f.amaun.value).toFixed(2)} (${f.jenis.value}). Anda masih boleh betulkan selagi belum diluluskan.`, { okLabel: 'Hantar' }))) return;
    await busy(btn, async () => {
      try {
        const base = { jenis: f.jenis.value, tarikh: f.tarikh.value, pax: Number(f.pax.value), sesi_makan: sesi(), keterangan: f.keterangan.value, amaun_rm: f.amaun.value };
        const groups = batches(picker.files());
        let id = claimId || undefined;
        let c;
        for (let i = 0; i < groups.length; i++) {
          const last = i === groups.length - 1;
          c = await call('saveClaim', {
            ...base, claim_id: id, resit: groups[i].map((x) => ({ data: x.data })),
            buang_resit: i === 0 && picker.removedIdx().length ? picker.removedIdx() : undefined, hantar: last && hantar,
            sebab_ubah: mode === 'admin' ? sebabUbah.value : undefined,
          });
          id = c.claim_id;
          if (groups.length > 1 && !last) toast(`Muat naik fail ${i + 1}/${groups.length}...`, 'info', 2000);
        }
        const msg = mode === 'admin' ? `${c.claim_id} dikemas kini. Staf dimaklumkan.`
          : hantar ? `${c.claim_id} dihantar untuk kelulusan.` : mode === 'Dihantar' ? `${c.claim_id} dibetulkan. Masih menunggu kelulusan.` : `Draf ${c.claim_id} disimpan.`;
        toast(msg, 'success');
        location.hash = hantar || mode === 'admin' || mode === 'Dihantar' ? '#/c/' + encodeURIComponent(c.claim_id) : '#/';
      } catch (e) { showErr(err, e); }
    });
  }
  const simpanSahaja = mode === 'Dihantar' || mode === 'admin';
  const draf = el('button', { class: 'btn btn-secondary', type: 'button', hidden: simpanSahaja }, icon('save'), 'Simpan draf');
  const hantar = el('button', { class: 'btn', type: 'button' }, icon('check'), simpanSahaja ? 'Simpan perubahan' : mode === 'Ditolak' ? 'Hantar semula' : 'Hantar');
  draf.addEventListener('click', () => save(false, draf));
  hantar.addEventListener('click', () => save(!simpanSahaja, hantar));
  const del = existing ? el('button', { class: 'btn btn-ghost', type: 'button' }, icon('x'), mode === 'Draf' ? 'Padam draf' : 'Padam tuntutan') : null;
  del?.addEventListener('click', () => (mode === 'admin' ? adminDelete(existing) : ownerDelete(existing, err)));

  const notes = {
    Dihantar: el('div', { class: 'alert alert-info' }, 'Tuntutan ini sedang menunggu kelulusan. Perubahan disimpan terus dan status kekal Dihantar.'),
    Ditolak: el('div', { class: 'alert alert-danger' }, 'Ditolak: ', existing?.sebab_tolak || '-', '. Betulkan dan hantar semula, atau simpan sebagai draf.'),
    admin: el('div', { class: 'alert alert-warning' }, `Anda mengubah tuntutan ${existing?.staff_name} (${existing?.staff_id}) sebagai HR. Status kekal ${existing?.status}. Sebab dan perubahan direkod dalam sejarah, dan staf akan diemel.`),
  };
  const title = { baru: 'Tuntutan baru', Draf: 'Ubah draf ', Dihantar: 'Betulkan ', Ditolak: 'Betulkan ', admin: 'Ubah tuntutan ' }[mode] + (existing ? existing.claim_id : '');

  append(view,
    el('h2', null, title),
    el('form', { class: 'cp-form', onsubmit: (e) => e.preventDefault(), novalidate: true },
      notes[mode] || null,
      err,
      el('div', { class: 'cp-grid' },
        field('Jenis tuntutan', f.jenis, { required: true, cls: 'full' }),
        field('Tarikh perbelanjaan', f.tarikh, { required: true }),
        field('Pax', f.pax, { required: true }),
        el('div', { class: 'full' }, sesiBox),
        field('Amaun (RM)', f.amaun, { required: true, cls: 'full' })),
      typeHint,
      field('Keterangan', f.keterangan, { required: true, hint: 'Maksimum 500 aksara.' }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Resit'), picker.node),
      mode === 'admin' ? field('Sebab perubahan', sebabUbah, { required: true, hint: 'Staf akan nampak sebab ini dalam emel dan sejarah tuntutan.' }) : null,
      el('div', { class: 'row' }, hantar, draf, del)));
}

async function ownerDelete(c, err) {
  const draf = c.status === 'Draf';
  if (!(await confirmDialog(draf ? 'Padam draf?' : `Padam ${c.claim_id}?`, `${draf ? 'Draf' : 'Tuntutan'} dan resitnya akan dipadam.${c.status === 'Dihantar' ? ' Tuntutan ditarik balik daripada senarai kelulusan.' : ''}`, { danger: true, okLabel: 'Padam' }))) return;
  try { await call('deleteClaim', { claim_id: c.claim_id }); toast(draf ? 'Draf dipadam.' : `${c.claim_id} dipadam.`, 'success'); location.hash = '#/'; } catch (e) { showErr(err, e); }
}

/** HR padam tuntutan staf: sebab wajib, resit disimpan sebagai bukti, staf diemel. */
function adminDelete(c) {
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: 'Contoh: Tuntutan berganda dengan CLM-2026-00012' });
  const err = errBox();
  openModal({
    title: 'Padam ' + c.claim_id,
    body: el('div', { class: 'stack' }, err,
      el('p', null, `${c.staff_name} · ${c.jenis} · ${formatRM(c.amaun_rm)} · ${c.status}`),
      field('Sebab (wajib)', why, { required: true, hint: 'Staf akan diemel. Resit dan bukti disimpan dalam Drive sebagai rekod.' })),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Padam tuntutan', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
        try {
          await call('deleteClaim', { claim_id: c.claim_id, sebab: why.value });
          close();
          toast(`${c.claim_id} dipadam. Staf dimaklumkan.`, 'success');
          location.hash = '#/laporan';
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

// ------------------------------------------------------------------ butiran + S-53 sahkan terima bayaran
async function renderDetail(id) {
  const c = await call('getClaim', { claim_id: id });
  const kv = (k, v) => [el('dt', null, k), el('dd', null, v === null || v === undefined || v === '' ? '-' : v)];
  const overdue = c.status === 'Lulus' && c.hari_lulus !== null && c.hari_lulus >= REMIND_DAYS;
  const receipts = Array.from({ length: c.bil_resit }, (_, i) => el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => viewFile(c.claim_id, 'resit', i) }, icon('receipt'), `Resit ${i + 1}`));
  append(view,
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: c.milik_saya ? '#/' : '#/laporan/bayar' }, icon('arrow-left'), 'Kembali')),
    el('div', { class: 'row-between' }, el('h2', { style: 'margin:0' }, c.claim_id), el('div', { class: 'chips' }, badge(c.status, STATUS_KIND[c.status]), paidBadge(c))),
    el('section', { class: 'card stack' },
      el('dl', { class: 'kv' },
        kv('Staf', `${c.staff_name} (${c.staff_id}) · ${c.department}`),
        kv('Jenis', c.jenis + (c.sesi_makan ? ` (${sesiName(c)})` : '')),
        kv('Tarikh perbelanjaan', formatDate(c.tarikh)), kv('Pax', c.pax), kv('Keterangan', c.keterangan),
        kv('Amaun', el('strong', { class: 'num' }, formatRM(c.amaun_rm))),
        kv('Dihantar', c.submitted_at ? formatDateTime(c.submitted_at) : null),
        c.approved_at ? kv(c.status === 'Ditolak' ? 'Ditolak oleh' : 'Diluluskan oleh', `${c.approved_by_name} · ${formatDateTime(c.approved_at)}`) : null,
        c.sebab_tolak ? kv('Sebab tolak', c.sebab_tolak) : null,
        c.ada_bukti_bayar ? kv('Bayaran syarikat', `${formatRM(c.bayar_jumlah_rm)} pada ${formatDate(c.bayar_tarikh)} · direkod oleh ${c.bayar_oleh_nama}${c.separa ? ' (separa)' : ''}`) : null,
        c.status === 'Dibayar' ? [...kv('Tarikh terima', formatDate(c.received_date)), ...kv('Jumlah diterima', formatRM(c.received_amount_rm))] : null,
        c.sah_auto ? kv('Pengesahan', 'Disahkan automatik oleh sistem (staf tidak sahkan dalam tempoh selepas bayaran penuh direkod)') : null),
      c.pendua?.length ? dupAlert(c) : null,
      c.boleh_sahkan && c.auto_sah_pada ? el('div', { class: 'alert alert-info' }, icon('info'), `Bayaran penuh telah direkod. Jika anda tak sahkan, sistem akan sahkan automatik pada ${formatDate(c.auto_sah_pada)}. Jika belum terima wang, hubungi HR sebelum tarikh itu.`) : null,
      c.beza_bayaran ? el('div', { class: 'alert alert-warning' }, icon('triangle-alert'), 'Jumlah diterima berbeza daripada jumlah diluluskan. Admin telah dimaklumkan.') : null,
      el('div', { class: 'row' },
        receipts,
        c.ada_bukti_bayar ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => viewFile(c.claim_id, 'bayaran') }, icon('scroll-text'), 'Bukti bayaran syarikat') : null,
        c.ada_bukti ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => viewFile(c.claim_id, 'bukti') }, icon('scroll-text'), 'Bukti terima') : null,
        c.boleh_rekod_bayar ? el('button', { class: 'btn', type: 'button', onclick: () => paymentModal([c], route) }, icon('plus'), c.ada_bukti_bayar ? 'Ganti bukti bayaran' : 'Rekod bukti bayaran') : null,
        editLink(c, 'btn btn-secondary'))),
    overdue ? el('div', { class: 'alert alert-warning' }, icon('triangle-alert'), `Diluluskan ${c.hari_lulus} hari lalu. Jika dah terima bayaran, sila sahkan di bawah.`) : null,
    c.boleh_sahkan ? confirmForm(c) : null,
    el('section', { class: 'card' }, el('h3', null, 'Sejarah'),
      el('ol', { class: 'timeline' }, (c.sejarah || []).map((h) => el('li', null,
        el('div', null, el('strong', null, h.dari === h.ke ? h.ke : `${h.dari} → ${h.ke}`), ' oleh ', h.oleh),
        el('div', { class: 't' }, formatDateTime(h.ts)), h.catatan ? el('div', null, h.catatan) : null)))));
}

function confirmForm(c) {
  const date = inp({ type: 'date', max: todayIso(), min: (c.approved_at || '').slice(0, 10), value: c.bayar_tarikh || todayIso() });
  const amount = inp({ type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: (c.bayar_jumlah_rm ?? c.amaun_rm).toFixed(2) });
  const proof = filePicker({ label: 'Bukti terima', hint: 'Pilihan: tangkap skrin penyata bank.' });
  const err = errBox();
  const btn = el('button', { class: 'btn', type: 'button' }, icon('circle-check'), 'Saya dah terima bayaran');
  btn.addEventListener('click', () => {
    err.hidden = true;
    const diff = Math.round(Number(amount.value) * 100) !== Math.round(c.amaun_rm * 100);
    const go = async () => {
      await busy(btn, async () => {
        try {
          const up = proof.get();
          await call('confirmReceived', { claim_id: c.claim_id, received_date: date.value, received_amount_rm: amount.value, bukti: up ? { data: up.data } : undefined });
          toast('Terima kasih. Tuntutan ditanda Dibayar.', 'success');
          await route();
        } catch (e) { showErr(err, e); }
      });
    };
    if (diff) confirmDialog('Jumlah berbeza', `Jumlah diterima (${formatRM(amount.value)}) berbeza daripada jumlah diluluskan (${formatRM(c.amaun_rm)}). Admin akan dimaklumkan. Teruskan?`, { okLabel: 'Teruskan' }).then((ok) => ok && go());
    else go();
  });
  return el('section', { class: 'card stack' }, el('h3', null, 'Sahkan terima bayaran'),
    el('p', { class: 'muted' }, 'Hanya anda boleh mengesahkan ini selepas wang masuk ke akaun bank anda.'),
    c.ada_bukti_bayar ? el('div', { class: 'alert alert-info' }, `Syarikat merekod bayaran ${formatRM(c.bayar_jumlah_rm)} pada ${formatDate(c.bayar_tarikh)}.`,
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => viewFile(c.claim_id, 'bayaran') }, 'Lihat bukti')) : null,
    err,
    el('div', { class: 'cp-grid' }, field('Tarikh terima', date, { required: true }), field('Jumlah diterima (RM)', amount, { required: true })),
    el('div', { class: 'field' }, el('span', { class: 'label' }, 'Bukti terima (pilihan)'), proof.node), el('div', null, btn));
}

// ------------------------------------------------------------------ rekod bukti bayaran syarikat
/**
 * Satu bukti pindahan untuk satu atau beberapa tuntutan Lulus seorang staf (ikut sistem lama: modal bayaran
 * ikut staf, jumlah setiap tuntutan boleh separa). Status kekal Lulus; staf sahkan terima.
 */
function paymentModal(claims, done) {
  const minDate = claims.map((c) => (c.approved_at || '').slice(0, 10)).sort().pop();
  const date = inp({ type: 'date', max: todayIso(), min: minDate, value: todayIso() });
  const amounts = claims.map((c) => inp({ type: 'number', inputmode: 'decimal', min: '0', max: String(c.amaun_rm), step: '0.01', value: c.amaun_rm.toFixed(2), 'aria-label': 'Jumlah dibayar ' + c.claim_id }));
  const total = el('strong', { class: 'num' });
  const recalc = () => { clear(total).append(formatRM(amounts.reduce((a, x) => a + (Number(x.value) || 0), 0))); };
  amounts.forEach((x) => x.addEventListener('input', recalc));
  recalc();
  const proof = filePicker({ label: 'Bukti bayaran', hint: 'Wajib: slip pindahan bank / bukti bayaran syarikat (JPG, PNG, PDF).' });
  const err = errBox();
  openModal({
    title: claims.length > 1 ? `Rekod bayaran (${claims.length} tuntutan)` : 'Rekod bayaran ' + claims[0].claim_id,
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('p', { class: 'muted' }, `${claims[0].staff_name} (${claims[0].staff_id}). Selepas direkod, staf diminta sahkan terima. Status kekal Lulus sehingga staf sahkan.`),
      el('div', { class: 'table-wrap' }, el('table', { class: 'table' },
        el('thead', null, el('tr', null, ['ID', 'Jenis', 'Diluluskan', 'Dibayar (RM)'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', null, claims.map((c, i) => el('tr', null, el('td', null, c.claim_id), el('td', null, c.jenis), el('td', { class: 'num' }, formatRM(c.amaun_rm)), el('td', null, amounts[i])))))),
      el('div', { class: 'row-between' }, el('span', null, 'Jumlah pindahan: ', total), el('span', { class: 'caption' }, 'Kurang daripada jumlah diluluskan = separa')),
      field('Tarikh bayaran', date, { required: true }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Bukti bayaran', el('span', { class: 'req' }, ' *')), proof.node)),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan bukti bayaran', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const up = proof.get();
        if (!up) { showErr(err, new Error('Muat naik bukti bayaran dahulu')); return; }
        const bad = claims.find((c, i) => !(Number(amounts[i].value) > 0) || Number(amounts[i].value) > c.amaun_rm + 0.001);
        if (bad) { showErr(err, new Error(`Jumlah ${bad.claim_id} mesti lebih 0 dan tidak melebihi ${formatRM(bad.amaun_rm)}`)); return; }
        try {
          const r = await call('recordPayment', {
            claims: claims.map((c, i) => ({ claim_id: c.claim_id, jumlah_dibayar_rm: amounts[i].value })),
            tarikh_bayar: date.value, bukti: { data: up.data },
          });
          close();
          toast(`Bukti bayaran ${formatRM(r.jumlah_rm)} direkod. Staf dimaklumkan.`, 'success');
          done && done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

// ------------------------------------------------------------------ S-52 Kelulusan (admin / ketua)
async function renderApprovals() {
  if (!isAdmin()) { append(view, el('div', { class: 'alert alert-danger' }, 'Hanya Admin ClaimPro boleh buka skrin ini.')); return; }
  const host = el('div', null, el('div', { class: 'skeleton', style: 'height:160px' }));
  append(view, el('h2', null, 'Kelulusan'), host);
  const load = async () => {
    const rows = await call('listPending');
    clear(host);
    if (!rows.length) { host.append(emptyState('circle-check', 'Tiada tuntutan menunggu kelulusan.')); return; }
    host.append(el('div', { class: 'cp-list' }, rows.map((c) => {
      const card = claimCard(c, {
        actions: [
          c.bil_resit ? Array.from({ length: c.bil_resit }, (_, i) => el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => viewFile(c.claim_id, 'resit', i) }, icon('receipt'), c.bil_resit > 1 ? `Resit ${i + 1}` : 'Resit'))
            : el('span', { class: 'caption' }, 'Tiada resit'),
          c.boleh_lulus ? el('button', { class: 'btn btn-sm', type: 'button', onclick: () => approve(c) }, icon('check'), 'Lulus') : null,
          c.boleh_lulus ? el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: () => reject(c) }, icon('x'), 'Tolak') : el('span', { class: 'badge badge-warning' }, c.sebab_tak_boleh),
        ],
      });
      card.prepend(el('div', { class: 'meta', style: 'margin-bottom:6px' }, `${c.staff_name} (${c.staff_id}) · ${c.department}`));
      return card;
    })));
  };
  function approve(c) {
    const withPay = el('input', { type: 'checkbox' });
    const date = inp({ type: 'date', max: todayIso(), value: todayIso() });
    const amount = inp({ type: 'number', inputmode: 'decimal', min: '0', max: String(c.amaun_rm), step: '0.01', value: c.amaun_rm.toFixed(2) });
    const proof = filePicker({ label: 'Bukti bayaran', hint: 'Slip pindahan bank / bukti bayaran syarikat.' });
    const payBox = el('div', { class: 'stack', hidden: true }, el('div', { class: 'cp-grid' }, field('Tarikh bayaran', date), field('Jumlah dibayar (RM)', amount)), proof.node);
    withPay.addEventListener('change', () => { payBox.hidden = !withPay.checked; });
    const err = errBox();
    openModal({
      title: 'Luluskan ' + c.claim_id,
      body: el('div', { class: 'stack' }, err,
        el('p', null, `${c.staff_name} · ${c.jenis} · ${formatRM(c.amaun_rm)}`),
        el('label', { class: 'check' }, withPay, 'Bayaran dah dibuat: muat naik bukti sekarang'),
        el('p', { class: 'caption' }, 'Jika belum bayar, lulus sahaja. Bukti boleh direkod kemudian di Laporan > Belum dibayar.'),
        payBox),
      actions: [
        { label: 'Batal', class: 'btn-secondary' },
        { label: 'Luluskan', onClick: ({ close, button }) => busy(button, async () => {
          err.hidden = true;
          let bayar;
          if (withPay.checked) {
            const up = proof.get();
            if (!up) { showErr(err, new Error('Muat naik bukti bayaran, atau buang tanda "Bayaran dah dibuat"')); return; }
            bayar = { bukti: { data: up.data }, tarikh_bayar: date.value, jumlah_dibayar_rm: amount.value };
          }
          try {
            await call('decideClaim', { claim_id: c.claim_id, keputusan: 'Lulus', bayar });
            close();
            toast(`${c.claim_id} diluluskan${bayar ? ' dan bayaran direkod' : ''}.`, 'success');
            await load();
          } catch (e) { showErr(err, e); }
        }) },
      ],
    });
  }
  function reject(c) {
    const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: 'Contoh: Resit tak jelas, sila hantar semula' });
    const err = errBox();
    openModal({
      title: 'Tolak ' + c.claim_id,
      body: el('div', { class: 'stack' }, err, field('Sebab (wajib)', why, { required: true, hint: 'Staf akan nampak sebab ini.' })),
      actions: [
        { label: 'Batal', class: 'btn-secondary' },
        { label: 'Tolak tuntutan', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
          try { await call('decideClaim', { claim_id: c.claim_id, keputusan: 'Ditolak', sebab: why.value }); close(); toast(`${c.claim_id} ditolak.`, 'success'); await load(); } catch (e) { showErr(err, e); }
        }) },
      ],
    });
  }
  await load();
}

// ------------------------------------------------------------------ S-54 Laporan (admin / ketua)
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;           // elak formula injection bila dibuka dalam Excel
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function saveText(name, text) {
  const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(name, rows) {
  const head = ['ID', 'No. pekerja', 'Nama', 'Department', 'Tarikh', 'Jenis', 'Sesi makan', 'Pax', 'Keterangan', 'Amaun RM', 'Bil. resit', 'Status',
    'Diluluskan oleh', 'Tarikh bayaran syarikat', 'Dibayar syarikat RM', 'Tarikh terima', 'Diterima RM', 'Beza bayaran'];
  const money = (v) => (v === null || v === undefined ? '' : Number(v).toFixed(2));
  const lines = [head, ...rows.map((c) => [c.claim_id, c.staff_id, c.staff_name, c.department, c.tarikh, c.jenis, sesiName(c), c.pax, c.keterangan,
    money(c.amaun_rm), c.bil_resit, c.status, c.approved_by_name, c.bayar_tarikh, money(c.bayar_jumlah_rm), c.received_date, money(c.received_amount_rm), c.beza_bayaran ? 'Ya' : ''])];
  const blob = new Blob(['﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function renderReports(tab) {
  if (!isAdmin()) { append(view, el('div', { class: 'alert alert-danger' }, 'Hanya Admin ClaimPro boleh buka skrin ini.')); return; }
  const tabs = [['dashboard', 'Papan pemuka'], ['laporan', 'Laporan'], ['bayar', 'Semakan pukal bayaran'], ['jenis', 'Jenis tuntutan']];
  append(view, el('div', null, el('h2', { style: 'margin:0' }, 'Laporan'), el('p', { class: 'caption', style: 'margin:2px 0 0' }, 'Analisis perbelanjaan, bayaran dan eksport rasmi')),
    el('nav', { class: 'tabs', 'aria-label': 'Bahagian laporan' }, tabs.map(([id, t]) => el('a', { href: '#/laporan/' + id, 'aria-selected': String(id === tab) }, t))));
  const host = el('div', { style: 'margin-top:16px' });
  view.append(host);
  if (tab === 'bayar') await renderToPay(host);
  else if (tab === 'jenis') await renderTypes(host);
  else if (tab === 'laporan') await renderReportMain(host);
  else await renderDashboard(host);
}

/** Papan pemuka HR (ikut sistem lama): KPI, garis masa, kategori, status bayaran, staf teratas. */
async function renderDashboard(host) {
  let range = { dari: yearStart(), hingga: todayIso() };
  const out = el('div', null, el('div', { class: 'skeleton', style: 'height:320px' }));
  const load = async () => {
    const r = await call('claimReport', { dari: range.dari, hingga: range.hingga });
    clear(out).append(el('div', { class: 'stack' },
      r.terpotong ? el('div', { class: 'alert alert-warning' }, 'Lebih 2,000 tuntutan dalam julat ini; carta dikira daripada 2,000 terbaharu. Pendekkan julat tarikh.') : null,
      el('p', { class: 'caption', style: 'margin:0' }, `Tempoh (tarikh perbelanjaan): ${tempohText(range.dari, range.hingga)}. Kasar, dibayar dan baki dikira untuk tuntutan diluluskan (Lulus + Dibayar).`),
      dashCharts(summarize(r.tuntutan, range.dari, range.hingga), 'admin', range.dari)));
  };
  append(host, el('div', { class: 'stack' },
    el('section', { class: 'card' }, rangeBar({ ...range,
      onApply: async (d, h) => { range = { dari: d, hingga: h }; await load(); },
      onRefresh: async (d, h) => { range = { dari: d, hingga: h }; await load(); toast('Data dikemas kini.', 'success', 1800); } })),
    out));
  await load();
}

async function renderReportMain(host) {
  const tp = await loadTypes();
  const dari = inp({ type: 'date', value: todayIso().slice(0, 8) + '01', max: todayIso() });
  const hingga = inp({ type: 'date', value: todayIso(), max: todayIso() });
  const jenis = el('select', { class: 'input' }, [el('option', { value: '' }, 'Semua jenis'), ...tp.map((t) => el('option', { value: t.jenis }, t.jenis))]);
  const status = el('select', { class: 'input' }, [['', 'Semua status'], ['Dihantar', 'Dihantar'], ['Lulus', 'Lulus'], ['Ditolak', 'Ditolak'], ['Dibayar', 'Dibayar']].map(([v, t]) => el('option', { value: v }, t)));
  const go = el('button', { class: 'btn', type: 'button' }, icon('search'), 'Tapis');
  const csv = el('button', { class: 'btn btn-secondary', type: 'button', disabled: true }, icon('download'), 'Eksport CSV');
  const csvFull = el('button', { class: 'btn btn-ghost', type: 'button', disabled: true }, icon('download'), 'CSV semua lajur');
  const pdf = el('button', { class: 'btn btn-secondary', type: 'button', disabled: true }, icon('file-text'), 'PDF untuk pengurusan');
  const xlsx = el('button', { class: 'btn btn-secondary', type: 'button', disabled: true }, icon('file-spreadsheet'), 'Excel');
  const out = el('div', { class: 'stack' });
  let last = [];
  let lastR = null;
  let used = {};
  const tempoh = () => (used.dari || used.hingga ? `${used.dari ? formatDate(used.dari) : 'awal'} hingga ${used.hingga ? formatDate(used.hingga) : 'kini'}` : 'Semua tarikh');
  const penapis = () => [used.jenis && `jenis ${used.jenis}`, used.status && `status ${used.status}`].filter(Boolean);
  const staffPdf = (claims, btn) => busy(btn, async () => {
    try { await exportStaffPdf({ claims }); } catch (e) { toast(e.message, 'danger'); }
  });
  const run = () => busy(go, async () => {
    try {
      used = { dari: dari.value, hingga: hingga.value, jenis: jenis.value, status: status.value };
      const r = await call('claimReport', used);
      last = r.tuntutan;
      lastR = r;
      csv.disabled = !last.length;
      csvFull.disabled = !last.length;
      pdf.disabled = !last.length;
      xlsx.disabled = !last.length;
      const groups = groupByStaff(last);
      clear(out);
      append(out,
        kpiRow(
          kpi('Bilangan', String(r.bilangan), { sub: 'tuntutan sepadan' }),
          kpi('Jumlah', formatRM(r.jumlah_rm), { tone: 'info', sub: 'semua status ditapis' }),
          kpi('Beza bayaran', String(r.beza_bayaran), { tone: r.beza_bayaran ? 'warn' : 'good', sub: 'jumlah diterima berbeza' })),
        r.terpotong ? el('div', { class: 'alert alert-warning' }, 'Hanya 2,000 baris pertama dipapar. Tapis lebih spesifik.') : null,
        groups.length ? el('section', { class: 'stack' }, el('h3', { style: 'margin:8px 0 0' }, 'Ringkasan ikut staf'),
          el('p', { class: 'caption', style: 'margin:0' }, 'Kasar, dibayar dan baki tidak termasuk tuntutan Ditolak. Dibayar = jumlah diterima staf, atau bayaran yang direkod syarikat.'),
          el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table' },
            el('thead', null, el('tr', null, ['Staf', 'Bil.', 'Kasar', 'Dibayar', 'Baki', ''].map((h) => el('th', { scope: 'col' }, h)))),
            el('tbody', null, groups.map((g) => {
              const b = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('download'), 'PDF');
              b.addEventListener('click', () => staffPdf(g.tuntutan, b));
              // sistem lama: exportSingleAdminCSV
              const bc = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => saveText(`Laporan_${String(g.staff_name).replace(/\s+/g, '_')}_${todayIso()}.csv`, oldFormatCsv(g.tuntutan, { single: true })) }, icon('download'), 'CSV');
              return el('tr', null,
                el('td', { 'data-label': 'Staf' }, `${g.staff_name} (${g.staff_id || '-'}) · ${g.department || '-'}`),
                el('td', { 'data-label': 'Bil.', class: 'num' }, String(g.bilangan)),
                el('td', { 'data-label': 'Kasar', class: 'num' }, formatRM(g.kasar)),
                el('td', { 'data-label': 'Dibayar', class: 'num' }, formatRM(g.dibayar)),
                el('td', { 'data-label': 'Baki', class: 'num' }, formatRM(g.baki)),
                el('td', { class: 'actions' }, el('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap;justify-content:flex-end' }, b, bc)));
            }))))) : null,
        r.tuntutan.length ? el('h3', { style: 'margin:8px 0 0' }, 'Senarai tuntutan') : null,
        r.tuntutan.length ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table' },
          el('thead', null, el('tr', null, ['ID', 'Staf', 'Tarikh', 'Jenis', 'Amaun', 'Status', ''].map((h) => el('th', { scope: 'col' }, h)))),
          el('tbody', null, r.tuntutan.map((c) => el('tr', null,
            el('td', { 'data-label': 'ID' }, el('a', { href: '#/c/' + encodeURIComponent(c.claim_id) }, c.claim_id)),
            el('td', { 'data-label': 'Staf' }, `${c.staff_name} (${c.department})`),
            el('td', { 'data-label': 'Tarikh' }, formatDate(c.tarikh)), el('td', { 'data-label': 'Jenis' }, c.jenis),
            el('td', { 'data-label': 'Amaun', class: 'num' }, formatRM(c.amaun_rm)),
            el('td', { 'data-label': 'Status' }, el('div', { class: 'chips' }, badge(c.status, STATUS_KIND[c.status]), paidBadge(c), c.beza_bayaran ? badge('Beza', 'warning') : null)),
            el('td', { class: 'actions' }, el('a', { class: 'btn btn-secondary btn-sm', href: '#/c/' + encodeURIComponent(c.claim_id) }, 'Buka'), editLink(c))))))) : emptyState('scroll-text', 'Tiada tuntutan sepadan.'));
    } catch (e) { clear(out).append(el('div', { class: 'alert alert-danger' }, e.message)); }
  });
  go.addEventListener('click', run);
  // Sistem lama exportAdminCSV: Laporan_Terperinci_HR_<tarikh>.csv
  csv.addEventListener('click', () => saveText(`Laporan_Terperinci_HR_${todayIso()}.csv`, oldFormatCsv(last)));
  csvFull.addEventListener('click', () => downloadCsv(`ClaimPro_${used.dari || 'awal'}_${used.hingga || 'kini'}.csv`, last));
  pdf.addEventListener('click', () => busy(pdf, async () => {
    try { await exportReportPdf({ claims: last, tempoh: tempoh(), penapis: penapis(), oleh: ctx.me?.staff?.nama || 'Admin HR', terpotong: lastR?.terpotong }); } catch (e) { toast(e.message, 'danger'); }
  }));
  xlsx.addEventListener('click', () => {
    downloadBytes(reportXlsx(last), XLSX_MIME, `Laporan_Tuntutan_${todayIso()}.xlsx`);
    toast(`${last.length} tuntutan dimuat turun sebagai Excel.`, 'success');
  });
  append(host, el('section', { class: 'card stack' },
    el('div', { class: 'cp-filters' }, field('Dari (tarikh perbelanjaan)', dari), field('Hingga', hingga), field('Jenis', jenis), field('Status', status)),
    el('div', { class: 'row' }, go, pdf, xlsx, csv, csvFull)), el('div', { style: 'margin-top:16px' }, out));
  await run();
}

/**
 * Semakan pukal bayaran (ikut "Semakan Pukal HR" sistem lama): satu baris setiap staf dengan Kasar / Dibayar / Baki,
 * tab Ada baki / Selesai / Semua, penapis tarikh, PDF & CSV. "Bayar" = rekod SATU bukti pindahan untuk semua
 * tuntutan staf itu yang masih ada baki; "Butiran" = pilih tuntutan tertentu.
 */
async function renderToPay(host) {
  let range = { dari: '', hingga: '' };
  let tab = 'baki';
  let groups = [];
  const out = el('div', { class: 'stack' }, el('div', { class: 'skeleton', style: 'height:240px' }));
  const segBtns = [['baki', 'Ada baki'], ['selesai', 'Selesai'], ['semua', 'Semua']].map(([k, t]) => {
    const b = el('button', { class: 'cp-seg-b', type: 'button', 'aria-pressed': String(k === tab) }, t);
    b.addEventListener('click', () => { tab = k; segBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); });
    return b;
  });
  const shown = () => groups.filter((g) => (tab === 'semua' ? true : tab === 'baki' ? g.baki > 0.004 : g.baki <= 0.004));
  const tabName = () => ({ baki: 'Ada baki', selesai: 'Selesai', semua: 'Semua' })[tab];
  const pdfBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('file-text'), 'PDF');
  const csvBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('download'), 'CSV');
  pdfBtn.addEventListener('click', () => busy(pdfBtn, async () => {
    const g = shown();
    if (!g.length) { toast('Tiada data untuk dieksport.', 'warning'); return; }
    try { await exportPayPdf({ groups: g, tempoh: tempohText(range.dari, range.hingga), tab: tabName(), oleh: ctx.me?.staff?.nama || 'Admin HR' }); } catch (e) { toast(e.message, 'danger'); }
  }));
  csvBtn.addEventListener('click', () => {
    const g = shown();
    if (!g.length) { toast('Tiada data untuk dieksport.', 'warning'); return; }
    const head = ['Nama Pekerja', 'No. Pekerja', 'Department', 'Bil. tuntutan', 'Kasar (RM)', 'Dibayar (RM)', 'Baki (RM)', 'Status'];
    const lines = [head, ...g.map((x) => [x.staff_name, x.staff_id, x.department, x.bilangan, x.kasar.toFixed(2), x.dibayar.toFixed(2), x.baki.toFixed(2), payStatus(x).label])];
    saveText(`Semakan_Pukal_Bayaran_${todayIso()}.csv`, lines.map((l) => l.map(csvCell).join(',')).join('\r\n'));
  });

  const payable = (g) => g.tuntutan.filter((c) => c.status === 'Lulus' && c.boleh_rekod_bayar && amounts(c).baki > 0.004);
  const reload = async () => {
    const r = await call('listToPay', { semua: true, dari: range.dari, hingga: range.hingga });
    groups = groupByStaff(r.tuntutan);
    draw();
  };
  const afterPay = () => reload().catch((e) => toast(e.message, 'danger'));

  function detailRow(g) {
    const rows = [...g.tuntutan].sort((a, b) => String(a.tarikh).localeCompare(String(b.tarikh)));
    const boxes = new Map();
    const btn = el('button', { class: 'btn btn-sm', type: 'button' });
    const sync = () => { const n = [...boxes.values()].filter((b) => b.checked).length; btn.disabled = !n; clear(btn).append(icon('plus'), n ? `Rekod bayaran dipilih (${n})` : 'Pilih tuntutan untuk dibayar'); };
    const body = rows.map((c) => {
      const a = amounts(c);
      const can = c.status === 'Lulus' && c.boleh_rekod_bayar && a.baki > 0.004;
      let box = null;
      if (can) { box = el('input', { type: 'checkbox', checked: true, 'aria-label': 'Pilih ' + c.claim_id }); box.addEventListener('change', sync); boxes.set(c.claim_id, box); }
      return el('tr', null,
        el('td', { 'data-label': '' }, box || el('span', { class: 'caption' }, '-')),
        el('td', { 'data-label': 'ID' }, el('a', { href: '#/c/' + encodeURIComponent(c.claim_id) }, c.claim_id), el('div', { class: 'caption' }, formatDate(c.tarikh))),
        el('td', { 'data-label': 'Jenis' }, c.jenis),
        el('td', { 'data-label': 'Kasar', class: 'num' }, formatRM(a.kasar)),
        el('td', { 'data-label': 'Dibayar', class: 'num' }, formatRM(a.dibayar)),
        el('td', { 'data-label': 'Baki', class: 'num' }, formatRM(a.baki)),
        el('td', { 'data-label': 'Status' }, el('div', { class: 'chips' }, badge(c.status, STATUS_KIND[c.status]), c.sah_auto ? badge('Auto-sah', 'info') : null,
          c.ada_bukti_bayar ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => viewFile(c.claim_id, 'bayaran') }, icon('external-link'), 'Bukti') : null,
          c.status === 'Lulus' && !c.boleh_rekod_bayar ? el('span', { class: 'caption' }, 'Head of HR / superadmin') : null)));
    });
    btn.addEventListener('click', () => paymentModal(rows.filter((c) => boxes.get(c.claim_id)?.checked), afterPay));
    sync();
    return el('tr', { class: 'cp-sub' }, el('td', { colspan: '7' },
      el('div', { class: 'table-wrap' }, el('table', { class: 'table cp-mini' },
        el('thead', null, el('tr', null, ['', 'ID / Tarikh', 'Jenis', 'Kasar', 'Dibayar', 'Baki', 'Status'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', null, body))),
      boxes.size ? el('div', { class: 'row', style: 'margin-top:8px' }, btn) : null));
  }

  function draw() {
    const list = shown();
    const t = list.reduce((a, g) => ({ k: r2(a.k + g.kasar), d: r2(a.d + g.dibayar), b: r2(a.b + g.baki), n: a.n + g.bilangan }), { k: 0, d: 0, b: 0, n: 0 });
    const withBaki = groups.filter((g) => g.baki > 0.004).length;
    clear(out);
    append(out,
      kpiRow(
        kpi('Jumlah kasar ditapis', formatRM(t.k), { sub: `${list.length} staf · ${t.n} tuntutan` }),
        kpi('Telah dibayar', formatRM(t.d), { tone: 'good' }),
        kpi('Baki semasa', formatRM(t.b), { tone: t.b > 0 ? 'bad' : 'good', sub: `${withBaki} staf ada baki` })),
      el('section', { class: 'card stack' },
        el('div', { class: 'row-between' },
          el('div', { class: 'cp-seg', role: 'group', 'aria-label': 'Paparan' }, segBtns),
          el('div', { class: 'row', style: 'gap:6px' }, pdfBtn, csvBtn)),
        list.length ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table cp-pay' },
          el('thead', null, el('tr', null, ['Staf', 'Bil. tuntutan', 'Kasar', 'Dibayar', 'Baki', 'Status', 'Tindakan'].map((h) => el('th', { scope: 'col' }, h)))),
          el('tbody', null, list.map((g) => {
            const ps = payStatus(g);
            const can = payable(g);
            const pay = el('button', { class: 'btn btn-brand btn-sm', type: 'button', disabled: !can.length, title: can.length ? '' : 'Tiada tuntutan yang boleh anda rekod bayaran' }, icon('plus'), 'Bayar');
            pay.addEventListener('click', () => paymentModal(can, afterPay));
            const more = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-expanded': 'false' }, icon('chevron-down'), 'Butiran');
            const tr = el('tr', null,
              el('td', { 'data-label': 'Staf' }, el('strong', null, g.staff_name), el('div', { class: 'caption' }, `${g.staff_id || '-'} · ${g.department || '-'}`)),
              el('td', { 'data-label': 'Bil. tuntutan', class: 'num' }, String(g.bilangan)),
              el('td', { 'data-label': 'Kasar', class: 'num' }, formatRM(g.kasar)),
              el('td', { 'data-label': 'Dibayar', class: 'num' }, formatRM(g.dibayar)),
              el('td', { 'data-label': 'Baki', class: 'num' }, el('strong', null, formatRM(g.baki))),
              el('td', { 'data-label': 'Status' }, badge(ps.label, ps.kind)),
              el('td', { class: 'actions' }, el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap;justify-content:flex-end' }, ps.key === 'selesai' ? null : pay, more)));
            let sub = null;
            more.addEventListener('click', () => {
              if (sub) { sub.remove(); sub = null; more.setAttribute('aria-expanded', 'false'); return; }
              sub = detailRow(g);
              tr.after(sub);
              more.setAttribute('aria-expanded', 'true');
            });
            return tr;
          })))) : emptyState('circle-check', tab === 'baki' ? 'Tiada staf dengan baki tertunggak.' : 'Tiada data dalam julat ini.')),
      el('p', { class: 'caption', style: 'margin:0' }, 'Dibayar = bayaran direkod syarikat (Lulus) atau jumlah diterima staf (Dibayar). Status kekal Lulus sehingga staf sahkan terima, atau disahkan automatik 14 hari selepas bayaran penuh direkod.'));
  }

  append(host, el('div', { class: 'stack' },
    el('section', { class: 'card' }, rangeBar({ ...range,
      onApply: async (d, h) => { range = { dari: d, hingga: h }; await reload(); },
      onRefresh: async (d, h) => { range = { dari: d, hingga: h }; await reload(); toast('Data dikemas kini.', 'success', 1800); } })),
    out));
  await reload();
}

async function renderTypes(host) {
  const draw = async () => {
    const [tp, sessions] = await Promise.all([loadTypes(), call('listMealSessions').catch(() => null)]);
    const activeMeals = (sessions || []).filter((m) => m.aktif).map((m) => `${m.label} ${formatRM(m.kadar_rm)}`).join(' · ') || 'Tiada sesi aktif';
    clear(host);
    append(host,
      el('div', { class: 'row-between' }, el('p', { class: 'muted', style: 'margin:0' }, 'Jenis tuntutan yang staf boleh pilih. Had dan keperluan resit disemak di server.'),
        el('button', { class: 'btn', type: 'button', onclick: () => typeModal(null, draw) }, icon('plus'), 'Jenis baharu')),
      el('div', { class: 'table-wrap responsive', style: 'margin-top:16px' }, el('table', { class: 'table' },
        el('thead', null, el('tr', null, ['Jenis', 'Had setiap tuntutan', 'Had tahunan', 'Sesi makan', 'Resit', 'Status', ''].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', null, tp.map((t) => el('tr', null,
          el('td', { 'data-label': 'Jenis' }, el('strong', null, t.jenis)),
          el('td', { 'data-label': 'Had setiap tuntutan', class: 'num' }, t.had_rm ? formatRM(t.had_rm) : '-'),
          el('td', { 'data-label': 'Had tahunan', class: 'num' }, t.had_tahunan_rm ? formatRM(t.had_tahunan_rm) : '-'),
          el('td', { 'data-label': 'Sesi makan' }, t.guna_sesi_makan ? `${activeMeals} (x pax)` : '-'),
          el('td', { 'data-label': 'Resit' }, t.perlu_resit ? 'Wajib' : 'Tak wajib'),
          el('td', { 'data-label': 'Status' }, badge(t.aktif ? 'Aktif' : 'Tak aktif', t.aktif ? 'success' : '')),
          el('td', { class: 'actions' }, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => typeModal(t, draw) }, icon('pencil'), 'Ubah'))))))),
      mealSection(sessions, draw));
  };
  await draw();
}

/** Sesi makan & kadar setiap pax (tab MealSessions). Admin tambah, ubah kadar atau nyahaktif; tiada padam (tuntutan lama merujuk kod). */
function mealSection(sessions, done) {
  const box = el('section', { class: 'stack', style: 'margin-top:28px' },
    el('div', { class: 'row-between' },
      el('div', null, el('h3', { style: 'margin:0' }, 'Sesi makan'),
        el('p', { class: 'muted', style: 'margin:4px 0 0' }, 'Untuk jenis bertanda "Had ikut sesi makan". Had tuntutan = kadar x pax. Kadar baharu terpakai untuk tuntutan yang disimpan selepas ini; tuntutan lama tak berubah.')),
      sessions ? el('button', { class: 'btn', type: 'button', onclick: () => mealModal(null, done) }, icon('plus'), 'Sesi baharu') : null));
  if (!sessions) {
    box.append(el('div', { class: 'alert alert-warning' }, 'Senarai sesi makan belum tersedia. Minta IT kemas kini Apps Script ClaimPro dan jalankan setupSystem().'));
    return box;
  }
  box.append(el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table' },
    el('thead', null, el('tr', null, ['Sesi', 'Kadar setiap pax', 'Status', ''].map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', null, sessions.map((m) => el('tr', null,
      el('td', { 'data-label': 'Sesi' }, el('strong', null, m.label)),
      el('td', { 'data-label': 'Kadar setiap pax', class: 'num' }, formatRM(m.kadar_rm)),
      el('td', { 'data-label': 'Status' }, badge(m.aktif ? 'Aktif' : 'Tak aktif', m.aktif ? 'success' : '')),
      el('td', { class: 'actions' }, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => mealModal(m, done) }, icon('pencil'), 'Ubah'))))))));
  return box;
}

function mealModal(m, done) {
  const nama = inp({ value: m?.label || '', maxlength: 30, placeholder: 'Contoh: Malam' });
  const kadar = inp({ type: 'number', inputmode: 'decimal', min: '0.01', max: '1000', step: '0.01', value: m?.kadar_rm ?? '', placeholder: '0.00' });
  const aktif = el('input', { type: 'checkbox', checked: m ? m.aktif : true });
  const err = errBox();
  openModal({
    title: m ? 'Ubah sesi ' + m.label : 'Sesi makan baharu',
    body: el('div', { class: 'stack' }, err,
      field('Nama sesi', nama, { required: true }),
      field('Kadar setiap pax (RM)', kadar, { required: true, hint: 'Contoh: RM15 x 2 pax = had RM30 untuk satu tuntutan.' }),
      el('label', { class: 'check' }, aktif, 'Aktif (staf boleh pilih)'),
      m ? el('p', { class: 'muted', style: 'margin:0' }, 'Nyahaktif untuk buang dari pilihan staf. Tuntutan lama dengan sesi ini kekal seperti asal.') : null),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        try {
          await call('saveMealSession', { kod: m?.kod || '', label: nama.value, kadar_rm: kadar.value, aktif: aktif.checked });
          close(); toast('Sesi makan disimpan.', 'success'); done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

function typeModal(t, done) {
  const nama = inp({ value: t?.jenis || '', maxlength: 40, disabled: Boolean(t) });
  const had = inp({ type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: t?.had_rm ?? '', placeholder: 'Kosong = tiada had' });
  const hadTahunan = inp({ type: 'number', inputmode: 'decimal', min: '0', step: '0.01', value: t?.had_tahunan_rm ?? '', placeholder: 'Kosong = tiada had' });
  const sesi = el('input', { type: 'checkbox', checked: t ? t.guna_sesi_makan : false });
  const resit = el('input', { type: 'checkbox', checked: t ? t.perlu_resit : true });
  const aktif = el('input', { type: 'checkbox', checked: t ? t.aktif : true });
  const err = errBox();
  openModal({
    title: t ? 'Ubah ' + t.jenis : 'Jenis tuntutan baharu',
    body: el('div', { class: 'stack' }, err,
      field('Nama jenis', nama, { required: true, hint: t ? 'Nama tak boleh ditukar (tuntutan lama merujuknya).' : '' }),
      field('Had setiap tuntutan (RM)', had),
      field('Had tahunan setiap staf (RM)', hadTahunan, { hint: 'Contoh: Perubatan RM350 setahun (sistem lama). Dikira ikut tahun tarikh perbelanjaan.' }),
      el('label', { class: 'check' }, sesi, 'Had ikut sesi makan x pax (sesi & kadar di bahagian Sesi makan)'),
      el('label', { class: 'check' }, resit, 'Resit wajib semasa hantar'),
      el('label', { class: 'check' }, aktif, 'Aktif (staf boleh pilih)')),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        try {
          await call('saveClaimType', { jenis: nama.value, had_rm: had.value, had_tahunan_rm: hadTahunan.value, guna_sesi_makan: sesi.checked, perlu_resit: resit.checked, aktif: aktif.checked });
          close(); toast('Jenis disimpan.', 'success'); done();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

// ------------------------------------------------------------------ mula
async function start() {
  try {
    ctx = await bootModule(MODULE, 'ClaimPro');
  } catch {
    return;
  }
  view = el('div', { id: 'view', class: 'stack' });
  const items = [
    { href: '#/', label: 'Tuntutan saya', ikon: 'receipt', match: (h) => h === '#/' || h === '' || h.startsWith('#/c/') || h.startsWith('#/e/') },
    { href: '#/baru', label: 'Baru', ikon: 'plus', match: (h) => h.startsWith('#/baru') },
  ];
  if (isAdmin()) {
    items.push({ href: '#/lulus', label: 'Kelulusan', ikon: 'circle-check', match: (h) => h.startsWith('#/lulus') });
    items.push({ href: '#/laporan', label: 'Laporan', ikon: 'scroll-text', match: (h) => h.startsWith('#/laporan') });
  }
  append(clear(main), view);
  renderModuleNav(main, items);
  main.removeAttribute('aria-busy');
  window.addEventListener('hashchange', route);
  await route();
}

start();
