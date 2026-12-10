// dash.js - dashboard GWR (S-32) ikut sistem lama gwrpss/dashboard: Overview, Job Monitoring, Issue & Risk,
// Performance, Document. Penapis tarikh Mula / Akhir + Refresh untuk semua paparan; muat turun senarai report
// (Excel / PDF) ikut julat tarikh. Manager / superadmin: semua report department; yang lain: report sendiri sahaja.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState } from '/shared/ui/components.js';
import { C, kpi, kpiRow, donut, rankBars, timeline } from '/shared/ui/charts.js';
import { buildXlsx, XLSX_MIME } from '/shared/lib/xlsx.js';
import { downloadBytes } from '/shared/ui/fileviewer.js';
import { newReport, brandHeader, brandFooters, table } from '/shared/lib/pdfreport.js';
import { call, inp, sel, errBox, showErr, hasIssue, openPdf, copyText, openWhatsApp, linkText, statusBadge, STATUS_EN, field, remindModal, pendingInfo } from '/gwr/util.js';

const PAGE = 20;
const STATUS_COLOR = { Draf: C.neutral, 'Menunggu klien': C.warning, Disahkan: C.good, Luput: C.critical, Dibatalkan: '#64748b' };
const CAT = ['#0B4FE6', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#94a3b8'];
const OPEN = ['Draf', 'Menunggu klien', 'Luput'];
const tm = (v) => { const m = /T(\d{2}):(\d{2})/.exec(String(v || '')); if (!m) return ''; const h = Number(m[1]); return `${String(h % 12 || 12).padStart(2, '0')}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`; };
const timeRange = (r) => (r.time_in || r.time_out ? `${tm(r.time_in) || '-'} – ${tm(r.time_out) || '-'}` : '-');
const d = (v) => (v ? formatDate(v) : '-');
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : String(v));

/** Pager ringkas: Sebelum | i / n | Seterusnya. */
function pager(total, page, go) {
  const n = Math.max(1, Math.ceil(total / PAGE));
  if (n <= 1) return null;
  return el('div', { class: 'gw-pager' },
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: page <= 1, onclick: () => go(page - 1) }, icon('chevron-left'), 'Sebelum'),
    el('span', { class: 'caption num' }, `${page} / ${n} · ${total} report`),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: page >= n, onclick: () => go(page + 1) }, 'Seterusnya', icon('chevron-right')));
}

const EXPORT_COLS = [['Report ID', 20], ['Dept', 6], ['Tarikh', 11], ['No. PO', 16], ['No. Quotation', 14], ['No. MOS', 12], ['Klien', 24], ['Projek', 30], ['Lokasi', 24],
  ['Time In', 16], ['Time Out', 16], ['PIC Klien', 18], ['Staf', 20], ['Jawatan', 14], ['Status', 14], ['Shutdown', 12], ['PTW', 6], ['Unresolved Issue', 34], ['Dihantar', 16], ['Disahkan', 16], ['Disahkan Oleh', 18]];
const fmtDtX = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v || '') ? formatDateTime(v) : dash(v));
const exportRow = (r) => [r.report_id, r.dept, d(r.tarikh), dash(r.po_number), dash(r.quotation_number), dash(r.mos_number), dash(r.client_company), dash(r.project_title), dash(r.location),
  fmtDtX(r.time_in), fmtDtX(r.time_out), dash(r.pic_name), dash(r.staff_name), dash(r.staff_position), r.status, r.job_shutdown || 'NO', r.ptw || 'NO',
  hasIssue(r.unresolved_issue) ? r.unresolved_issue : '-', r.submitted_at ? formatDateTime(r.submitted_at) : '-', r.approved_at ? formatDateTime(r.approved_at) : '-', dash(r.client_sign_name)];

/**
 * env: { data (listReports), reload: async () => data, me (nama) }
 * st: keadaan paparan { tab, mula, akhir, q, status, page }
 */
export function renderDashboard(view, env, st) {
  let data = env.data;
  const penuh = !!data.penuh;
  const tabs = [['overview', 'Overview', 'chart-column'], ['jobs', 'Job Monitoring', 'clipboard-check'], ['isu', 'Issue & Risk', 'triangle-alert'],
    ...(penuh ? [['prestasi', 'Performance', 'trending-up']] : []), ['dokumen', 'Document', 'file-text']];
  if (!tabs.some(([k]) => k === st.tab)) st.tab = 'overview';

  const mula = inp({ type: 'date', value: st.mula || '', 'aria-label': 'Tarikh mula' });
  const akhir = inp({ type: 'date', value: st.akhir || '', 'aria-label': 'Tarikh akhir' });
  const host = el('div', { class: 'stack' });
  const tabNav = el('nav', { class: 'tabs', 'aria-label': 'Paparan dashboard' });
  const sub = el('p', { class: 'caption', style: 'margin:2px 0 0' });

  const syncUrl = () => {
    const p = new URLSearchParams();
    if (st.tab !== 'overview') p.set('tab', st.tab);
    if (st.mula) p.set('mula', st.mula);
    if (st.akhir) p.set('akhir', st.akhir);
    if (st.q) p.set('q', st.q);
    if (st.status) p.set('status', st.status);
    const h = '#/' + (p.toString() ? '?' + p : '');
    if (location.hash !== h) history.replaceState(null, '', h);
  };
  const inRange = () => data.laporan.filter((r) => (!st.mula || r.tarikh >= st.mula) && (!st.akhir || r.tarikh <= st.akhir));
  const rangeText = () => (st.mula || st.akhir ? `${st.mula ? d(st.mula) : 'awal'} hingga ${st.akhir ? d(st.akhir) : 'kini'}` : 'Semua tarikh');

  const reload = async () => { data = await env.reload(); draw(); toast('Data dikemas kini.', 'success', 1600); };
  const refreshBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('refresh-cw'), 'Refresh');
  refreshBtn.addEventListener('click', () => busy(refreshBtn, async () => { try { await reload(); } catch (e) { toast(e.message, 'danger'); } }));
  const clearBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, icon('x'), 'Kosongkan');
  clearBtn.addEventListener('click', () => { mula.value = ''; akhir.value = ''; st.mula = ''; st.akhir = ''; st.page = 1; draw(); });
  const onDate = () => {
    if (mula.value && akhir.value && akhir.value < mula.value) { toast('Tarikh akhir mesti selepas tarikh mula.', 'warning'); return; }
    st.mula = mula.value; st.akhir = akhir.value; st.page = 1; draw();
  };
  mula.addEventListener('change', onDate);
  akhir.addEventListener('change', onDate);
  const xlsBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('file-spreadsheet'), 'Excel');
  const pdfBtn = el('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, icon('download'), 'PDF');
  xlsBtn.addEventListener('click', () => {
    const rows = inRange();
    if (!rows.length) { toast('Tiada report dalam julat tarikh ini.', 'warning'); return; }
    const bytes = buildXlsx([{ name: 'Senarai GWR', columns: EXPORT_COLS.map(([header, width]) => ({ header, width })), rows: rows.map(exportRow) }]);
    downloadBytes(bytes, XLSX_MIME, `Senarai_GWR_${st.mula || 'awal'}_${st.akhir || todayIso()}.xlsx`);
    toast(`${rows.length} report dimuat turun (Excel).`, 'success');
  });
  pdfBtn.addEventListener('click', () => busy(pdfBtn, async () => {
    const rows = inRange();
    if (!rows.length) { toast('Tiada report dalam julat tarikh ini.', 'warning'); return; }
    try {
      const { doc, logo } = await newReport({ orientation: 'landscape' });
      const n = (f) => rows.filter(f).length;
      const y = brandHeader(doc, logo, { title: 'Senarai Ground Work Report', x: 8, lines: [
        `Julat: ${rangeText()} · ${penuh ? 'Department ' + data.depts.join(' & ') : 'Report ' + (env.me || 'saya')} · Dijana ${formatDate(todayIso())}`,
        `${rows.length} report: ${n((r) => r.status === 'Disahkan')} disahkan, ${n((r) => r.status === 'Menunggu klien' || r.status === 'Luput')} menunggu klien, ${n((r) => r.status === 'Draf')} draf, ${n((r) => hasIssue(r.unresolved_issue))} ada isu`] });
      table(doc, {
        startY: y, margin: { left: 8, right: 8 },
        head: [['Report ID', 'Tarikh', 'No. PO', 'Klien / Projek', 'Lokasi', 'Masa', 'Staf', 'Status', 'Isu']],
        body: rows.map((r) => [r.report_id, d(r.tarikh), dash(r.po_number), `${dash(r.client_company)}\n${r.project_title || ''}`, dash(r.location), timeRange(r),
          `${dash(r.staff_name)}${r.staff_position ? '\n' + r.staff_position : ''}`, r.status, hasIssue(r.unresolved_issue) ? r.unresolved_issue : '-']),
        styles: { fontSize: 7.2, cellPadding: 1.6, overflow: 'linebreak' }, headStyles: { fontSize: 7.5 },
        columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 18 }, 2: { cellWidth: 24 }, 3: { cellWidth: 52 }, 4: { cellWidth: 36 }, 5: { cellWidth: 26 }, 6: { cellWidth: 30 }, 7: { cellWidth: 20 } },
      });
      brandFooters(doc, 'Senarai Ground Work Report');
      doc.save(`Senarai_GWR_${st.mula || 'awal'}_${st.akhir || todayIso()}.pdf`);
    } catch (e) { toast(e.message, 'danger'); }
  }));

  function draw() {
    syncUrl();
    clear(tabNav).append(...tabs.map(([k, t, ic]) => el('button', { type: 'button', 'aria-selected': String(k === st.tab), onclick: () => { st.tab = k; st.page = 1; draw(); } }, icon(ic), t)));
    const rows = inRange();
    sub.textContent = `${penuh ? 'Semua report ' + data.depts.join(' & ') : 'Report anda sahaja'} · ${rangeText()} · ${rows.length} report`;
    clear(host);
    if (st.tab === 'overview') overview(rows);
    else if (st.tab === 'jobs') jobs(rows);
    else if (st.tab === 'isu') issues(rows);
    else if (st.tab === 'prestasi') performance(rows);
    else documents(rows);
  }

  // ---------------------------------------------------------------- Overview
  function overview(rows) {
    const n = (f) => rows.filter(f).length;
    const cnt = Object.fromEntries(Object.keys(STATUS_COLOR).map((s) => [s, n((r) => r.status === s)]));
    const end = st.akhir || todayIso();
    const days = [];
    for (let i = 9; i >= 0; i--) { const t = new Date(end + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - i); days.push(t.toISOString().slice(0, 10)); }
    const per = days.map((x) => n((r) => r.tarikh === x));
    append(host,
      kpiRow(
        kpi('Total reports', rows.length, { sub: rangeText() }),
        kpi('Completed jobs', cnt.Disahkan, { tone: 'good', sub: 'Client signed' }),
        kpi('Pending approval', cnt['Menunggu klien'] + cnt.Luput, { tone: 'warn', sub: cnt.Luput ? `${cnt.Luput} pautan luput` : 'Menunggu klien' }),
        kpi('Unresolved issues', n((r) => hasIssue(r.unresolved_issue)), { tone: 'bad', sub: 'Perlu tindakan' })),
      el('div', { class: 'gw-dash2' },
        donut({ title: 'Jobs by status', centre: 'report', segs: Object.keys(STATUS_COLOR).filter((s) => s !== 'Dibatalkan' || cnt[s]).map((s) => ({ label: `${s} (${STATUS_EN[s]})`, n: cnt[s], color: STATUS_COLOR[s] })) }),
        timeline({ title: 'Report submissions (10 hari terakhir)', short: (v) => (Number.isInteger(v) ? String(v) : ''), labels: days.map((x) => x.slice(8, 10) + '/' + x.slice(5, 7)), series: [{ name: 'Report', values: per, color: C.blue, area: true }], empty: 'Tiada report dalam 10 hari ini.' })),
      el('section', { class: 'card stack' },
        el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Recent reports'), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { st.tab = 'jobs'; draw(); } }, 'Lihat semua', icon('chevron-right'))),
        rows.length ? reportTable(rows.slice(0, 6), true) : emptyState('scroll-text', 'Tiada report dalam julat ini.')));
  }

  // ---------------------------------------------------------------- Job Monitoring
  function reportTable(list, compact) {
    return el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table gw-table' },
      el('thead', null, el('tr', null, (compact ? ['Report ID / PO', 'Tarikh', 'Klien / Projek', 'Staf', 'Status'] : ['Report ID / PO', 'Tarikh', 'Klien / Projek', 'Lokasi', 'Masa (In – Out)', 'Staf in-charge', 'Status']).map((x) => el('th', { scope: 'col' }, x)))),
      el('tbody', null, list.map((r) => {
        const tr = el('tr', { class: 'gw-click', tabindex: '0', 'aria-label': `Buka ${r.report_id}` },
          el('td', { 'data-label': 'Report ID / PO' }, el('strong', null, r.po_number || '-'), el('div', { class: 'caption num' }, r.report_id)),
          el('td', { 'data-label': 'Tarikh', class: 'num' }, d(r.tarikh)),
          el('td', { 'data-label': 'Klien / Projek' }, el('div', null, r.client_company || '-'), el('div', { class: 'caption gw-clip' }, r.project_title || '')),
          compact ? null : el('td', { 'data-label': 'Lokasi' }, el('span', { class: 'gw-clip' }, r.location || '-')),
          compact ? null : el('td', { 'data-label': 'Masa', class: 'num' }, timeRange(r)),
          el('td', { 'data-label': 'Staf' }, el('div', null, r.staff_name || '-'), r.staff_position ? el('div', { class: 'caption' }, r.staff_position) : null),
          el('td', { 'data-label': 'Status' }, statusBadge(r.status), r.job_shutdown && r.job_shutdown !== 'NO' ? el('div', null, badge(r.job_shutdown.replace('YES', 'SHUTDOWN'), 'danger')) : null));
        const go = () => { location.hash = '#/r/' + encodeURIComponent(r.report_id); };
        tr.addEventListener('click', (e) => { if (!e.target.closest('a,button')) go(); });
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        return tr;
      }))));
  }

  function jobs(rows) {
    const q = inp({ type: 'search', placeholder: 'Cari Report ID, PO, klien, lokasi, staf', value: st.q || '', 'aria-label': 'Cari report' });
    const s = sel([['', 'Semua status'], ['buka', 'Belum selesai (Draf / Pending / Luput)'], ...Object.keys(STATUS_COLOR).map((x) => [x, `${x} (${STATUS_EN[x]})`])], st.status || '');
    s.setAttribute('aria-label', 'Status');
    const out = el('div');
    const filt = () => {
      const t = (st.q || '').toLowerCase();
      return rows.filter((r) => (!st.status || (st.status === 'buka' ? OPEN.includes(r.status) : r.status === st.status))
        && (!t || `${r.report_id} ${r.po_number} ${r.client_company} ${r.project_title} ${r.location} ${r.staff_name}`.toLowerCase().includes(t)));
    };
    const render = () => {
      const list = filt();
      const page = Math.min(st.page || 1, Math.max(1, Math.ceil(list.length / PAGE)));
      clear(out).append(list.length ? el('div', { class: 'stack' }, reportTable(list.slice((page - 1) * PAGE, page * PAGE)), pager(list.length, page, (p) => { st.page = p; render(); out.scrollIntoView({ block: 'start' }); }) || '') : emptyState('search', 'Tiada report sepadan.'));
      syncUrl();
    };
    q.addEventListener('input', () => { st.q = q.value.trim(); st.page = 1; render(); });
    s.addEventListener('change', () => { st.status = s.value; st.page = 1; render(); });
    append(host, el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Job monitoring'), el('div', { class: 'gw-filters' }, q, s), out));
    render();
  }

  // ---------------------------------------------------------------- Issue & Risk
  function issues(rows) {
    const list = rows.filter((r) => hasIssue(r.unresolved_issue));
    append(host, el('section', { class: 'card stack' },
      el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Unresolved issues log'), badge(`${list.length} isu`, list.length ? 'danger' : 'success')),
      list.length ? el('div', { class: 'gw-issues' }, list.map((r) => el('article', { class: 'gw-issue' },
        el('div', { class: 'row-between' },
          el('div', { style: 'min-width:0' }, el('a', { href: '#/r/' + encodeURIComponent(r.report_id) }, el('strong', null, r.po_number || r.report_id)),
            el('div', { class: 'caption' }, `${r.client_company || '-'} · ${d(r.tarikh)} · ${r.staff_name || '-'}`)),
          statusBadge(r.status)),
        el('div', { class: 'gw-issue-t' }, icon('triangle-alert'), el('span', null, r.unresolved_issue)),
        el('div', { class: 'caption' }, icon('map-pin'), ' ', r.location || '-')))) : emptyState('circle-check', 'Tiada isu tertunggak dalam julat ini.')));
  }

  // ---------------------------------------------------------------- Performance (manager / superadmin)
  function performance(rows) {
    const by = {};
    rows.forEach((r) => {
      const k = r.staff_name || '(tiada nama)';
      const o = (by[k] = by[k] || { n: 0, ok: 0, last: '', pos: '' });
      o.n++; if (r.status === 'Disahkan') o.ok++;
      if (r.tarikh > o.last) { o.last = r.tarikh; o.pos = r.staff_position || o.pos; }
    });
    const staff = Object.entries(by).sort((a, b) => b[1].ok - a[1].ok || b[1].n - a[1].n);
    const cl = {};
    rows.forEach((r) => { const k = r.client_company || '(tiada klien)'; cl[k] = (cl[k] || 0) + 1; });
    const clients = Object.entries(cl).sort((a, b) => b[1] - a[1]);
    const top = clients.slice(0, 5);
    const rest = clients.slice(5).reduce((n, [, v]) => n + v, 0);
    append(host,
      el('div', { class: 'gw-dash2' },
        rankBars({ title: 'Jobs completed by staff', max: 10, empty: 'Tiada data.', rows: staff.map(([k, v]) => ({ label: k, n: v.ok, sub: `${v.n} report` })) }),
        donut({ title: 'Top clients distribution', centre: 'report', segs: [...top.map(([k, v], i) => ({ label: k, n: v, color: CAT[i] })), ...(rest ? [{ label: `Lain-lain (${clients.length - 5})`, n: rest, color: CAT[5] }] : [])] })),
      el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Staff workload summary'),
        staff.length ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table gw-table' },
          el('thead', null, el('tr', null, ['Nama staf', 'Jawatan', 'Jumlah job', 'Disahkan', 'Job terkini'].map((x) => el('th', { scope: 'col' }, x)))),
          el('tbody', null, staff.map(([k, v]) => el('tr', null,
            el('td', { 'data-label': 'Nama staf' }, el('strong', null, k)), el('td', { 'data-label': 'Jawatan' }, v.pos || '-'),
            el('td', { 'data-label': 'Jumlah job', class: 'num' }, String(v.n)), el('td', { 'data-label': 'Disahkan', class: 'num' }, String(v.ok)),
            el('td', { 'data-label': 'Job terkini', class: 'num' }, d(v.last))))))) : emptyState('users', 'Tiada data.')));
  }

  // ---------------------------------------------------------------- Document & approval tracking
  function documents(rows) {
    const out = el('div');
    const q = inp({ type: 'search', placeholder: 'Cari Report ID, PO, klien', value: st.q || '', 'aria-label': 'Cari dokumen' });
    const filt = () => { const t = (st.q || '').toLowerCase(); return rows.filter((r) => !t || `${r.report_id} ${r.po_number} ${r.client_company} ${r.staff_name}`.toLowerCase().includes(t)); };
    const render = () => {
      const list = filt();
      const page = Math.min(st.page || 1, Math.max(1, Math.ceil(list.length / PAGE)));
      clear(out).append(list.length ? el('div', { class: 'stack' }, el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table gw-table gw-doc' },
        el('thead', null, el('tr', null, ['Report info', 'PIC klien', 'Draft PDF', 'Approval status', 'Final PDF', 'Tindakan'].map((x) => el('th', { scope: 'col' }, x)))),
        el('tbody', null, list.slice((page - 1) * PAGE, page * PAGE).map(docRow)))),
      pager(list.length, page, (p) => { st.page = p; render(); out.scrollIntoView({ block: 'start' }); }) || '') : emptyState('file-text', 'Tiada dokumen.'));
      syncUrl();
    };
    q.addEventListener('input', () => { st.q = q.value.trim(); st.page = 1; render(); });
    append(host, el('section', { class: 'card stack' }, el('h3', { style: 'margin:0' }, 'Document & approval tracking'), q, out));
    render();
  }

  function docRow(r) {
    const label = `${r.po_number || r.report_id} | ${d(r.tarikh)}`;
    const pending = r.status === 'Menunggu klien';
    const copyBtn = r.ada_pautan ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
      try { const l = await call('getLink', { report_id: r.report_id }); await copyText(l.pautan, 'Link kelulusan disalin.'); } catch (er) { toast(er.message, 'danger'); }
    }) }, icon('copy'), 'Salin link approval') : null;
    const waBtn = pending && r.ada_pautan ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'WhatsApp pautan kepada klien', onclick: (e) => busy(e.currentTarget, async () => {
      try { const l = await call('getLink', { report_id: r.report_id }); openWhatsApp(l.telefon || r.telefon_klien, linkText(label, l.pautan)); } catch (er) { toast(er.message, 'danger'); }
    }) }, icon('share'), 'Hantar link WA') : null;
    const remindBtn = pending && r.ada_pautan ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => remindModal(r, async () => { data = await env.reload(); draw(); }) }, icon('bell'), 'Ingatkan klien') : null;
    const mailBtn = r.status === 'Disahkan' && r.ada_final && (penuh || r.milik_saya) ? el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => emailModal(r) }, icon('file-text'), 'Emel') : null;
    const delBtn = r.boleh_padam ? el('button', { class: 'btn btn-ghost btn-sm gw-danger', type: 'button', onclick: () => deleteModal(r, async () => { data = await env.reload(); draw(); }) }, icon('x'), 'Padam') : null;
    return el('tr', null,
      el('td', { 'data-label': 'Report info' }, el('a', { href: '#/r/' + encodeURIComponent(r.report_id) }, el('strong', null, r.po_number || '-')), el('div', { class: 'caption num' }, `${r.report_id} · ${d(r.tarikh)}`), el('div', { class: 'caption' }, r.client_company || '')),
      el('td', { 'data-label': 'PIC klien' }, el('div', null, r.client_sign_name || r.pic_name || '-'), r.telefon_klien ? el('div', { class: 'caption num' }, r.telefon_klien) : null),
      el('td', { 'data-label': 'Draft PDF' }, r.ada_draf ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => openPdf({ report_id: r.report_id, jenis: 'draf' }, `Draf · ${label}`)) }, icon('eye'), 'View draft') : el('span', { class: 'caption' }, 'Belum dihantar')),
      el('td', { 'data-label': 'Approval status' }, r.status === 'Disahkan' ? badge('Client signed', 'success') : pending ? badge('Pending sign', 'warning') : statusBadge(r.status),
        r.approved_at ? el('div', { class: 'caption' }, formatDateTime(r.approved_at)) : null, pending ? pendingInfo(r) : null, copyBtn),
      el('td', { 'data-label': 'Final PDF' }, r.ada_final ? el('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => openPdf({ report_id: r.report_id, jenis: 'final' }, `Final · ${label}`)) }, icon('eye'), 'View final') : el('span', { class: 'caption' }, '-')),
      el('td', { 'data-label': 'Tindakan' }, el('div', { class: 'gw-acts' }, remindBtn, waBtn, mailBtn, delBtn, !remindBtn && !waBtn && !mailBtn && !delBtn ? el('span', { class: 'caption' }, '-') : null)));
  }

  append(clear(view),
    el('div', { class: 'row-between' },
      el('div', null, el('h2', { style: 'margin:0' }, 'GWR Dashboard'), sub),
      el('a', { class: 'btn', href: '#/baru' }, icon('plus'), 'Report baru')),
    el('div', { class: 'gw-toolbar' },
      el('div', { class: 'gw-dates' }, field('Mula', mula), field('Akhir', akhir), clearBtn),
      el('div', { class: 'gw-tools' }, refreshBtn, xlsBtn, pdfBtn)),
    tabNav, host);
  draw();
}

/** Padam report (soft delete). Draf sendiri: sebab pilihan. Selainnya (manager / superadmin): sebab wajib. */
export function deleteModal(r, after) {
  const why = el('textarea', { class: 'input', rows: 3, maxlength: 300, placeholder: r.status === 'Draf' ? 'Pilihan: contoh PO salah, buat semula' : 'Wajib: contoh PO salah, report dibuat semula' });
  const err = errBox();
  openModal({
    title: `Padam ${r.po_number || r.report_id}`,
    body: el('div', { class: 'stack' }, err,
      el('p', { style: 'margin:0' }, `${r.report_id} · ${r.client_company || '-'} · status `, el('strong', null, r.status), '.'),
      el('p', { class: 'caption', style: 'margin:0' }, r.status === 'Draf' ? 'Draf hilang dari senarai. Rekod disimpan dalam sistem untuk audit.' : 'Report hilang dari senarai dan pautan klien mati. Rekod & fail disimpan untuk audit. Buat report baru jika perlu.'),
      field(r.status === 'Draf' ? 'Sebab (pilihan)' : 'Sebab (wajib)', why, { required: r.status !== 'Draf' })),
    actions: [{ label: 'Batal', class: 'btn-secondary' }, { label: 'Padam report', class: 'btn-danger', onClick: ({ close, button }) => busy(button, async () => {
      try { await call('deleteReport', { report_id: r.report_id, sebab: why.value }); close(); toast(`${r.report_id} dipadam.`, 'success'); await after(); } catch (e) { showErr(err, e); }
    }) }],
  });
}

/** Hantar semula PDF final: semua (klien + staf + cc) atau satu emel. */
export function emailModal(r) {
  const to = inp({ type: 'email', maxlength: 120, placeholder: 'Kosongkan untuk hantar semula ke klien, staf & cc' });
  const err = errBox();
  openModal({
    title: 'Emel PDF final',
    body: el('div', { class: 'stack' }, err,
      el('p', { style: 'margin:0' }, `${r.po_number || r.report_id} · ${r.client_company || '-'}`),
      field('Hantar ke emel', to, { hint: 'Kosong = klien, staf dan emel cc department.' })),
    actions: [{ label: 'Batal', class: 'btn-secondary' }, { label: 'Hantar', onClick: ({ close, button }) => busy(button, async () => {
      try { const res = await call('resendEmail', { report_id: r.report_id, emel: to.value.trim() }); close(); toast(`PDF final dihantar (${res.dihantar}).`, 'success'); } catch (e) { showErr(err, e); }
    }) }],
  });
}
