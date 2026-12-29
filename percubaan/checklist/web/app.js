// app.js - modul Checklist Chargeman: S-90 Utama, router dan barisan hantar (PRD modul F-90 hingga F-100).
// mula({ me, roles, superadmin, call }) dipanggil oleh main.js (portal) atau simulasi/mula.js (percubaan).
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, confirmDialog, busy, badge, emptyState, renderModuleNav } from '/shared/ui/components.js';
import { mingguIso } from './fields.js';
import { drafts, jobs, cache, buangDraf, mintaKekal } from './store.js';
import { hantarSemua, senaraiKerja, bukaSemula } from './outbox.js';
import { renderIsi, renderSemak, draftBaharu, siapSimpan } from './form.js';
import { renderSenarai, renderButiran, statusBadge } from './list.js';
import { renderIsu } from './issues.js';
import { renderTrend } from './trend.js';
import { renderPlants, renderPlant } from './plants.js';

let app, view;
const kemajuan = { teks: '', id: '' };

export async function mula({ me, roles, superadmin, call, online = () => navigator.onLine }) {
  const ada = (...r) => superadmin || r.some((x) => roles.includes(x));
  app = { me, call, online, userKey: String(me.staff.email).toLowerCase(), bolehIsi: ada('pic', 'admin'), bolehPantau: ada('manager', 'admin'), admin: ada('admin'), muatSemula: () => route(), hantar, segarPek };
  const main = document.getElementById('main');
  clear(main);
  main.removeAttribute('aria-busy');
  const nav = [
    { href: '#/', label: 'Utama', ikon: 'house', match: (h) => /^#\/?($|isi|semak|hantar)/.test(h) },
    { href: '#/rekod', label: 'Rekod', ikon: 'scroll-text', match: (h) => h.startsWith('#/rekod') },
    { href: '#/isu', label: 'Isu', ikon: 'triangle-alert', match: (h) => h.startsWith('#/isu') },
    { href: '#/trend', label: 'Trend', ikon: 'trending-up', match: (h) => h.startsWith('#/trend') },
  ];
  if (app.admin) nav.push({ href: '#/plant', label: 'Plant', ikon: 'zap', match: (h) => h.startsWith('#/plant') });
  document.querySelector('.module-nav')?.remove();
  renderModuleNav(main, nav);
  view = el('div', { class: 'stack ck' });
  main.append(view);
  if (!mula.sedia) {
    mula.sedia = true;
    window.addEventListener('hashchange', () => route());
    window.addEventListener('online', () => { hantar(); if (diUtama()) route(); });
    window.addEventListener('offline', () => { if (diUtama()) route(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') hantar(); });
    setInterval(() => hantar(), 60000);
  }
  if (app.bolehIsi) mintaKekal();
  await route();
  hantar();
}
const diUtama = () => /^#?\/?$/.test(location.hash) || location.hash === '#/';

let giliran = 0;
async function route() {
  const n = ++giliran;
  const h = location.hash || '#/';
  const [laluan, q] = h.slice(1).split('?');
  const p = laluan.split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(q || '');
  const baru = el('div', { class: 'stack' });
  clear(view).append(baru);
  window.scrollTo(0, 0);
  document.body.classList.toggle('ck-borang', p[0] === 'isi' || p[0] === 'semak');
  try {
    if (p[0] === 'isi' && app.bolehIsi) await renderIsi(baru, app, p[1], params);
    else if (p[0] === 'semak' && app.bolehIsi) await renderSemak(baru, app, p[1]);
    else if (p[0] === 'hantar') await renderHantar(baru, p[1]);
    else if (p[0] === 'rekod' && p[1]) await renderButiran(baru, app, p[1], params.get('v'));
    else if (p[0] === 'rekod') await renderSenarai(baru, app, params);
    else if (p[0] === 'isu') await renderIsu(baru, app, params);
    else if (p[0] === 'trend') await renderTrend(baru, app, params);
    else if (p[0] === 'plant' && app.admin) await (p[1] ? renderPlant(baru, app, p[1]) : renderPlants(baru, app));
    else await renderUtama(baru);
  } catch (e) {
    if (n !== giliran || e.status === 401) return;
    append(clear(baru), el('div', { class: 'alert alert-danger' }, icon('triangle-alert'), e.status === 0 ? 'Tiada sambungan. Skrin ini perlukan internet. Checklist masih boleh diisi dari Utama.' : e.message), el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn', onclick: () => route() }, 'Cuba lagi'), el('a', { class: 'btn btn-secondary', href: '#/' }, 'Ke Utama')));
  }
}

// ------------------------------------------------------------------ cache untuk offline
const kunci = (k) => k + ':' + app.userKey;
async function dariCache(k, action) {
  try {
    const data = await app.call(action);
    try { await cache.put({ id: kunci(k), data, pada: Date.now() }); } catch { /* storan disekat: teruskan */ }
    return { data, segar: true };
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw e;
    const c = await cache.get(kunci(k)).catch(() => null);
    if (c) return { data: c.data, pada: c.pada, segar: false };
    throw e;
  }
}
const segarPek = () => dariCache('pek', 'getOfflinePack');

// ------------------------------------------------------------------ S-90
async function renderUtama(host) {
  append(host, el('div', { class: 'skeleton', style: 'height:140px' }));
  await siapSimpan();
  let home = null, pek = null, ralat = null;
  const [a, b] = await Promise.allSettled([dariCache('utama', 'getHome'), app.bolehIsi ? segarPek() : null]);
  if (a.status === 'fulfilled') home = a.value; else ralat = a.reason;
  if (b.status === 'fulfilled') pek = b.value;
  if (ralat && ralat.status === 403) throw ralat;
  const kerja = app.bolehIsi ? await senaraiKerja(app.userKey) : [];
  const draf = app.bolehIsi ? (await drafts.all()).filter((d) => d.user_key === app.userKey && d.status === 'draf').sort((x, y) => y.diubah - x.diubah) : [];
  const w = mingguIso(todayIso());
  clear(host);
  append(host,
    el('div', { class: 'row-between' }, el('div', null, el('h1', { style: 'margin:0' }, `Minggu ${w.minggu}`), el('span', { class: 'caption' }, `${formatDate(w.mula)} hingga ${formatDate(new Date(Date.parse(w.mula) + 6 * 864e5).toISOString().slice(0, 10))}`))),
    !app.online() || (home && !home.segar) ? el('div', { class: 'alert alert-warning' }, icon('wifi-off'), `Tiada line. ${home?.pada ? 'Maklumat pada ' + new Date(home.pada).toLocaleString('ms-MY', { dateStyle: 'short', timeStyle: 'short' }) + '. ' : ''}${pek ? 'Checklist masih boleh diisi.' : ''}`) : null,
    kerja.length ? barisan(kerja) : null,
    draf.length ? el('section', { class: 'card ck-kad' }, el('h3', null, `Draf dalam peranti (${draf.length})`), el('ul', { class: 'ck-tandaan' }, draf.map((d) => el('li', null, el('div', { class: 'grow' }, el('strong', null, d.plant_nama), el('div', { class: 'caption' }, `${d.mod === 'betul' ? 'Pembetulan ' + d.checklist_id : 'Checklist ' + formatDate(d.tarikh)}, diubah ${new Date(d.diubah).toLocaleString('ms-MY', { dateStyle: 'short', timeStyle: 'short' })}`), d.ralat ? el('div', { class: 'caption ck-ralat' }, 'Perlu tindakan: ' + d.ralat) : null),
      el('a', { class: 'btn btn-sm', href: d.ralat ? '#/semak/' + d.id : `#/isi/${d.id}?l=info` }, 'Sambung'),
      el('button', { type: 'button', class: 'btn btn-ghost icon-btn', 'aria-label': 'Buang draf ' + d.plant_nama, onclick: async () => { if (await confirmDialog('Buang draf?', 'Semua bacaan dan gambar dalam draf ini akan hilang.', { danger: true, okLabel: 'Buang draf' })) { await buangDraf(d.id); route(); } } }, icon('x')))))) : null);
  if (!home) { append(host, emptyState('wifi-off', ralat.status === 0 ? 'Buka modul ini sekali semasa ada internet.' : ralat.message, el('button', { type: 'button', class: 'btn', onclick: () => route() }, 'Cuba lagi'))); return; }
  const plants = home.data.plants.filter((p) => p.status === 'aktif');
  if (!plants.length) { append(host, emptyState('zap', app.admin ? 'Belum ada plant aktif. Tambah plant dalam menu Plant.' : 'Belum ada plant aktif. Hubungi Admin Checklist.')); return; }
  append(host, el('div', { class: 'ck-lebar' }, plants.map((p) => kadPlant(p, pek && pek.data.plants.find((x) => x.plant.plant_code === p.plant_code), draf, kerja))));
}

function kadPlant(p, pek, draf, kerja) {
  const kini = p.minggu[0], lepas = p.minggu[1];
  const status = !kini ? 'Belum' : kini.status === 'Belum' && lepas?.status === 'Lewat' ? 'Lewat' : kini.status;
  const terlepas = p.minggu.filter((m) => m.status === 'Lewat').length;
  return el('section', { class: 'card ck-kad' },
    el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, p.nama), statusBadge(status)),
    el('div', { class: 'ck-jalur', role: 'img', 'aria-label': `8 minggu terakhir: ${p.minggu.filter((m) => m.status === 'Dihantar').length} dihantar, ${terlepas} terlepas` }, [...p.minggu].reverse().map((m) => el('span', { class: m.status.replace(' ', '-').toLowerCase(), title: `Minggu ${m.minggu}: ${m.status}` }, String(m.minggu)))),
    el('p', { class: 'caption' }, p.akhir ? ['Terakhir ', el('a', { href: '#/rekod/' + p.akhir.checklist_id }, formatDate(p.akhir.tarikh)), ` oleh ${p.akhir.pic}, ${p.akhir.bil_flag} bertanda`] : 'Belum ada checklist', terlepas ? `. ${terlepas} minggu terlepas` : '', p.isu_terbuka ? ['. ', el('a', { href: '#/isu?plant=' + p.plant_code }, `${p.isu_terbuka} isu terbuka`)] : ''),
    app.bolehIsi ? el('button', { type: 'button', class: 'btn btn-block', disabled: !pek, onclick: () => mulaChecklist(pek, draf, kerja) }, icon('clipboard-check'), 'Mula checklist') : null,
    app.bolehIsi && !pek ? el('p', { class: 'caption' }, 'Config belum dimuat dalam peranti. Buka semula semasa ada internet.') : null);
}

async function mulaChecklist(pek, draf, kerja) {
  const buat = async () => { try { const d = await draftBaharu(app, pek); location.hash = `#/isi/${d.id}?l=info`; } catch { toast('Peranti tak benarkan simpanan. Semak ruang telefon atau keluar dari mod private.', 'danger', 9000); } };
  const w = mingguIso(todayIso());
  const lama = draf.find((d) => d.plant_code === pek.plant.plant_code && d.mod !== 'betul');
  const rekod = pek.rekod.find((r) => r.tahun === w.tahun && r.minggu === w.minggu);
  const tunggu = kerja.find((k) => k.label.startsWith(pek.plant.nama + ' '));
  if (lama) return openModal({ title: 'Ada draf yang belum siap', body: el('p', null, `Draf ${pek.plant.nama} bertarikh ${formatDate(lama.tarikh)} masih ada dalam peranti ini.`), actions: [{ label: 'Mula baharu', class: 'btn-secondary', onClick: ({ close }) => { close(); buat(); } }, { label: 'Sambung draf', onClick: ({ close }) => { close(); location.hash = `#/isi/${lama.id}?l=info`; } }] });
  if (rekod || tunggu) return openModal({ title: 'Minggu ini sudah ada checklist', body: el('p', null, rekod ? `Dihantar oleh ${rekod.pic} pada ${formatDate(rekod.tarikh)}.` : 'Satu checklist plant ini sedang menunggu untuk dihantar dari peranti anda.'),
    actions: [rekod ? { label: 'Buka rekod itu', class: 'btn-secondary', onClick: ({ close }) => { close(); location.hash = '#/rekod/' + rekod.checklist_id; } } : { label: 'Batal', class: 'btn-secondary' }, { label: 'Teruskan juga', onClick: ({ close }) => { close(); buat(); } }] });
  return buat();
}

// ------------------------------------------------------------------ barisan hantar
const statusKerja = (j) => (j.status === 'tindakan' ? badge('Perlu tindakan', 'danger') : j.status === 'menghantar' ? badge(kemajuan.id === j.id && kemajuan.teks ? kemajuan.teks : 'Menghantar', 'info') : badge('Belum hantar', 'warning'));
function barisan(kerja) {
  const b = el('button', { type: 'button', class: 'btn btn-sm', onclick: () => busy(b, () => hantar(true)) }, icon('refresh-cw'), 'Hantar sekarang');
  return el('section', { class: 'card ck-kad ck-barisan' }, el('div', { class: 'row-between' }, el('h3', { style: 'margin:0' }, `Belum dihantar (${kerja.length})`), b),
    el('p', { class: 'caption' }, 'Selamat dalam telefon ini. Dihantar sendiri bila ada line dan app dibuka.'),
    el('ul', { class: 'ck-tandaan' }, kerja.map((j) => el('li', { dataset: { kerja: j.id } }, el('div', { class: 'grow' }, el('strong', null, j.label.replace(/(\d{4})-(\d\d)-(\d\d)$/, '$3/$2/$1')), el('div', { class: 'caption' }, j.ralat || (j.cuba_pada ? 'Cubaan akhir ' + new Date(j.cuba_pada).toLocaleTimeString('ms-MY', { timeStyle: 'short' }) : 'Menunggu line'))), el('span', { class: 'ck-st' }, statusKerja(j)), j.status === 'tindakan' ? tindakan(j) : null))));
}
function tindakan(j) {
  if (j.langkah === 'data') return el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => betulkanDraf(j) }, 'Betulkan');
  return el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async () => { if (await confirmDialog('Buang dari peranti?', `Bacaan sudah diterima server (${j.checklist_id}). Gambar yang belum sampai akan hilang.`, { danger: true, okLabel: 'Buang' })) { await buangDraf(j.id); route(); } } }, 'Buang');
}
/** Buka semula draf yang ditolak, dengan bacaan terdahulu dan isu terkini dari server. */
async function betulkanDraf(j) {
  const d = await bukaSemula(j);
  if (!d) return route();
  try {
    const pek = (await segarPek()).data.plants.find((x) => x.plant.plant_code === d.plant_code);
    if (pek) await drafts.put({ ...d, lepas: pek.lepas, isu_lama: pek.isu });
  } catch { /* guna cache dalam draf */ }
  location.hash = '#/semak/' + d.id;
}

async function lukisKerja() {
  for (const j of await senaraiKerja(app.userKey)) {
    const s = document.querySelector(`[data-kerja="${CSS.escape(j.id)}"] .ck-st`);
    if (s) clear(s).append(statusKerja(j));
  }
}

let hantarLagi = null;
async function hantar(manual = false) {
  if (!app.bolehIsi || !app.online()) { if (manual) toast('Masih tiada line.', 'warning'); return; }
  if (hantarLagi) return hantarLagi;
  if (!(await senaraiKerja(app.userKey)).length) return;
  hantarLagi = hantarSemua({
    call: app.call, userKey: app.userKey, manual,
    onKemajuan: (t, j) => { kemajuan.teks = t; kemajuan.id = j ? j.id : ''; const n = document.getElementById('ck-kemajuan'); if (n && t) n.textContent = t + '...'; lukisKerja(); },
    onSelesai: (j, r) => {
      if (j.pendua?.length) toast(`Dihantar. Plant ini sudah ada checklist minggu sama oleh ${j.pendua[0].pic}.`, 'warning', 9000);
      else toast(`${r.checklist_id} dihantar.`, 'success');
      if (location.hash === '#/hantar/' + j.id) location.hash = '#/rekod/' + r.checklist_id;
      else if (diUtama()) route();
      segarPek().catch(() => {});
    },
    onGagal: (j) => { if (location.hash !== '#/hantar/' + j.id) toast(`${j.label}: perlu tindakan.`, 'danger', 7000); },
  }).finally(() => { hantarLagi = null; if (diUtama()) route(); else if (location.hash.startsWith('#/hantar/')) route(); });
  return hantarLagi;
}

async function renderHantar(host, id) {
  const j = await jobs.get(id);
  if (!j) { append(host, el('div', { class: 'alert alert-info' }, 'Tiada apa yang menunggu.'), el('a', { class: 'btn', href: '#/' }, 'Ke Utama')); return; }
  const sibuk = j.status === 'menghantar' || !j.cuba_pada;
  append(host, el('section', { class: 'card ck-kad ck-hantar' }, icon(j.status === 'tindakan' ? 'triangle-alert' : 'upload', 'icon-lg'),
    el('h2', null, j.status === 'tindakan' ? 'Perlu tindakan' : sibuk ? 'Menghantar checklist' : 'Belum dapat dihantar'),
    el('p', { id: 'ck-kemajuan', role: 'status' }, j.ralat || 'Memulakan...'),
    el('p', { class: 'caption' }, 'Data sudah selamat dalam telefon. Anda boleh tutup skrin ini; penghantaran disambung bila app dibuka.'),
    el('div', { class: 'row', style: 'justify-content:center' }, el('a', { class: 'btn btn-secondary', href: '#/' }, 'Ke Utama'), j.status === 'tindakan' ? tindakan(j) : sibuk ? null : el('button', { type: 'button', class: 'btn', onclick: () => hantar(true) }, 'Cuba lagi'))));
  if (sibuk && !hantarLagi) hantar();
}
