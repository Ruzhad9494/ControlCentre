// form.js - borang GWR (S-30) gaya sistem lama gwrpss: panel borang bertingkat di kiri, pratonton A4 langsung di kanan
// (telefon: tukar Borang / Pratonton). Cari Maklumat Draf & Pending, tandatangan Lukis terus / Upload gambar (latar
// putih dibuang sendiri), PIC staf (nama, jawatan, emel penerima PDF final), gambar wajib minimum 1 bila hantar.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, confirmDialog, busy, emptyState } from '/shared/ui/components.js';
import { prepareFile } from '/shared/lib/fileprep.js';
import { signaturePad, signatureFromImage } from '/shared/lib/signature.js';
import * as outbox from '/gwr/outbox.js';
import { previewHost } from '/gwr/preview.js';
import { call, field, inp, sel, errBox, showErr, blobUrl, copyText, statusBadge } from '/gwr/util.js';

const MANPOWER_ROLES = ['Technician', 'Engineer', 'Chargeman', 'Supervisor'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

function rowsEditor(rows, makeRow, addLabel, onChange) {
  const host = el('div', { class: 'gw-rows' });
  const items = [];
  const add = (data) => {
    const it = makeRow(data || {}, () => { items.splice(items.indexOf(it), 1); it.node.remove(); renumber(); onChange(); }, items.length + 1);
    items.push(it); host.append(it.node); renumber();
  };
  const renumber = () => items.forEach((it, i) => { const n = it.node.querySelector('.gw-rn'); if (n) n.textContent = String(i + 1); });
  (rows.length ? rows : [{}]).forEach(add);
  return {
    node: el('div', { class: 'stack' }, host, el('div', null, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => { add(); onChange(); } }, icon('plus'), addLabel))),
    value: () => items.map((i) => i.value()).filter(Boolean),
  };
}

function jobRow(j, remove) {
  const desc = el('textarea', { class: 'input', rows: 3, maxlength: 2000, placeholder: 'Kerja yang dibuat', 'aria-label': 'Job description' }); desc.value = j.desc || '';
  const remark = inp({ maxlength: 500, placeholder: 'Remark (cth: Siap / Done)', value: j.remark || '', 'aria-label': 'Remark' });
  const sd = el('input', { type: 'checkbox', checked: !!j.shutdown });
  const volt = sel([['', 'Voltan'], ['LV', 'LV'], ['MV', 'MV']], j.voltage || '');
  volt.setAttribute('aria-label', 'Voltan shutdown');
  volt.disabled = !sd.checked;
  sd.addEventListener('change', () => { volt.disabled = !sd.checked; });
  return {
    node: el('div', { class: 'gw-item' },
      el('div', { class: 'gw-item-h' }, el('span', null, 'Kerja #', el('span', { class: 'gw-rn' }, '1')),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Buang baris kerja', onclick: remove }, icon('x'))),
      desc, remark,
      el('div', { class: 'gw-sd' }, el('label', { class: 'check' }, sd, 'Job shutdown'), volt)),
    value: () => (desc.value.trim() || remark.value.trim() ? { desc: desc.value.trim(), remark: remark.value.trim(), shutdown: sd.checked, voltage: sd.checked ? volt.value : '' } : null),
  };
}

function manRow(m, remove) {
  const role = sel([['', 'Jawatan'], ...MANPOWER_ROLES.map((r) => [r, r])], m.role || '');
  const count = inp({ type: 'number', inputmode: 'numeric', min: '0', max: '999', placeholder: 'Pax', value: m.count || '' });
  const names = inp({ maxlength: 300, placeholder: 'Nama (cth: Aiman, Bukhari)', value: m.names || '' });
  if (m.count) count.dataset.manual = '1';
  names.addEventListener('input', () => { if (!count.dataset.manual) count.value = String(names.value.split(',').map((x) => x.trim()).filter(Boolean).length || ''); });
  count.addEventListener('input', () => { count.dataset.manual = '1'; });
  role.setAttribute('aria-label', 'Jawatan'); count.setAttribute('aria-label', 'Pax'); names.setAttribute('aria-label', 'Nama');
  return {
    node: el('div', { class: 'gw-man' }, role, count, el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Buang baris manpower', onclick: remove }, icon('x')), names),
    value: () => (role.value || count.value || names.value.trim() ? { role: role.value, count: count.value, names: names.value.trim() } : null),
  };
}

/** Tandatangan staf: Lukis terus / Upload gambar (sistem lama setSigMode + processSigImage). */
function signatureBox(onChange) {
  const pad = signaturePad({ label: 'Tandatangan staf', height: 150, onChange });
  let mode = 'draw';
  let up = null;
  let lastFile = null;
  const removeBg = el('input', { type: 'checkbox', checked: true });
  const fileIn = el('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': 'Gambar tandatangan' });
  const upView = el('div', { class: 'gw-sig-up' }, 'Tiada gambar tandatangan');
  const process = async () => {
    if (!lastFile) return;
    try {
      up = await signatureFromImage(lastFile, { removeBg: removeBg.checked });
      const im = el('img', { alt: 'Tandatangan dimuat naik' }); im.src = up.url;
      clear(upView).append(im);
    } catch (e) { up = null; clear(upView).append(e.message); toast(e.message, 'danger'); }
    onChange();
  };
  fileIn.addEventListener('change', () => { lastFile = fileIn.files?.[0] || null; fileIn.value = ''; process(); });
  removeBg.addEventListener('change', process);
  const drawArea = el('div', { class: 'stack-sm' }, pad.canvas,
    el('div', { class: 'row-between' }, el('span', { class: 'caption' }, 'Lukis dengan jari / tetikus.'), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => pad.clear() }, icon('x'), 'Padam tandatangan')));
  const upArea = el('div', { class: 'stack-sm', hidden: true },
    el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => fileIn.click(), style: 'justify-self:start' }, icon('image'), 'Pilih gambar tandatangan'), fileIn,
    el('label', { class: 'check' }, removeBg, 'Buang latar putih (untuk sign atas kertas)'),
    upView,
    el('p', { class: 'caption', style: 'margin:0' }, 'Tip: sign atas kertas putih dengan pen hitam / biru, ambil gambar terang dan rata (tiada bayang).'),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', style: 'justify-self:start', onclick: () => { up = null; lastFile = null; clear(upView).append('Tiada gambar tandatangan'); onChange(); } }, icon('x'), 'Buang gambar'));
  const tabDraw = el('button', { type: 'button', class: 'gw-sigtab', 'aria-pressed': 'true' }, icon('pencil'), 'Lukis terus');
  const tabUp = el('button', { type: 'button', class: 'gw-sigtab', 'aria-pressed': 'false' }, icon('image'), 'Upload gambar');
  const setMode = (m) => {
    mode = m;
    tabDraw.setAttribute('aria-pressed', String(m === 'draw')); tabUp.setAttribute('aria-pressed', String(m === 'upload'));
    drawArea.hidden = m !== 'draw'; upArea.hidden = m !== 'upload';
    onChange();
  };
  tabDraw.addEventListener('click', () => setMode('draw'));
  tabUp.addEventListener('click', () => setMode('upload'));
  return {
    node: el('div', { class: 'stack-sm' }, el('div', { class: 'gw-sigtabs', role: 'group', 'aria-label': 'Cara tandatangan' }, tabDraw, tabUp), drawArea, upArea),
    has: () => (mode === 'draw' ? pad.has() : !!up),
    data: () => (mode === 'draw' ? pad.data() : up?.data),
    url: () => (mode === 'draw' ? pad.dataUrl() : up?.url || ''),
  };
}

/** Modal Cari Maklumat Draf & Pending (sistem lama search_po). */
export async function searchModal(po) {
  const res = await call('searchDrafts', { po: po || '' });
  const rows = res.hasil;
  const body = rows.length
    ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table gw-table' },
      el('thead', null, el('tr', null, ['Tarikh', 'No. PO / Klien', 'Status', 'Tindakan'].map((x) => el('th', { scope: 'col' }, x)))),
      el('tbody', null, rows.map((r) => el('tr', null,
        el('td', { 'data-label': 'Tarikh' }, r.tarikh ? formatDate(r.tarikh) : '-'),
        el('td', { 'data-label': 'No. PO / Klien' }, el('strong', null, r.po_number || 'Tiada PO'), el('div', { class: 'caption' }, `${r.client_company || '-'} · ${r.report_id}`), r.staff_name ? el('div', { class: 'caption' }, r.staff_name) : null),
        el('td', { 'data-label': 'Status' }, statusBadge(r.status)),
        el('td', { 'data-label': 'Tindakan' }, el('div', { class: 'gw-acts' },
          el('a', { class: 'btn btn-sm', href: '#/ubah/' + encodeURIComponent(r.report_id), 'data-close': '1' }, 'Pilih'),
          r.ada_pautan ? el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
            try { const l = await call('getLink', { report_id: r.report_id }); await copyText(l.pautan, 'Link kelulusan disalin. Hantar kepada klien.'); } catch (er) { toast(er.message, 'danger'); }
          }) }, icon('copy'), 'Salin link') : null)))))))
    : emptyState('search', po ? `Tiada draf / pending untuk "${po}".` : 'Tiada draf atau pending.');
  const m = openModal({ title: `Draf & Pending${po ? ' · ' + po : ''} (${rows.length})`, wide: true, body, actions: [{ label: 'Tutup', class: 'btn-ghost' }] });
  body.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) m.close(); });
  return m;
}

/**
 * env: { ctx, level, isPreparer, depts, online, sendOutbox, drawOutbox, onDone }
 */
export async function renderForm(view, id, env) {
  const { ctx } = env;
  const r = id ? await call('getReport', { report_id: id }) : null;
  if (r && !r.boleh_ubah) { location.replace('#/r/' + encodeURIComponent(id)); return; }
  const canProject = r ? r.boleh_ubah_projek : true;
  const depts = env.depts || [];
  const me = ctx.me?.staff || {};
  const memKey = 'vp-gwr-staf:' + (me.email || '');
  let mem = {};
  try { mem = JSON.parse(localStorage.getItem(memKey) || '{}') || {}; } catch { mem = {}; }
  const mine = !r || r.milik_saya;

  const f = {
    dept: sel(depts.map((d) => [d, d]), r?.dept || depts[0]),
    tarikh: inp({ type: 'date', value: r?.tarikh || todayIso() }),
    po_number: inp({ maxlength: 60, value: r?.po_number || '', placeholder: 'cth: PO-2026-001' }),
    quotation_number: inp({ maxlength: 60, value: r?.quotation_number || '', placeholder: 'cth: QT-999' }),
    mos_number: inp({ maxlength: 60, value: r?.mos_number || '' }),
    client_company: inp({ maxlength: 120, value: r?.client_company || '' }),
    project_title: el('textarea', { class: 'input', rows: 2, maxlength: 300 }),
    location: inp({ maxlength: 200, value: r?.location || '', placeholder: 'cth: LSS4 Bukit Kayu Hitam, Kedah' }),
    pic_name: inp({ maxlength: 100, value: r?.pic_name || '', placeholder: 'Nama' }),
    pic_phone: inp({ type: 'tel', maxlength: 20, value: r?.pic_phone || '', placeholder: 'Telefon' }),
    time_in: inp({ type: 'datetime-local', value: r?.time_in && /T/.test(r.time_in) ? r.time_in.slice(0, 16) : '' }),
    time_out: inp({ type: 'datetime-local', value: r?.time_out && /T/.test(r.time_out) ? r.time_out.slice(0, 16) : '' }),
    ptw: el('input', { type: 'checkbox', checked: r?.ptw === 'YES' }),
    unresolved_issue: el('textarea', { class: 'input', rows: 3, maxlength: 2000, placeholder: 'Isu yang belum selesai & tindakan susulan (kosongkan / "Tiada" jika tiada)' }),
    sign_client_name: inp({ maxlength: 100, value: r?.sign_client_name || '' }),
    sign_client_position: inp({ maxlength: 120, value: r?.sign_client_position || '' }),
    sign_client_phone: inp({ type: 'tel', maxlength: 20, value: r?.sign_client_phone || '', placeholder: 'cth: 0123456789' }),
    sign_client_email: inp({ type: 'email', maxlength: 120, value: r?.sign_client_email || '', placeholder: 'pilihan: emel@klien.com' }),
    staff_name: inp({ maxlength: 100, value: (mine && r?.staff_name) || mem.nama || me.nama || '' }),
    staff_position: inp({ maxlength: 120, value: (mine && r?.staff_position) || mem.jawatan || me.designation || cap(env.level()) }),
    staff_email: inp({ type: 'email', maxlength: 120, autocomplete: 'email', value: (mine && r?.staff_email) || mem.emel || me.email || '', placeholder: 'cth: aiman@voltake.com' }),
  };
  f.project_title.value = r?.project_title || '';
  f.unresolved_issue.value = r?.unresolved_issue || '';
  ['dept', 'tarikh', 'po_number', 'quotation_number', 'mos_number', 'client_company', 'project_title', 'location', 'pic_name', 'pic_phone'].forEach((k) => { f[k].disabled = !canProject || (k === 'dept' && !!r); });
  const samePic = el('input', { type: 'checkbox' });
  const syncPic = () => { if (samePic.checked) { f.sign_client_name.value = f.pic_name.value; f.sign_client_phone.value = f.pic_phone.value; } };
  samePic.addEventListener('change', () => { syncPic(); refresh(); });
  f.pic_name.addEventListener('input', syncPic);
  f.pic_phone.addEventListener('input', syncPic);

  const pv = previewHost();
  const refresh = () => pv.update(data());
  const jobs = rowsEditor(r?.job_items || [], jobRow, 'Tambah baris kerja', refresh);
  const man = rowsEditor(r?.manpower_items || [], manRow, 'Tambah baris manpower', refresh);
  const sig = signatureBox(refresh);

  // gambar: sedia ada (index, dimuat di belakang untuk pratonton) + baharu (data)
  const images = (r?.gambar || []).map((g) => ({ index: g.index, desc: g.desc }));
  const imgHost = el('ul', { class: 'gw-imgs' });
  const imgIn = el('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr-only', 'aria-label': 'Gambar' });
  const imgCount = el('span', { class: 'caption' });
  const drawImgs = () => {
    clear(imgHost);
    imgCount.textContent = `${images.length} / 30 gambar${images.length ? '' : ' · minimum 1 untuk hantar'}`;
    images.forEach((im, i) => {
      const d = inp({ maxlength: 200, value: im.desc || '', placeholder: 'Keterangan gambar', 'aria-label': 'Keterangan gambar ' + (i + 1) });
      d.addEventListener('input', () => { im.desc = d.value; refresh(); });
      const mv = (k) => { const j = i + k; if (j < 0 || j >= images.length) return; [images[i], images[j]] = [images[j], images[i]]; drawImgs(); refresh(); };
      const thumb = el('img', { alt: '', class: 'gw-mini' });
      if (im.url) thumb.src = im.url;
      imgHost.append(el('li', null, el('span', { class: 'gw-num' }, String(i + 1)), thumb,
        el('span', { class: 'grow' }, d),
        el('span', { class: 'gw-btns' },
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Naik', onclick: () => mv(-1) }, '↑'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Turun', onclick: () => mv(1) }, '↓'),
          el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Buang gambar ' + (i + 1), onclick: () => { images.splice(i, 1); drawImgs(); refresh(); } }, icon('x')))));
    });
  };
  imgIn.addEventListener('change', async () => {
    const files = [...(imgIn.files || [])];
    imgIn.value = '';
    for (const file of files) {
      if (images.length >= 30) { toast('Maksimum 30 gambar.', 'warning'); break; }
      try { const p = await prepareFile(file, { pdf: false }); images.push({ data: p.data, url: URL.createObjectURL(p.blob), desc: '' }); } catch (e) { toast(`${file.name}: ${e.message}`, 'danger'); }
    }
    drawImgs(); refresh();
  });
  drawImgs();
  (async () => {   // muat gambar tersimpan untuk pratonton (satu demi satu)
    for (const im of images.filter((x) => x.index !== undefined && !x.url)) {
      try { im.url = (await blobUrl({ report_id: id, jenis: 'gambar', index: im.index })).url; drawImgs(); refresh(); } catch { /* abaikan */ }
    }
  })();

  function data() {
    return {
      dept: r?.dept || f.dept.value, tarikh: f.tarikh.value, po_number: f.po_number.value, quotation_number: f.quotation_number.value, mos_number: f.mos_number.value,
      client_company: f.client_company.value, project_title: f.project_title.value, location: f.location.value, pic_name: f.pic_name.value, pic_phone: f.pic_phone.value,
      time_in: f.time_in.value, time_out: f.time_out.value, ptw: f.ptw.checked, job_items: jobs.value(), unresolved_issue: f.unresolved_issue.value,
      manpower_items: man.value(), sign_client_name: f.sign_client_name.value, sign_client_position: f.sign_client_position.value, sign_client_phone: f.sign_client_phone.value,
      staff_name: f.staff_name.value, staff_position: f.staff_position.value, staffSig: sig.url(),
      images: images.map((im) => ({ url: im.url, desc: im.desc })),
    };
  }

  const err = errBox();
  const label = () => `${f.po_number.value || r?.report_id || 'Report baru'} | ${f.tarikh.value ? formatDate(f.tarikh.value) : ''}`;
  const fields = () => {
    const o = {
      time_in: f.time_in.value, time_out: f.time_out.value, ptw: f.ptw.checked, unresolved_issue: f.unresolved_issue.value,
      job_items: jobs.value(), manpower_items: man.value(),
      sign_client_name: f.sign_client_name.value, sign_client_position: f.sign_client_position.value, sign_client_phone: f.sign_client_phone.value,
      sign_client_email: f.sign_client_email.value.trim(),
      staff_name: f.staff_name.value.trim(), staff_position: f.staff_position.value.trim(), staff_email: f.staff_email.value.trim(),
    };
    if (canProject) ['tarikh', 'po_number', 'quotation_number', 'mos_number', 'client_company', 'project_title', 'location', 'pic_name', 'pic_phone'].forEach((k) => { o[k] = f[k].value; });
    if (!r) o.dept = f.dept.value;
    return o;
  };
  const check = (submit) => {
    if (f.time_in.value && f.time_out.value && f.time_out.value < f.time_in.value) return 'Time out mesti selepas time in';
    if (!r && !f.po_number.value.trim()) return 'Isi No. PO dahulu (draf disimpan ikut No. PO)';
    if (f.staff_email.value.trim() && !EMAIL_RE.test(f.staff_email.value.trim())) return 'Emel staf tak sah';
    if (f.sign_client_email.value.trim() && !EMAIL_RE.test(f.sign_client_email.value.trim())) return 'Emel PIC klien tak sah';
    if (!submit) return '';
    const miss = [];
    if (!f.tarikh.value) miss.push('Tarikh');
    if (!f.po_number.value.trim()) miss.push('No. PO');
    if (!f.client_company.value.trim()) miss.push('Klien');
    if (!f.project_title.value.trim()) miss.push('Tajuk projek');
    if (!f.location.value.trim()) miss.push('Lokasi');
    if (!f.pic_name.value.trim()) miss.push('PIC klien');
    if (!f.time_in.value || !f.time_out.value) miss.push('Time in / out');
    if (!jobs.value().length) miss.push('Job description');
    if (!man.value().length) miss.push('Manpower');
    if (!images.length) miss.push('Gambar (minimum 1)');
    if (f.staff_name.value.trim().length < 2) miss.push('Nama staf');
    if (!EMAIL_RE.test(f.staff_email.value.trim())) miss.push('Emel staf');
    if (!sig.has()) miss.push('Tandatangan staf');
    return miss.length ? 'Lengkapkan: ' + miss.join(', ') : '';
  };
  async function queue(submit, btn) {
    err.hidden = true;
    const bad = check(submit);
    if (bad) { showErr(err, new Error(bad)); showPanel('form'); return; }
    if (submit && !(await confirmDialog('Hantar untuk tandatangan klien?', 'Semak pratonton dahulu. PDF draf dijana dan pautan disediakan untuk klien. Report masih boleh diubah sebelum klien sign (pautan lama mati).', { okLabel: 'Hantar' }))) return;
    try { localStorage.setItem(memKey, JSON.stringify({ nama: f.staff_name.value.trim(), jawatan: f.staff_position.value.trim(), emel: f.staff_email.value.trim() })); } catch { /* abaikan */ }
    await busy(btn, async () => {
      const job = await outbox.enqueue({
        type: submit ? 'submit' : 'save', label: label(), report_id: r?.report_id, client_req_id: outbox.uid(), submit_id: outbox.uid(),
        fields: fields(), susunan: r ? images.filter((im) => im.index !== undefined).map((im) => ({ index: im.index, desc: im.desc || '' })) : undefined,
        images: images.filter((im) => im.data).map((im) => ({ data: im.data, desc: im.desc || '' })),
        signature: submit ? sig.data() : undefined, staff_position: f.staff_position.value, phone: f.sign_client_phone.value || f.pic_phone.value,
      });
      await env.drawOutbox();
      if (navigator.onLine) {
        await env.sendOutbox(true);
        const left = (await outbox.all()).find((j) => j.id === job.id);
        if (left && left.status === 'gagal') { showErr(err, new Error(left.error)); return; }
        if (left) toast('Tiada sambungan stabil. Report disimpan dalam telefon dan akan dihantar sendiri.', 'warning');
      } else {
        toast('Tiada internet. Report disimpan dalam telefon dan akan dihantar bila online.', 'warning');
      }
      env.onDone();
      location.hash = '#/';
    });
  }
  const saveBtn = el('button', { class: 'btn btn-secondary', type: 'button' }, icon('check'), 'Simpan draf');
  const sendBtn = el('button', { class: 'btn', type: 'button' }, icon('share'), 'Hantar untuk tandatangan klien');
  saveBtn.addEventListener('click', () => queue(false, saveBtn));
  sendBtn.addEventListener('click', () => queue(true, sendBtn));

  // Cari Maklumat Draf & Pending
  const poQ = inp({ type: 'search', placeholder: 'Masukkan No. PO (biar kosong untuk papar semua)', 'aria-label': 'No. PO untuk dicari' });
  const findBtn = el('button', { class: 'btn btn-sm', type: 'button' }, icon('search'), 'Cari Maklumat');
  const findMsg = el('div', { class: 'caption', role: 'status' });
  const find = () => busy(findBtn, async () => { findMsg.textContent = ''; try { await searchModal(poQ.value.trim()); } catch (e) { findMsg.textContent = e.status === 0 ? 'Tiada sambungan.' : e.message; } });
  findBtn.addEventListener('click', find);
  poQ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });

  const sec = (n, title, ...kids) => el('section', { class: 'gw-sec' }, el('h3', null, el('span', { class: 'gw-secn' }, String(n)), title), ...kids);
  const pair = (...kids) => el('div', { class: 'gw-pair' }, ...kids);
  const panel = el('form', { class: 'gw-panel', onsubmit: (e) => e.preventDefault(), novalidate: true },
    env.online ? el('div', { class: 'gw-find' }, el('label', { class: 'gw-find-l', for: 'gw-po-q' }, 'Cari Maklumat Draf & Pending'), poQ, findBtn, findMsg) : null,
    r && r.status !== 'Draf' ? el('div', { class: 'alert alert-warning' }, 'Report ini sudah dihantar kepada klien. Jika diubah, pautan lama mati dan perlu dihantar semula.') : null,
    err,
    sec(1, 'Maklumat projek',
      !canProject ? el('p', { class: 'caption', style: 'margin:0' }, 'Draf ini disediakan oleh orang lain: maklumat projek dikunci.') : null,
      depts.length > 1 && !r ? field('Department', f.dept) : null,
      pair(field('Tarikh', f.tarikh, { required: true }), field('No. PO', f.po_number, { required: true })),
      pair(field('No. quotation', f.quotation_number), field('No. MOS', f.mos_number)),
      field('Klien (syarikat)', f.client_company, { required: true }),
      field('Tajuk projek', f.project_title, { required: true }),
      field('Lokasi / site', f.location, { required: true }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'PIC klien (maklumat projek)', el('span', { class: 'req' }, ' *')), pair(f.pic_name, f.pic_phone))),
    sec(2, 'Masa & permit',
      field('Time in (tarikh & masa)', f.time_in, { required: true }),
      field('Time out (tarikh & masa)', f.time_out, { required: true }),
      el('label', { class: 'check gw-ptw' }, f.ptw, 'Ada PTW (Permit To Work) untuk kerja ini')),
    sec(3, 'Job description', jobs.node),
    sec(4, 'Unresolved issue & action', f.unresolved_issue),
    sec(5, 'Manpower (Jawatan | Pax | Nama)', man.node),
    sec(6, 'Gambar site', el('div', { class: 'row-between' }, imgCount, el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => imgIn.click() }, icon('camera'), 'Ambil / pilih gambar')), imgIn,
      el('p', { class: 'caption', style: 'margin:0' }, 'Dikecilkan sendiri supaya cepat naik walaupun signal lemah. 6 gambar setiap muka.'), imgHost),
    sec(7, 'PIC klien (tandatangan)',
      el('label', { class: 'check' }, samePic, 'Sama seperti PIC klien projek'),
      field('Nama PIC klien', f.sign_client_name), field('Jawatan PIC klien', f.sign_client_position), field('Telefon PIC klien (WhatsApp)', f.sign_client_phone),
      field('Emel PIC klien', f.sign_client_email, { hint: 'Pilihan. Untuk peringatan emel jika klien lambat sign; juga dicadang di halaman tandatangan.' })),
    sec(8, 'PIC staf & tandatangan',
      field('Nama technician / staf', f.staff_name, { required: true }),
      field('Jawatan', f.staff_position),
      field('Emel staf', f.staff_email, { required: true, hint: 'PDF final dihantar ke emel ini selepas klien sign.' }),
      el('div', { class: 'field' }, el('span', { class: 'label' }, 'Tandatangan staf', el('span', { class: 'req' }, ' *')), sig.node)),
    el('div', { class: 'gw-submit' }, sendBtn, saveBtn));
  poQ.id = 'gw-po-q';
  panel.addEventListener('input', refresh);
  panel.addEventListener('change', refresh);

  const pvWrap = el('div', { class: 'gw-pvwrap' },
    el('div', { class: 'gw-pvbar' }, el('strong', null, 'Pratonton A4'), el('span', { class: 'caption' }, 'Semak susun atur sebelum hantar. PDF rasmi dijana server.')), pv.node);
  const tabForm = el('button', { type: 'button', 'aria-selected': 'true' }, icon('pencil'), 'Borang');
  const tabPv = el('button', { type: 'button', 'aria-selected': 'false' }, icon('file-text'), 'Pratonton');
  const split = el('div', { class: 'gw-split', 'data-show': 'form' }, panel, pvWrap);
  function showPanel(w) {
    split.dataset.show = w;
    tabForm.setAttribute('aria-selected', String(w === 'form')); tabPv.setAttribute('aria-selected', String(w === 'pv'));
    if (w === 'pv') { pv.now(data()); requestAnimationFrame(pv.fit); window.scrollTo(0, 0); }
  }
  tabForm.addEventListener('click', () => showPanel('form'));
  tabPv.addEventListener('click', () => showPanel('pv'));

  append(view,
    el('div', { class: 'row-between gw-edhead' },
      el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: r ? '#/r/' + encodeURIComponent(r.report_id) : '#/' }, icon('arrow-left'), 'Kembali'),
        el('h2', { style: 'margin:0' }, r ? `${r.po_number || r.report_id}` : 'Ground Work Report baru'), r ? statusBadge(r.status) : null),
      el('nav', { class: 'tabs gw-pvtabs', 'aria-label': 'Paparan borang' }, tabForm, tabPv)),
    split);
  pv.now(data());
}
