// mula.js - percubaan Checklist Chargeman: tiada login, tiada server. Tukar role, putuskan line, lihat emel, kosongkan data.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDateTime, todayIso } from '/shared/lib/format.js';
import { icon, toast, openModal, confirmDialog, busy, emptyState } from '/shared/ui/components.js';
import { ApiError } from '/shared/lib/api.js';
import { bukaBackend } from './gas-browser.js';
import { isiContoh, PENGGUNA, penggunaGas } from './seed.js';
import { mula } from '../web/app.js';
import { mingguIso, tambahHari } from '../web/fields.js';

const ambil = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const letak = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storan disekat */ } };
let B, role = PENGGUNA[ambil('ck-cuba-role')] ? ambil('ck-cuba-role') : 'pic', putus = ambil('ck-cuba-putus') === '1';
const online = () => navigator.onLine && !putus;
const tunggu = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(action, payload) {
  if (!online()) throw new ApiError(0, 'Tiada sambungan internet');
  await tunggu(120);
  if (!online()) throw new ApiError(0, 'Tiada sambungan internet');
  const n = B.emel.length;
  const r = await B.panggil(action, payload, penggunaGas(role));
  if (B.emel.length > n) { lukisEmel(); toast('Emel alert dijana. Tekan "Emel" di atas untuk baca. Tiada emel sebenar dihantar.', 'info', 7000); }
  return r;
}

const bEmel = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => paparEmel() });
const lukisEmel = () => append(clear(bEmel), icon('mail'), `Emel (${B.emel.length})`);
function paparEmel() {
  const l = [...B.emel].sort((a, b) => b.pada - a.pada);
  openModal({ title: 'Emel yang akan dihantar', wide: true, body: el('div', { class: 'stack' }, el('p', { class: 'caption' }, 'Percubaan: emel dipapar di sini sahaja, tak dihantar ke sesiapa.'),
    l.length ? l.map((m, i) => el('details', { class: 'ck-buka', open: i === 0 }, el('summary', null, el('span', { class: 'grow' }, m.subject, el('span', { class: 'caption', style: 'display:block' }, formatDateTime(new Date(m.pada).toISOString())))), el('p', { class: 'caption' }, 'Kepada: ' + m.to), el('pre', { class: 'cuba-emel' }, m.body))) : emptyState('mail', 'Belum ada emel.')) });
}

function alatan() {
  const w = mingguIso(todayIso()).mula, jumaat = tambahHari(w, 4), isnin = tambahHari(w, 7);
  const jalan = (hari, teks) => { const b = el('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: () => busy(b, async () => { const n = B.emel.length; await B.semakMinggu(hari); lukisEmel(); m.close(); if (B.emel.length > n) paparEmel(); else toast('Tiada emel: semua plant sudah ada checklist minggu itu.', 'success'); }) }, teks); return b; };
  const m = openModal({ title: 'Alatan percubaan', body: el('div', { class: 'stack' },
    el('p', { class: 'muted' }, 'Dalam sistem sebenar semakan ini jalan sendiri setiap pagi jam 9.'),
    jalan(jumaat, 'Jalankan peringatan Jumaat minggu ini'), jalan(isnin, 'Jalankan semakan Isnin depan (minggu terlepas)'),
    el('p', { class: 'muted' }, 'Kosongkan semua data percubaan dalam peranti ini dan mula semula dengan data contoh.'),
    el('button', { type: 'button', class: 'btn btn-danger btn-block', onclick: async () => {
      if (!(await confirmDialog('Kosongkan data percubaan?', 'Semua checklist, draf dan gambar percubaan dalam peranti ini akan dipadam.', { danger: true, okLabel: 'Kosongkan' }))) return;
      await B.kosongkan();
      await new Promise((r) => { const q = indexedDB.deleteDatabase('voltake-checklist'); q.onsuccess = q.onerror = q.onblocked = r; });
      location.hash = '#/'; location.reload();
    } }, 'Kosongkan data')) });
}

function bar() {
  const sel = el('select', { class: 'input', 'aria-label': 'Role percubaan' }, Object.entries(PENGGUNA).map(([k, u]) => el('option', { value: k }, 'Sebagai ' + u.label)));
  sel.value = role;
  sel.addEventListener('change', async () => { role = sel.value; letak('ck-cuba-role', role); history.replaceState(null, '', '#/'); await jalankan(); });
  const c = el('input', { type: 'checkbox', id: 'cuba-line' });
  c.checked = putus;
  c.addEventListener('change', () => { putus = c.checked; letak('ck-cuba-putus', putus ? '1' : '0'); window.dispatchEvent(new Event(putus ? 'offline' : 'online')); });
  lukisEmel();
  return el('div', { class: 'cuba-bar' }, el('div', { class: 'container' }, el('strong', null, 'PERCUBAAN'), sel, el('label', { class: 'check', for: 'cuba-line' }, c, 'Tiada line'), bEmel, el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: alatan }, icon('wrench'), 'Alatan')));
}

const jalankan = () => { const u = PENGGUNA[role]; return mula({ me: { staff: { nama: u.nama, email: u.email } }, roles: u.roles, superadmin: false, call, online }); };

(async () => {
  try {
    B = await bukaBackend();
    if (B.baru) { document.getElementById('main').prepend(el('p', { class: 'muted' }, 'Menyediakan data contoh...')); await isiContoh(B); }
    document.body.prepend(el('header', { class: 'vp-header' }, el('div', { class: 'bar' }, el('span', { class: 'vp-brand' }, el('img', { src: '/icons/logo-mark.png', alt: '', width: 38, height: 38 }), 'Voltake'), el('span', { class: 'vp-crumb' }, '/ Checklist Chargeman'), el('div', { class: 'vp-nav-slot' }))));
    document.querySelector('.vp-header').after(bar());
    await jalankan();
    try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch { /* tiada service worker di sini */ }
  } catch (e) {
    console.error(e);
    clear(document.getElementById('main')).append(el('div', { class: 'alert alert-danger' }, 'Percubaan tak dapat dimulakan: ' + e.message + '. Buka guna Chrome atau Safari biasa, bukan mod private.'));
  }
})();
