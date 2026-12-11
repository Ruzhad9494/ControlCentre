// GWR - Ground Work Report OMP + PSS (F-30 hingga F-34; AFD S-30 hingga S-33; IPD 2F.1).
// Ikut GWR v4.2 lama (gwrpss index.html borang + pratonton, dashboard/): semua role staf boleh isi & hantar report,
// pratonton A4 langsung, Cari Maklumat Draf & Pending, tandatangan lukis / upload (latar dibuang), barisan offline,
// pautan klien + Salin Link + WhatsApp, dashboard 5 tab (Overview, Job Monitoring, Issue & Risk, Performance, Document).
// PDF draf/final dijana di SERVER. Manager / superadmin nampak semua report department; yang lain report sendiri.
import '/shared/lib/host.js';   // alamat pages.dev -> portal.voltake.com (mesti pertama)
import { bootModule } from '/shared/lib/page.js';
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime } from '/shared/lib/format.js';
import { icon, toast, confirmDialog, busy, badge, renderModuleNav, renderHeader, registerSW } from '/shared/ui/components.js';
import * as outbox from '/gwr/outbox.js';
import { call, callQuiet, blobUrl, openPdf, linkModal, statusBadge, copyText, openWhatsApp, linkText, remindModal, pendingInfo } from '/gwr/util.js';
import { renderForm } from '/gwr/form.js';
import { renderDashboard, deleteModal, emailModal } from '/gwr/dash.js';

const MODULE = 'gwr';
const CACHE_KEY = 'vp-gwr-ctx';
const main = document.getElementById('main');
let ctx;
let view;
let list = null;
let online = true;
const outboxBar = document.createElement('div');

const LEVELS = ['manager', 'supervisor', 'engineer', 'chargeman', 'technician'];
const level = () => (ctx.superadmin ? 'manager' : LEVELS.find((l) => ctx.roles.includes(l)) || '');
const fmtDt = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v || '') ? formatDateTime(v) : v || '-');

// ------------------------------------------------------------------ outbox (S-31)
async function drawOutbox() {
  let jobs = [];
  try { jobs = await outbox.all(); } catch { /* storan disekat */ }
  clear(outboxBar);
  outboxBar.className = jobs.length ? 'gw-outbox' : '';
  if (!jobs.length) return;
  const fail = jobs.filter((j) => j.status === 'gagal');
  // append() dari escape.js langkau null (Element.append native tulis teks "null")
  append(outboxBar,
    el('div', { class: 'row-between' }, el('strong', null, icon('wifi-off'), ` ${jobs.length} report menunggu dihantar`),
      el('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => sendOutbox(true)) }, icon('refresh-cw'), 'Hantar sekarang')),
    el('p', { class: 'caption', style: 'margin:4px 0' }, 'Selamat walaupun telefon ditutup. Dihantar sendiri bila internet pulih dan app dibuka.'),
    el('ul', { class: 'file-list' }, jobs.map((j) => el('li', null,
      el('span', { class: 'grow' }, `${j.type === 'submit' ? 'Hantar' : 'Draf'} · ${j.label}`, j.error ? el('div', { class: 'caption', style: 'color:var(--danger)' }, j.error) : null),
      badge(j.status === 'gagal' ? 'Gagal' : j.status === 'sending' ? 'Menghantar' : 'Menunggu', j.status === 'gagal' ? 'danger' : 'warning'),
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Buang ' + j.label, onclick: async () => { if (await confirmDialog('Buang dari barisan?', 'Report ini belum dihantar. Data akan hilang dari telefon ini.', { danger: true, okLabel: 'Buang' })) { await outbox.del(j.id); drawOutbox(); } } }, icon('x'))))),
    fail.length ? el('p', { class: 'caption', style: 'margin:4px 0 0' }, 'Gagal: betulkan masalah (contoh report sudah disahkan / tiada akses) atau buang dari barisan.') : null);
}

const progress = el('div', { class: 'gw-progress', hidden: true });
async function sendOutbox(manual) {
  await outbox.flush(callQuiet, {
    manual,
    onProgress: (t) => { progress.hidden = !t; clear(progress).append(t); },
    onChange: drawOutbox,
    onDone: (job, res) => {
      list = null;
      if (job.type === 'submit' && res.pautan) { toast(`${res.report_id} dihantar.`, 'success'); linkModal(res, job.label, job.phone); }
      else toast(`${res.report_id || job.label}: draf disimpan.`, 'success');
    },
  });
  await drawOutbox();
}

// ------------------------------------------------------------------ router
async function route() {
  const h = location.hash || '#/';
  clear(view);
  document.body.classList.toggle('gw-wide', h.startsWith('#/baru') || h.startsWith('#/ubah/'));
  window.scrollTo(0, 0);
  try {
    if (h.startsWith('#/baru')) await openForm(null);
    else if (h.startsWith('#/ubah/')) await openForm(decodeURIComponent(h.slice(7)));
    else if (h.startsWith('#/r/')) await renderDetail(decodeURIComponent(h.slice(4)));
    else await renderList(new URLSearchParams(h.split('?')[1] || ''));
  } catch (e) {
    if (e.status !== 401) append(clear(view), el('div', { class: 'alert alert-danger' }, e.status === 0 ? 'Tiada sambungan. Report baru boleh diisi dan dihantar bila online.' : e.message));
  }
}

async function loadList() {
  list = await call('listReports');
  ctx.depts = list.depts;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ me: ctx.me, roles: ctx.roles, superadmin: ctx.superadmin, depts: list.depts })); } catch { /* abaikan */ }
  return list;
}

async function openForm(id) {
  if (!list && online) { try { await loadList(); } catch { /* guna cache */ } }
  await renderForm(view, id, {
    ctx, level, online, depts: list?.depts || ctx.depts || [],
    sendOutbox, drawOutbox, onDone: () => { list = null; },
  });
}

// ------------------------------------------------------------------ S-32 dashboard
async function renderList(params) {
  if (!online) { append(view, el('div', { class: 'alert alert-warning' }, 'Mod luar talian. Dashboard perlukan internet. Anda masih boleh isi report baru.'), el('a', { class: 'btn', href: '#/baru' }, icon('plus'), 'Report baru')); return; }
  if (!list) await loadList();
  renderDashboard(view, { data: list, reload: loadList, me: ctx.me?.staff?.nama }, {
    tab: params.get('tab') || 'overview', mula: params.get('mula') || '', akhir: params.get('akhir') || '',
    q: params.get('q') || '', status: params.get('status') || '', page: 1,
  });
}

// ------------------------------------------------------------------ S-33 butiran
async function renderDetail(id) {
  const r = await call('getReport', { report_id: id });
  const kv = (k, v) => [el('dt', null, k), el('dd', null, v === null || v === undefined || v === '' ? '-' : v)];
  const label = `${r.po_number || r.report_id} | ${r.tarikh ? formatDate(r.tarikh) : ''}`;
  const phone = r.sign_client_phone || r.pic_phone;
  const imgs = el('div', { class: 'gw-thumbs' });
  const loadImgs = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('camera'), `Papar ${r.gambar.length} gambar`);
  loadImgs.addEventListener('click', () => busy(loadImgs, async () => {
    clear(imgs);
    for (const g of r.gambar) {
      try { const f = await blobUrl({ report_id: id, jenis: 'gambar', index: g.index }); imgs.append(el('figure', null, el('img', { src: f.url, alt: g.desc || 'Gambar ' + (g.index + 1) }), el('figcaption', null, g.desc))); } catch { /* abaikan */ }
    }
    loadImgs.hidden = true;
  }));
  const getLink = async () => call('getLink', { report_id: id });
  const after = async () => { list = null; location.hash = '#/?tab=dokumen'; };
  append(view,
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: '#/' }, icon('arrow-left'), 'Dashboard')),
    el('div', { class: 'row-between' }, el('h2', { style: 'margin:0' }, r.po_number || r.report_id), el('div', { class: 'chips' }, statusBadge(r.status), badge(r.dept, 'info'))),
    r.status === 'Luput' ? el('div', { class: 'alert alert-warning' }, 'Pautan klien telah luput atau dari sistem lama. Tekan "Jana pautan baharu" untuk hantar semula kepada klien.') : null,
    el('section', { class: 'card stack' },
      el('dl', { class: 'kv' },
        ...kv('Report ID', r.report_id), ...kv('Tarikh', r.tarikh ? formatDate(r.tarikh) : ''), ...kv('No. PO', r.po_number), ...kv('Quotation / MOS', [r.quotation_number, r.mos_number].filter(Boolean).join(' / ')),
        ...kv('Klien', r.client_company), ...kv('Projek', r.project_title), ...kv('Lokasi', r.location), ...kv('PIC klien', [r.pic_name, r.pic_phone].filter(Boolean).join(' · ')),
        ...kv('Time in / out', `${fmtDt(r.time_in)} → ${fmtDt(r.time_out)}`), ...kv('PTW', r.ptw || 'NO'), ...kv('Job shutdown', r.job_shutdown || 'NO'),
        ...kv('PIC staf', r.staff_name ? `${r.staff_name} (${r.staff_position || '-'})` : ''), ...kv('Emel staf', r.staff_email), ...kv('Dihantar', r.submitted_at ? formatDateTime(r.submitted_at) : ''),
        ...kv('Pautan luput', r.status === 'Menunggu klien' && r.pautan_luput ? formatDateTime(r.pautan_luput) : ''),
        ...(r.status === 'Menunggu klien' ? kv('Menunggu klien', pendingInfo(r)) : []), ...(r.emel_pic_klien ? kv('Emel PIC klien', r.emel_pic_klien) : []),
        ...kv('Disahkan oleh', r.client_sign_name ? `${r.client_sign_name} (${r.client_sign_position}) · ${formatDateTime(r.approved_at)}` : '')),
      el('div', { class: 'row' },
        r.ada_draf ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => openPdf({ report_id: id, jenis: 'draf' }, `Draf · ${label}`)) }, icon('eye'), 'Lihat PDF draf') : null,
        r.ada_final ? el('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => openPdf({ report_id: id, jenis: 'final' }, `Final · ${label}`)) }, icon('eye'), 'Lihat PDF final') : null,
        r.ada_pautan ? el('button', { class: 'btn btn-sm', type: 'button', onclick: () => remindModal(r, () => { list = null; route(); }) }, icon('bell'), 'Ingatkan klien') : null,
        r.boleh_ubah ? el('a', { class: 'btn btn-secondary btn-sm', href: '#/ubah/' + encodeURIComponent(id) }, icon('pencil'), r.status === 'Draf' ? 'Sambung isi' : 'Ubah (pautan lama mati)') : null,
        r.ada_pautan ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => { try { const l = await getLink(); await copyText(l.pautan, 'Link kelulusan disalin.'); } catch (er) { toast(er.message, 'danger'); } }) }, icon('copy'), 'Salin link') : null,
        r.ada_pautan ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => { try { const l = await getLink(); openWhatsApp(phone, linkText(label, l.pautan)); } catch (er) { toast(er.message, 'danger'); } }) }, icon('share'), 'Hantar link WA') : null,
        r.boleh_pautan ? el('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          if (r.ada_pautan && !(await confirmDialog('Jana pautan baharu?', 'Pautan sedia ada akan mati. Guna "Salin link" jika klien belum terima.', { okLabel: 'Jana baharu' }))) return;
          try { const res = await call('regenerateLink', { report_id: id }); linkModal(res, label, phone); } catch (er) { toast(er.message, 'danger'); }
        }) }, icon('refresh-cw'), 'Jana pautan baharu') : null,
        r.boleh_emel ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => emailModal(r) }, icon('file-text'), 'Emel PDF final') : null,
        r.boleh_padam ? el('button', { class: 'btn btn-ghost btn-sm gw-danger', type: 'button', onclick: () => deleteModal(r, after) }, icon('x'), 'Padam') : null),
      !r.boleh_padam && r.status !== 'Draf' ? el('p', { class: 'caption', style: 'margin:0' }, 'Report silap? Hubungi manager / superadmin untuk padam, kemudian buat report baru.') : null),
    el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Job description'),
      r.job_items.length ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table gw-table' },
        el('thead', null, el('tr', null, ['Kerja', 'Remark'].map((x) => el('th', { scope: 'col' }, x)))),
        el('tbody', null, r.job_items.map((j) => el('tr', null, el('td', { 'data-label': 'Kerja' }, j.shutdown ? badge('SHUTDOWN' + (j.voltage ? ' ' + j.voltage : ''), 'danger') : null, ' ', j.desc), el('td', { 'data-label': 'Remark' }, j.remark || '-')))))) : el('p', { class: 'muted', style: 'margin:0' }, '-'),
      el('h3', { style: 'margin:8px 0 0' }, 'Unresolved issue & action'), el('p', { style: 'margin:0;white-space:pre-wrap' }, r.unresolved_issue || '-'),
      el('h3', { style: 'margin:8px 0 0' }, 'Manpower'), el('p', { style: 'margin:0;white-space:pre-wrap' }, r.manpower_items.map((m) => `${m.role || '-'} | ${m.count || '-'} pax | ${m.names || '-'}`).join('\n') || '-')),
    r.gambar.length ? el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Gambar'), loadImgs, imgs) : null);
}

// ------------------------------------------------------------------ mula (dengan mod luar talian)
async function start() {
  try {
    const c = await bootModule(MODULE, 'GWR');
    let old = null;
    try { old = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { /* tiada */ }
    ctx = { ...c, depts: old && old.me?.email === c.me?.email ? old.depts : undefined };
  } catch (e) {
    if (e.status !== 0) return;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { /* tiada */ }
    if (!cached) { append(clear(main), el('div', { class: 'alert alert-warning' }, 'Tiada sambungan. Buka GWR sekali semasa online supaya boleh digunakan di site tanpa line.')); main.removeAttribute('aria-busy'); return; }
    ctx = cached;
    online = false;
    renderHeader(cached.me, 'GWR (luar talian)');
    registerSW();
  }
  view = el('div', { id: 'view', class: 'stack' });
  append(clear(main), progress, outboxBar, view);
  renderModuleNav(main, [
    { href: '#/', label: 'Dashboard', ikon: 'chart-column', match: (h) => !h.startsWith('#/baru') && !h.startsWith('#/ubah/') },
    { href: '#/baru', label: 'Report baru', ikon: 'plus', match: (h) => h.startsWith('#/baru') || h.startsWith('#/ubah/') },
  ]);
  main.removeAttribute('aria-busy');
  if (!(await outbox.available())) outboxBar.append(el('div', { class: 'alert alert-warning' }, 'Peranti ini menyekat simpanan tempatan. Barisan offline tidak aktif: jangan tutup app sebelum mesej berjaya.'));
  window.addEventListener('hashchange', route);
  window.addEventListener('online', () => { online = true; sendOutbox(false); });
  await drawOutbox();
  await route();
  if (navigator.onLine) sendOutbox(false);
}

start();
