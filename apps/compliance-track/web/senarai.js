// senarai.js - Senarai Kerja (F-64; sistem lama: Compliance-Track senarai/index.html).
// Dokumen "DETAILS OF WORKING PERSONNEL FOR <KERJA> WORKS AT <TEMPAT>" untuk kebenaran masuk tapak:
//   muka 1: kepala syarikat + jadual (No, Name, Designation, CIDB expired date, IC No, Cert No = no. kompetensi chargeman)
//   setiap staf: salinan IC (depan + belakang, bertanda "FOR OFFICIAL SITE WORK ONLY") + lampiran sijil yang dipilih.
// Cetak / simpan PDF melalui pelayar (A4). Setiap penjanaan direkod dalam JobLog (sistem lama: Job_Log).
// Pratonton skrin penuh dengan laras gambar (gerak, zum, potong, palang IC): pratonton.js.
// Beza dengan sistem lama: gambar dibaca melalui portal (bukan pautan Drive awam); sijil PDF dilukis penuh, bukan thumbnail.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, confirmDialog, busy, badge, emptyState } from '/shared/ui/components.js';
import { call, field, inp, statusAt, fetchFile, STATUS_KIND } from '/compliance-track/common.js';
import { issues, allIssues, move } from '/compliance-track/semak.js';
import { staffModal, certFixModal, chargemanFixModal } from '/compliance-track/borang.js';
import { fileToImages } from '/compliance-track/gambar.js';
import { frame, framePair, setSolo, openPreview, setMissing } from '/compliance-track/pratonton.js';

const CM = { key: 'CM', label: 'Lesen Chargeman' };
const PENDEK = { CIDB: 'CIDB', NIOSH: 'NIOSH', WAH: 'WaH', FA: 'FA' };

// Pilihan diingat macam sistem lama: staf & dokumen dalam pelayar (ID sahaja), butiran kerja untuk sesi ini.
const KEY = { sel: 'ct-sk-staf', opts: 'ct-sk-dokumen', job: 'ct-sk-kerja' };
function recall(store, key) { try { return JSON.parse(window[store].getItem(key)); } catch { return null; } }
function keep(store, key, v) { try { window[store].setItem(key, JSON.stringify(v)); } catch { /* storan tak tersedia */ } }
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null);
const job0 = recall('sessionStorage', KEY.job) || {};
const S = {
  step: 1,
  filter: 'all',
  selected: strings(recall('localStorage', KEY.sel)) || [],                       // ikut susunan dalam dokumen
  opts: new Set(strings(recall('localStorage', KEY.opts)) || ['CIDB', 'NIOSH', 'CM']),   // lalai sistem lama
  job: { kerja: String(job0.kerja || ''), tempat: String(job0.tempat || ''), tarikh: /^\d{4}-\d{2}-\d{2}$/.test(job0.tarikh || '') ? job0.tarikh : todayIso() },
};

const docTitle = (placeholder) => ('DETAILS OF WORKING PERSONNEL FOR ' + (S.job.kerja.trim() || (placeholder ? '(KERJA APA)' : '')) + ' WORKS AT ' + (S.job.tempat.trim() || (placeholder ? '(TEMPAT)' : ''))).toUpperCase();
/** Sistem lama fmtMY: tarikh luput dipapar MM/YYYY. */
const fmtMY = (iso) => { const m = /^(\d{4})-(\d{2})/.exec(iso || ''); return m ? `${m[2]}/${m[1]}` : '-'; };

/** Cip status satu sijil dalam senarai staf: "CIDB 03/2027", "WaH TAMAT 11/2026", "FA tiada". */
function chip(label, c, ambang) {
  const st = statusAt(c.hari, ambang);
  const b = badge(`${label} ${st === 'unknown' ? 'tiada' : st === 'expired' ? 'TAMAT ' + fmtMY(c.expiry) : st === 'expiring' ? `${fmtMY(c.expiry)} (${c.hari} hari)` : fmtMY(c.expiry)}`, STATUS_KIND[st]);
  if (c.expiry) b.title = `${label}: tamat ${formatDate(c.expiry)}`;
  return b;
}

export async function renderSenarai(view, { load }) {
  let d;
  let byId;
  const info = el('span', { class: 'caption' });
  /** Data terkini; pilihan staf yang dah tiada dibuang. */
  async function fetchData() {
    d = await load(true);
    byId = new Map(d.staf.map((s) => [s.staff_id, s]));
    S.selected = S.selected.filter((id) => byId.has(id));
    const now = new Date();
    clear(info).append(`${d.staf.length} staf · data pada ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
  }
  await fetchData();
  const refresh = async () => { try { await fetchData(); draw(); } catch (e) { if (e.status !== 401) toast(e.message, 'danger'); } };
  const picked = () => S.selected.map((id) => byId.get(id));
  const persist = () => keep('localStorage', KEY.sel, S.selected);
  function pick(id, on) {
    const has = S.selected.includes(id);
    if (on && !has) S.selected.push(id);
    if (!on && has) S.selected = S.selected.filter((x) => x !== id);
  }

  // ---- borang: terus dari senarai semak / senarai staf (sistem lama: openFix, openEdit)
  const editProfile = (id, btn) => busy(btn, async () => {
    try { staffModal(await call('getStaff', { staff_id: id }), refresh); } catch (e) { if (e.status !== 401) toast(e.message, 'danger'); }
  });
  function openFix(i, btn) {
    if (i.fix.t === 'sijil') certFixModal(byId.get(i.staff_id), d.jenis_sijil.find((t) => t.key === i.fix.key), refresh);
    else if (i.fix.t === 'cm') chargemanFixModal(d.chargeman.find((c) => c.chargeman_id === i.fix.id), refresh);
    else editProfile(i.staff_id, btn);
  }

  // ---- langkah 1: butiran kerja
  const kerja = inp({ value: S.job.kerja, maxlength: 120, placeholder: 'Contoh: Preventive Maintenance' });
  const tempat = inp({ value: S.job.tempat, maxlength: 120, placeholder: 'Contoh: LSS4 Bukit Kayu Hitam' });
  const tarikh = inp({ type: 'date', value: S.job.tarikh });
  const titlePrev = el('strong', { class: 'sk-tajuk' });
  const jobErr = el('div', { class: 'alert alert-danger', role: 'alert', hidden: true });
  const missingJob = () => [[!S.job.kerja.trim(), 'Kerja', kerja], [!S.job.tempat.trim(), 'Tempat', tempat], [!S.job.tarikh, 'Tarikh', tarikh]].filter((x) => x[0]);
  const syncJob = () => {
    S.job = { kerja: kerja.value, tempat: tempat.value, tarikh: tarikh.value };
    keep('sessionStorage', KEY.job, S.job);
    clear(titlePrev).append(docTitle(true));
    if (!missingJob().length) jobErr.hidden = true;
  };
  [kerja, tempat, tarikh].forEach((x) => x.addEventListener('input', syncJob));
  [kerja, tempat].forEach((x) => x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(2); } }));
  const stepJob = el('section', { class: 'card stack' },
    el('div', null, el('h3', { style: 'margin:0' }, 'Butiran kerja'), el('p', { class: 'caption', style: 'margin:4px 0 0' }, 'Isi dahulu sebelum memilih staf. Ini menjadi tajuk dan tarikh dalam dokumen.')),
    el('div', { class: 'ct-grid' }, field('Kerja', kerja, { required: true }), field('Tempat', tempat, { required: true }), field('Tarikh', tarikh, { required: true, hint: 'Dipapar di bawah alamat syarikat pada setiap halaman.' })),
    el('div', null, el('div', { class: 'caption' }, 'Tajuk dokumen'), titlePrev), jobErr);

  // ---- langkah 2: pilih staf
  const q = inp({ type: 'search', placeholder: 'Cari nama atau Staff ID', 'aria-label': 'Cari staf' });
  const list = el('ul', { class: 'file-list' });
  const listCount = el('span', { class: 'caption' });
  const FILTER = [['all', 'Semua'], ['selected', 'Dipilih'], ['issue', 'Ada masalah']];
  const filterBtns = FILTER.map(([k, t]) => el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => { S.filter = k; drawList(); } }, t));
  const visible = () => {
    const t = q.value.trim().toLowerCase();
    return d.staf.filter((s) => (!t || `${s.staff_id} ${s.nama}`.toLowerCase().includes(t))
      && (S.filter !== 'selected' || S.selected.includes(s.staff_id)) && (S.filter !== 'issue' || issues(s, d, S.opts).length));
  };
  function drawList() {
    const rows = visible();
    filterBtns.forEach((b, i) => { const on = FILTER[i][0] === S.filter; b.classList.toggle('btn-secondary', !on); b.setAttribute('aria-pressed', String(on)); });
    clear(listCount).append(`${rows.length} daripada ${d.staf.length} staf dipaparkan`);
    clear(list);
    if (!rows.length) { list.append(emptyState('users', d.staf.length ? 'Tiada staf sepadan.' : 'Belum ada staf dalam Sijil staf.')); return; }
    list.append(...rows.map((s) => {
      const b = el('input', { type: 'checkbox', checked: S.selected.includes(s.staff_id), 'aria-label': 'Pilih ' + s.nama });
      const edit = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Edit ' + s.nama, title: 'Edit designation / IC' }, icon('pencil'));
      edit.addEventListener('click', () => editProfile(s.staff_id, edit));
      const li = el('li', { class: 'sk-staf' }, el('label', { class: 'check grow' }, b, el('span', null, el('strong', null, s.nama), ` · ${s.staff_id}`,
        el('span', { class: 'caption', style: 'display:block' }, s.designation || 'Designation belum diisi'),
        el('span', { class: 'chips' }, d.jenis_sijil.map((t) => chip(PENDEK[t.key] || t.label, s.sijil[t.key], d.amaran_hari)),
          d.chargeman.filter((c) => c.staff_id === s.staff_id).map((c) => chip('CM', c, d.amaran_hari)),
          s.ic_depan && s.ic_belakang ? null : badge('IC belum lengkap', 'danger')))), edit);
      li.classList.toggle('on', b.checked);
      b.addEventListener('change', () => { pick(s.staff_id, b.checked); persist(); li.classList.toggle('on', b.checked); drawBar(); if (S.filter === 'selected') drawList(); });
      return li;
    }));
  }
  q.addEventListener('input', drawList);
  const all = (on) => () => { if (on) visible().forEach((s) => pick(s.staff_id, true)); else S.selected = []; persist(); drawList(); drawBar(); };
  const stepPick = el('section', { class: 'card stack' },
    el('h3', { style: 'margin:0' }, 'Pilih staf'),
    q, el('div', { class: 'row' }, filterBtns),
    el('div', { class: 'row-between' }, listCount, el('div', { class: 'row' },
      el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: all(true) }, 'Pilih semua dipapar'), el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: all(false) }, 'Kosongkan'))),
    list);

  // ---- langkah 3: senarai, dokumen, semakan
  const revTitle = el('strong', { class: 'sk-tajuk' });
  const revDate = el('div', { class: 'caption' });
  const optBoxes = [...d.jenis_sijil, CM].map((t) => {
    const b = el('input', { type: 'checkbox', checked: S.opts.has(t.key) });
    b.addEventListener('change', () => { b.checked ? S.opts.add(t.key) : S.opts.delete(t.key); keep('localStorage', KEY.opts, [...S.opts]); drawWarn(); });
    return el('label', { class: 'check' }, b, t.label);
  });
  const selList = el('ol', { class: 'file-list' });
  const selTotal = el('span', { class: 'muted' });
  const warnBox = el('div');
  function drawSelected() {
    clear(selTotal).append(` (${S.selected.length})`);
    clear(selList);
    if (!S.selected.length) { selList.append(emptyState('users', 'Belum ada staf dipilih. Kembali ke langkah 2.')); return; }
    const btn = (ikon, label, on, disabled) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': label, title: label, onclick: on, disabled }, icon(ikon, 'icon' + (label.startsWith('Naikkan') ? ' sk-naik' : '')));
    const shift = (id, n) => () => { S.selected = move(S.selected, id, n); persist(); drawSelected(); drawWarn(); };
    selList.append(...picked().map((s, i) => el('li', null, el('span', { class: 'num muted' }, `${i + 1}.`),
      el('span', { class: 'grow' }, el('strong', null, s.nama), el('span', { class: 'caption', style: 'display:block' }, `${s.staff_id} · ${s.designation || 'Designation belum diisi'}`)),
      btn('chevron-down', 'Naikkan ' + s.nama, shift(s.staff_id, -1), i === 0),
      btn('chevron-down', 'Turunkan ' + s.nama, shift(s.staff_id, 1), i === S.selected.length - 1),
      btn('x', 'Buang ' + s.nama, () => { pick(s.staff_id, false); persist(); drawSelected(); drawWarn(); drawBar(); }))));
  }
  function drawWarn() {
    clear(warnBox);
    if (!S.selected.length) return;
    const w = allIssues(picked(), d, S.opts);
    if (!w.length) { warnBox.append(el('div', { class: 'alert alert-success' }, 'Semua dokumen lengkap dan sah.')); return; }
    const errs = w.filter((i) => i.level === 'error').length;
    warnBox.append(el('section', { class: 'sk-semak' },
      el('h3', null, icon('triangle-alert'), 'Semak sebelum jana', el('span', { class: 'caption' }, `${errs} isu serius, ${w.length - errs} amaran`)),
      el('ul', null, w.map((i) => {
        const profil = i.fix.t === 'profil';
        const b = el('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': `${profil ? 'Edit' : 'Kemas kini'}: ${i.text}` }, icon(profil ? 'pencil' : 'upload'), profil ? 'Edit' : 'Kemas kini');
        b.addEventListener('click', () => openFix(i, b));
        return el('li', { class: i.level }, icon(i.level === 'error' ? 'circle-x' : 'info'), el('span', { class: 'grow' }, i.text), b);
      }))));
  }
  const stepReview = el('div', { class: 'stack' },
    el('section', { class: 'card stack' },
      el('div', { class: 'row-between' }, el('div', null, el('div', { class: 'caption' }, 'Tajuk dokumen'), revTitle, revDate), el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => go(1) }, icon('pencil'), 'Ubah')),
      el('div', null, el('div', { class: 'caption' }, 'Lampiran dalam setiap halaman personel'), el('div', { class: 'row' }, optBoxes)),
      el('p', { class: 'caption', style: 'margin:0' }, 'Salinan IC sentiasa disertakan (wajib), dengan palang "FOR OFFICIAL SITE WORK ONLY" yang boleh dilaras dalam pratonton.')),
    el('section', { class: 'card stack' }, el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, 'Staf dipilih', selTotal), el('span', { class: 'caption' }, 'Susunan di sini = susunan dalam dokumen')), selList),
    warnBox);

  // ---- tab langkah + bar bawah
  const steps = [stepJob, stepPick, stepReview];
  const tabCount = el('span', { class: 'sk-bil' });
  const tabs = ['1. Butiran kerja', '2. Pilih staf', '3. Senarai & jana'].map((t, i) => el('button', { type: 'button', onclick: () => go(i + 1) }, t, i === 2 ? tabCount : null));
  const barCount = el('strong');
  const next = el('button', { class: 'btn', type: 'button', onclick: () => go(S.step + 1) }, 'Seterusnya', icon('chevron-right'));
  const gen = el('button', { class: 'btn', type: 'button' }, icon('printer'), 'Jana Senarai Kerja');
  gen.addEventListener('click', () => busy(gen, async () => {
    const errs = allIssues(picked(), d, S.opts).filter((i) => i.level === 'error').length;
    if (errs && !(await confirmDialog('Ada isu serius', `Ada ${errs} isu serius (sijil tamat, tiada tarikh, atau salinan IC belum lengkap). Teruskan jana juga?`, { okLabel: 'Teruskan' }))) return;
    try { await generate(d, refresh); } catch (e) { if (e.status !== 401) toast(e.message, 'danger'); }
  }));
  function drawBar() {
    const n = S.selected.length;
    clear(tabCount).append(String(n));
    clear(barCount).append(String(n));
    next.hidden = S.step === 3;
    next.disabled = S.step === 2 && !n;
    gen.hidden = S.step !== 3;
    gen.disabled = !n;
  }
  function draw() {
    steps.forEach((x, i) => { x.hidden = i + 1 !== S.step; });
    tabs.forEach((x, i) => { if (i + 1 === S.step) x.setAttribute('aria-current', 'step'); else x.removeAttribute('aria-current'); });
    clear(revTitle).append(docTitle(true));
    clear(revDate).append('Tarikh: ' + (S.job.tarikh ? formatDate(S.job.tarikh) : 'belum diisi'));
    drawList();
    drawSelected();
    drawWarn();
    drawBar();
  }
  /** Tukar langkah. Butiran kerja mesti lengkap dahulu (sistem lama: requireJob). */
  function go(n) {
    const kurang = missingJob();
    if (n > 1 && kurang.length) {
      S.step = 1;
      draw();
      clear(jobErr).append('Sila isi: ' + kurang.map((x) => x[1]).join(', ') + '.');
      jobErr.hidden = false;
      kurang[0][2].focus();
      return;
    }
    S.step = n;
    draw();
    window.scrollTo(0, 0);
  }

  const reload = el('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, icon('refresh-cw'), 'Muat semula');
  reload.addEventListener('click', () => busy(reload, refresh));
  append(view,
    el('div', { class: 'row-between' }, el('div', null, el('h2', { style: 'margin:0' }, 'Senarai Kerja'), info),
      el('div', { class: 'row' }, reload, el('a', { class: 'btn btn-ghost btn-sm', href: '#/senarai/log' }, icon('scroll-text'), 'Log senarai'))),
    el('div', { class: 'sk-tabs', role: 'group', 'aria-label': 'Langkah' }, tabs),
    steps,
    el('div', { class: 'sk-foot' }, el('span', null, barCount, ' staf dipilih'), el('div', { class: 'row' }, next, gen)));
  syncJob();
  if (missingJob().length) S.step = 1;
  draw();
}

// ------------------------------------------------------------------ jana dokumen
const box = (label, content) => el('div', { class: 'sk-box' }, el('div', { class: 'lbl' }, label), content);
const missing = (text) => el('div', { class: 'slot missing' }, el('div', { class: 'miss' }, text));
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const SERENTAK = 3;          // muat turun serentak: had Apps Script dikongsi semua modul

/** getFile; had 120 permintaan / minit (429) ditunggu, bukan dikira gagal (senarai 30+ staf). */
async function fetchPatient(payload, alive) {
  for (let i = 0; ; i++) {
    try { return await fetchFile(payload); } catch (e) {
      if (e.status !== 429 || i >= 4 || !alive()) throw e;
      await sleep(20000);
    }
  }
}

/** Fail -> [<img>]. Pelayar gagal melukis (PDF pelik, HEIC) -> cuba gambar pratonton Drive. */
async function images(payload, urls, alive, maxPages) {
  const f = await fetchPatient(payload, alive);
  try { return Object.assign(await fileToImages(f, urls, maxPages), { pdf: f.mime === 'application/pdf' }); } catch (e) {
    if (/^image\/(jpeg|png|webp)$/.test(f.mime)) throw e;
    return Object.assign(await fileToImages(await fetchPatient({ ...payload, pratonton: true }, alive), urls), { pdf: true, muka: NaN });
  }
}

const pesan = (nama, e) => `${nama}: ${e.message}`;

/**
 * Kad dua muka (IC, NIOSH): setiap sisi fail dan bingkai sendiri. pair { a, b }, sisi: [{ medan, payload, nama }] yang ada failnya.
 * Pulang true jika semua sisi yang ada dipapar.
 */
async function fillPair({ pair: { a, b }, sisi, dua, nama, rekod }, view, urls, alive) {
  if (!sisi.length) {
    setSolo(a, true);
    setMissing(a, `${nama}: belum dimuat naik (Kembali > Semak sebelum jana > Edit)`);
    return false;
  }
  if (sisi.length === 2) {
    const ok = await Promise.all(sisi.map(async (x, i) => {
      const fr = [a, b][i];
      try {
        const imgs = await images(x.payload, urls, alive);
        if (imgs.muka === 1) Object.assign(fr, { rekod, medan: x.medan });
        await view.setImage(fr, imgs[0]);
        return true;
      } catch (e) { setMissing(fr, pesan(x.nama, e)); return false; }
    }));
    return ok.every(Boolean);
  }
  // Satu fail sahaja (rekod lama): PDF 2 muka = depan dan belakang; satu gambar = bingkai penuh, boleh dipisah dalam pratonton
  try {
    const imgs = await images(sisi[0].payload, urls, alive, 2);
    const [depan, belakang] = imgs;
    // PDF lebih 2 muka tak boleh disimpan semula: muka lain akan hilang
    if (imgs.muka <= 2) a.rekod = b.rekod = rekod;
    a.kongsi = b.kongsi = a;
    [a.medanSatu, a.medan, b.medan] = [sisi[0].medan, ...dua];
    if (belakang) { await Promise.all([view.setImage(a, depan), view.setImage(b, belakang)]); } else await view.setSatu(a, depan);
    return true;
  } catch (e) {
    setSolo(a, true);
    setMissing(a, pesan(nama, e));
    return false;
  }
}

/** Isi satu lampiran. Pulang true jika gambar dipapar. */
async function fill(job, view, urls) {
  const alive = () => !view.closed();
  if (job.pair) return fillPair(job, view, urls, alive);
  try {
    const imgs = await images(job.payload, urls, alive);
    // Sijil PDF tak disimpan semula sebagai gambar: muka lain akan hilang
    if (!imgs.pdf) Object.assign(job.fr, { rekod: job.rekod, medan: job.medan });
    await view.setImage(job.fr, imgs[0]);
    return true;
  } catch (e) {
    setMissing(job.fr, pesan(job.nama, e));
    return false;
  }
}

// Sistem lama: headerHtml() - logo (26%, rowspan 3) | Company Name | Address | Date
const REPORT_LOGO = '/shared/ui/report-logo.png';
function header(co) {
  return el('table', { class: 'sk-hdr' },
    el('tr', null, el('td', { rowspan: '3', class: 'logo' }, el('img', { src: REPORT_LOGO, alt: 'Voltake Energy Services' })),
      el('td', { class: 'lbl' }, 'Company Name'), el('td', { class: 'co' }, co.nama || '-')),
    el('tr', null, el('td', { class: 'lbl' }, 'Address'), el('td', null, co.alamat || '-')),
    el('tr', null, el('td', { class: 'lbl' }, 'Date'), el('td', { class: 'dt' }, formatDate(S.job.tarikh))));
}

/** onSaved: dipanggil selepas pratonton ditutup jika ada potongan disimpan ke rekod. */
async function generate(d, onSaved) {
  const ids = [...S.selected];
  const data = await call('senaraiData', { staff_ids: ids });
  const title = docTitle(false);
  const jobs = [];
  let disimpan = false;
  const rekod = (nama, action, asas) => ({ nama, hantar: async (fail) => { await call(action, { ...asas, ...fail }); disimpan = true; } });
  const slot = (key, label, person, nama, payload, simpan) => {
    const fr = frame({ key, title: `${person} · ${label}` });
    jobs.push({ fr, nama, payload, ...simpan });
    return box(label, fr.node);
  };
  /** Kad dua muka: dua bingkai. sisi: [medan, payload, ada] untuk depan dan belakang. */
  const pairSlot = (key, label, person, nama, sisi, simpan, ic) => {
    const { node, ...pair } = framePair(key, `${person} · ${nama}`, ic);
    jobs.push({ pair, nama: label, rekod: simpan, dua: sisi.map((x) => x[0]),
      sisi: sisi.map(([medan, payload, ada], i) => ada && { medan, payload, nama: nama + (i ? ' belakang' : ' depan') }).filter(Boolean) });
    return box(label, node);
  };
  const cover = el('section', { class: 'sk-pg cover' }, header(data.syarikat), el('div', { class: 'sk-title' }, title),
    el('table', { class: 'sk-tbl' },
      el('thead', null, el('tr', null, [['NO.', '5%'], ['NAME'], ['DESIGNATION'], ['CIDB EXPIRED DATE', '13%'], ['IC NO.', '16%'], ['CERT NO', '19%']]
        .map(([h, w]) => el('th', w ? { style: 'width:' + w } : null, h)))),
      el('tbody', null, data.staf.map((s, i) => el('tr', null,
        el('td', null, `${i + 1}.`), el('td', { class: 'l' }, s.nama), el('td', null, s.designation || '-'),
        el('td', null, s.sijil.CIDB.expiry ? fmtMY(s.sijil.CIDB.expiry) : '-'), el('td', null, s.ic_no || '-'),
        el('td', null, [...new Set(s.chargeman.map((c) => c.competency_no).filter(Boolean))].join(' / ') || '-'))))));
  const people = data.staf.map((s, i) => {
    const person = `${i + 1}. ${s.nama}`;
    const sid = s.staff_id;
    const boxes = [pairSlot('ic:' + sid, 'Salinan IC', person, 'IC', [['ic_depan', { jenis: 'ic_depan', staff_id: sid }, s.ic_depan], ['ic_belakang', { jenis: 'ic_belakang', staff_id: sid }, s.ic_belakang]],
      rekod(s.nama + ' (IC)', 'saveStaff', { staff_id: sid, nama: s.nama }), true)];
    d.jenis_sijil.filter((t) => S.opts.has(t.key)).forEach((t) => {
      const c = s.sijil[t.key];
      const payload = { jenis: 'sijil', sijil: t.key, staff_id: sid };
      const simpan = rekod(`${s.nama} (${t.label})`, 'saveStaffCert', { staff_id: sid, jenis: t.key, expiry_date: c.expiry });
      if (!c.ada_fail && !(t.dua && c.ada_fail_belakang)) boxes.push(box(t.label, missing('Tiada lampiran ' + t.label)));
      else if (t.dua) boxes.push(pairSlot(`sijil:${sid}:${t.key}`, t.label, person, t.label, [['fail', payload, c.ada_fail], ['fail_belakang', { ...payload, belakang: true }, c.ada_fail_belakang]], simpan));
      else boxes.push(slot(`sijil:${sid}:${t.key}`, t.label, person, t.label, payload, { medan: 'fail', rekod: simpan }));
    });
    if (S.opts.has('CM')) s.chargeman.forEach((c) => {
      const lbl = `Lesen Chargeman — ${c.solar_farm}${c.competency_no ? ' (' + c.competency_no + ')' : ''}`;
      boxes.push(c.ada_fail ? slot('cm:' + c.chargeman_id, lbl, person, 'Chargeman', { jenis: 'chargeman', id: c.chargeman_id },
        c.expiry ? { medan: 'dokumen', rekod: rekod(`${s.nama} (Chargeman ${c.solar_farm})`, 'saveChargeman', { chargeman_id: c.chargeman_id, staff_id: c.staff_id, nama: c.nama, solar_farm: c.solar_farm, competency_no: c.competency_no, catatan: c.catatan, expiry_date: c.expiry }) } : null) : box(lbl, missing('Tiada lampiran Chargeman')));
    });
    return el('section', { class: 'sk-pg person' }, header(data.syarikat), el('div', { class: 'sk-ptitle' }, person), boxes);
  });
  // Sistem lama frameHtml(): jarak atas + kaki "Copyright by Voltake" berulang pada setiap halaman cetak
  const pages = el('table', { id: 'sk-print', class: 'print-frame' },
    el('thead', null, el('tr', null, el('td', null, el('div', { class: 'fr-top' })))),
    el('tfoot', null, el('tr', null, el('td', null, el('div', { class: 'fr-foot' }, 'Copyright by Voltake')))),
    el('tbody', null, el('tr', null, el('td', null, cover, people))));

  const urls = [];
  const view = openPreview({ pages, urls, frames: jobs.flatMap((j) => (j.pair ? [j.pair.a, j.pair.b] : [j.fr])), docName: `${title} (${formatDate(S.job.tarikh).replaceAll('/', '-')})`, onClose: () => { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); if (disimpan) onSaved(); } });
  const log = call('logJob', { kerja: S.job.kerja, tempat: S.job.tempat, tarikh: S.job.tarikh, staff_ids: ids, sijil: [...S.opts] })
    .then((j) => ` · direkod ${j.job_id}`, () => '');   // log tak kritikal (sistem lama sama)
  let done = 0;
  let gagal = 0;
  const tick = () => view.status(`Memuatkan gambar ${done}/${jobs.length}...`);
  tick();
  const queue = [...jobs];
  const worker = async () => {
    while (queue.length && !view.closed()) {
      if (!(await fill(queue.shift(), view, urls))) gagal++;
      done++;
      tick();
    }
  };
  // Tak ditunggu oleh butang Jana: pratonton dah terbuka dan boleh ditutup semasa gambar dimuatkan
  Promise.all(Array.from({ length: SERENTAK }, worker)).then(async () => {
    if (view.closed()) { urls.splice(0).forEach((u) => URL.revokeObjectURL(u)); return; }
    view.ready();
    view.status(`${data.staf.length} personel · ${jobs.length} lampiran${gagal ? ` · ${gagal} tidak dapat dipaparkan (lihat kotak merah)` : ' · klik gambar untuk potong / laras'}${await log}`);
  });
}

// ------------------------------------------------------------------ log (sistem lama: Job_Log)
export async function renderJobLog(view) {
  const jobs = await call('listJobs');
  append(view,
    el('div', { class: 'row' }, el('a', { class: 'btn btn-ghost btn-sm', href: '#/senarai' }, icon('arrow-left'), 'Senarai Kerja')),
    el('h2', null, 'Log Senarai Kerja'),
    jobs.length ? el('div', { class: 'table-wrap responsive' }, el('table', { class: 'table' },
      el('thead', null, el('tr', null, ['Tarikh kerja', 'Tajuk', 'Bil.', 'Staf', 'Dibuat'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', null, jobs.map((j) => el('tr', null,
        el('td', { 'data-label': 'Tarikh kerja' }, formatDate(j.tarikh)),
        el('td', { 'data-label': 'Tajuk' }, j.tajuk),
        el('td', { 'data-label': 'Bil.', class: 'num' }, String(j.bil_orang)),
        el('td', { 'data-label': 'Staf' }, j.staff_ids),
        el('td', { 'data-label': 'Dibuat' }, `${j.dibuat_oleh_nama || '-'} · ${formatDateTime(j.created_at)}`))))))
      : emptyState('scroll-text', 'Belum ada Senarai Kerja dijana.'));
}
