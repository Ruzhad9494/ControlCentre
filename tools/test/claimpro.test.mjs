// Ujian Fasa 2B: ClaimPro (IPD seksyen 6 + peraturan asingan tugas).
import test from 'node:test';
import assert from 'node:assert/strict';
import { signEnvelope } from '../../functions/_lib/sign.js';
import { setupClaimProGas, CLAIMPRO_SECRET, PNG_B64, PDF_B64 } from './helpers.mjs';

const U = {
  ali: { email: 'ali@gmail.com', nama: 'Ali Technician', staff_id: 'VE10', department: 'OMP', roles: ['staff'] },
  abu: { email: 'abu@gmail.com', nama: 'Abu Engineer', staff_id: 'VE11', department: 'OMP', roles: ['staff'] },
  hr: { email: 'hr@voltake.com', nama: 'Siti HR', staff_id: 'VE20', department: 'HR', roles: ['staff', 'admin'] },
  hr2: { email: 'hr2@voltake.com', nama: 'Rina HR', staff_id: 'VE21', department: 'HR', roles: ['staff', 'admin'] },
  head: { email: 'head@voltake.com', nama: 'Head HR', staff_id: 'VE30', department: 'HR', roles: ['staff', 'ketua'] },
  sp: { email: 'sp@voltake.com', nama: 'Head Strategic', staff_id: 'VE31', department: 'STRATEGIC', roles: ['staff'] },
  sup: { email: 'boss@voltake.com', nama: 'Superadmin', staff_id: 'VE01', department: 'MGMT', roles: ['superadmin', 'staff'] },
  view: { email: 'v@voltake.com', nama: 'Viewer', staff_id: 'VE02', department: 'MGMT', roles: ['viewer'] },
  none: { email: 'x@voltake.com', nama: 'Tiada', staff_id: 'VE03', department: 'ACCOUNT', roles: [] },
};
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() + 8 * 3600e3 - n * 864e5).toISOString().slice(0, 10);

// Resit unik setiap kali (bait rawak di hujung fail): sistem kini menolak resit yang SAMA dalam dua tuntutan aktif
let seq = 0;
const uniq = (b64) => Buffer.concat([Buffer.from(b64, 'base64'), Buffer.from(`#${++seq}-${Math.random()}`)]).toString('base64');
const png = () => uniq(PNG_B64);
const pdf = () => uniq(PDF_B64);
const FORM = { tarikh: daysAgo(1), jenis: 'Perjalanan', pax: 2, keterangan: 'Makan tengah hari site', amaun_rm: 48.5, get resit() { return { data: png() }; } };

async function call(gas, user, action, payload) {
  const body = JSON.stringify(await signEnvelope(CLAIMPRO_SECRET, action, payload, user));
  return JSON.parse(gas.ctx.doPost({ postData: { contents: body } }).getContent());
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };

async function submitted(gas, user = U.ali, over = {}) {
  return ok(await call(gas, user, 'saveClaim', { ...FORM, ...over, hantar: true })).claim_id;
}

test('setupSystem: 7 tab, ClaimTypes, Settings & MealSessions di-seed, folder Drive, 3 trigger tanpa pendua', () => {
  const gas = setupClaimProGas();
  assert.deepEqual([...gas.spreadsheet.sheets.keys()].sort(), ['Approvals', 'AuditLog', 'ClaimTypes', 'Claims', 'MealSessions', 'Settings', '_Counters']);
  assert.deepEqual(gas.spreadsheet.getSheetByName('MealSessions').rows().map((r) => [r.kod, Number(r.kadar_rm), String(r.aktif)]),
    [['siang', 10, 'FALSE'], ['malam', 15, 'TRUE'], ['siang+malam', 25, 'FALSE']]);
  assert.deepEqual(gas.spreadsheet.getSheetByName('ClaimTypes').rows().map((r) => r.jenis), ['Perjalanan', 'Makan & Minum', 'Keraian', 'Penginapan', 'Perubatan', 'Lain-lain']);
  gas.ctx.setupSystem();
  gas.ctx.setupSystem();
  assert.deepEqual(gas.triggers.map((t) => t.handler).sort(), ['dailyArchive', 'dailyReminders', 'monthlyBezaReport']);
  const root = gas.ctx.DriveApp.getFolderById('claimpro-root');
  const base = root.folders.find((f) => f.name === 'ClaimPro');
  assert.deepEqual(base.folders.map((f) => f.name).sort(), ['Payments', 'Receipts']);
});

test('Role: tanpa role / viewer / bukan admin ditolak ikut action', async () => {
  const gas = setupClaimProGas();
  for (const u of [U.none, U.view]) assert.equal((await call(gas, u, 'listMyClaims', {})).status, 403);
  for (const a of ['listPending', 'decideClaim', 'listToPay', 'claimReport', 'saveClaimType']) {
    assert.equal((await call(gas, U.ali, a, { claim_id: 'CLM-2026-00001', keputusan: 'Lulus', jenis: 'X1' })).status, 403, a);
  }
});

test('Superadmin = pelulus ganti Head of HR (08/12/2026): boleh lulus staf HR & laporan, TAK boleh lulus tuntutan sendiri', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas);
  const hrClaim = await submitted(gas, U.hr);
  const own = await submitted(gas, U.sup);
  const pend = ok(await call(gas, U.sup, 'listPending', {}));
  assert.deepEqual(pend.map((c) => [c.claim_id, c.boleh_lulus]).sort(), [[id, true], [hrClaim, true], [own, false]].sort());
  assert.match(pend.find((c) => c.claim_id === own).sebab_tak_boleh, /sendiri/);
  assert.equal(ok(await call(gas, U.sup, 'decideClaim', { claim_id: hrClaim, keputusan: 'Lulus' })).status, 'Lulus', 'staf HR');
  assert.equal(ok(await call(gas, U.sup, 'decideClaim', { claim_id: id, keputusan: 'Lulus' })).status, 'Lulus');
  assert.equal((await call(gas, U.sup, 'decideClaim', { claim_id: own, keputusan: 'Lulus' })).status, 403, 'tuntutan sendiri');
  assert.equal((await call(gas, U.head, 'decideClaim', { claim_id: hrClaim, keputusan: 'Lulus' })).status, 409, 'sudah diputuskan');
  assert.equal(ok(await call(gas, U.head, 'decideClaim', { claim_id: own, keputusan: 'Lulus' })).status, 'Lulus', 'Head of HR lulus tuntutan superadmin');
  ok(await call(gas, U.sup, 'claimReport', {}));
  ok(await call(gas, U.sup, 'listToPay', {}));
  const r = await call(gas, U.hr, 'decideClaim', { claim_id: await submitted(gas, U.hr2), keputusan: 'Lulus' });
  assert.equal(r.status, 403);
  assert.match(r.error, /Head of HR atau superadmin/);
});

test('Resit pendua: fail sama ditolak dalam tuntutan aktif lain (mana-mana staf); Draf/Ditolak tak dikira; ID tak didedah kepada staf lain', async () => {
  const gas = setupClaimProGas();
  const same = png();
  const a = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: same }, hantar: true }));
  let r = await call(gas, U.ali, 'saveClaim', { ...FORM, amaun_rm: 12, resit: { data: same }, hantar: true });
  assert.equal(r.status, 409);
  assert.match(r.error, new RegExp(`tuntutan anda ${a.claim_id}`));
  r = await call(gas, U.abu, 'saveClaim', { ...FORM, resit: { data: same } });
  assert.equal(r.status, 409, 'staf lain juga dihalang, walau draf');
  assert.ok(!r.error.includes(a.claim_id), 'ID tuntutan staf lain tak didedah');
  assert.equal(gas.drive.files.size, 1, 'fail pendua tak disimpan ke Drive');
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: [{ data: same.slice(0) }, { data: same }] })).status, 400, 'dua kali dalam satu tuntutan');
  const audit = gas.spreadsheet.getSheetByName('AuditLog').rows().filter((x) => x.tindakan === 'DUPLICATE_RECEIPT');
  assert.equal(audit.length, 2);
  // Tuntutan asal ditolak -> resit boleh digunakan semula dalam tuntutan baharu
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: a.claim_id, keputusan: 'Ditolak', sebab: 'Tarikh salah' }));
  const b = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: same }, hantar: true }));
  // ...tapi tuntutan Ditolak itu tak boleh dihantar semula selagi resitnya digunakan tuntutan lain
  r = await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: a.claim_id, resit: undefined, hantar: true });
  assert.equal(r.status, 409);
  assert.match(r.error, new RegExp(b.claim_id));
  // Admin nampak ID + nama
  r = await call(gas, U.hr, 'saveClaim', { ...FORM, resit: { data: same } });
  assert.match(r.error, new RegExp(`${b.claim_id} \\(Ali Technician\\)`));
  const sh = gas.spreadsheet.getSheetByName('Claims');
  assert.match(sh.rows().find((x) => x.claim_id === b.claim_id).receipt_hashes, /^[0-9a-f]{64}$/);
});

test('Kemungkinan pendua: staf + tarikh + jenis + amaun sama ditanda untuk pelulus (bukan untuk staf)', async () => {
  const gas = setupClaimProGas();
  const a = await submitted(gas, U.ali);
  const b = await submitted(gas, U.ali);
  const c = await submitted(gas, U.ali, { amaun_rm: 10 });
  const d = await submitted(gas, U.abu);
  const pend = ok(await call(gas, U.hr, 'listPending', {}));
  const by = Object.fromEntries(pend.map((x) => [x.claim_id, x.pendua]));
  assert.deepEqual([by[a], by[b], by[c], by[d]], [[b], [a], [], []]);
  assert.deepEqual(ok(await call(gas, U.hr, 'getClaim', { claim_id: a })).pendua, [b]);
  assert.equal(ok(await call(gas, U.ali, 'getClaim', { claim_id: a })).pendua, undefined);
});

test('Auto-sah 14 hari: hanya bayaran PENUH; separa/tanpa bukti kekal Lulus; emel staf; Approvals oleh Sistem; 0 = matikan', async () => {
  const gas = setupClaimProGas();
  const full = await submitted(gas, U.ali);
  const part = await submitted(gas, U.abu);
  const nopay = await submitted(gas, U.ali, { amaun_rm: 20 });
  const fresh = await submitted(gas, U.abu, { amaun_rm: 30 });
  for (const id of [full, part, nopay, fresh]) ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  const B = { bukti: { data: PDF_B64 } };
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: full, ...B }));
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: part, jumlah_dibayar_rm: 20, ...B }));
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: fresh, ...B }));
  const sh = gas.spreadsheet.getSheetByName('Claims');
  const h = sh.header();
  const row = (id) => sh.data.find((x, i) => i > 0 && x[h.indexOf('claim_id')] === id);
  for (const id of [full, part]) {
    row(id)[h.indexOf('paid_recorded_at')] = new Date(Date.now() - 15 * 864e5).toISOString();
    row(id)[h.indexOf('paid_date')] = daysAgo(15);
  }
  const c0 = ok(await call(gas, U.ali, 'getClaim', { claim_id: full }));
  assert.equal(c0.auto_sah_pada, daysAgo(1), 'tarikh auto-sah dipapar kepada staf');
  assert.equal(ok(await call(gas, U.abu, 'getClaim', { claim_id: part })).auto_sah_pada, '', 'separa tak layak');
  setSetting(gas, 'auto_sah_hari', '0');
  assert.equal(gas.ctx.autoConfirmPaid_(gas.spreadsheet), 0, 'dimatikan');
  setSetting(gas, 'auto_sah_hari', '14');
  const mails = gas.mails.length;
  gas.ctx.dailyReminders();
  const after = Object.fromEntries([full, part, nopay, fresh].map((id) => [id, row(id)[h.indexOf('status')]]));
  assert.deepEqual(after, { [full]: 'Dibayar', [part]: 'Lulus', [nopay]: 'Lulus', [fresh]: 'Lulus' });
  const c = ok(await call(gas, U.ali, 'getClaim', { claim_id: full }));
  assert.equal(c.sah_auto, true);
  assert.equal(c.received_amount_rm, 48.5);
  assert.equal(c.received_date, daysAgo(15));
  assert.equal(c.beza_bayaran, false);
  assert.equal(c.sejarah.at(-1).oleh, 'Sistem (automatik)');
  assert.ok(gas.mails.slice(mails).some((m) => m.to === 'ali@gmail.com' && /disahkan automatik/.test(m.subject)));
  assert.equal(gas.ctx.autoConfirmPaid_(gas.spreadsheet), 0, 'tidak berulang');
});

test('listToPay semua:true termasuk Dibayar (tab Selesai/Semua) + tapis tarikh; jumlah kekal untuk Lulus sahaja', async () => {
  const gas = setupClaimProGas();
  const a = await submitted(gas, U.ali);
  const b = await submitted(gas, U.ali, { tarikh: '2025-01-05', amaun_rm: 10 });
  for (const id of [a, b]) ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  ok(await call(gas, U.ali, 'confirmReceived', { claim_id: b, received_date: today(), received_amount_rm: 10 }));
  assert.deepEqual(ok(await call(gas, U.hr, 'listToPay', {})).tuntutan.map((c) => c.claim_id), [a]);
  const all = ok(await call(gas, U.hr, 'listToPay', { semua: true }));
  assert.deepEqual(all.tuntutan.map((c) => c.claim_id).sort(), [a, b].sort());
  assert.equal(all.jumlah_rm, 48.5);
  assert.deepEqual(ok(await call(gas, U.hr, 'listToPay', { semua: true, dari: '2025-01-01', hingga: '2025-12-31' })).tuntutan.map((c) => c.claim_id), [b]);
  assert.equal((await call(gas, U.hr, 'listToPay', { dari: '05/01/2025' })).status, 400);
});

test('Hantar tuntutan: ID CLM-YYYY-NNNNN, identiti dari sesi, resit disimpan di Receipts/YYYY-MM, Approvals + emel admin', async () => {
  const gas = setupClaimProGas();
  const c = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, hantar: true, staff_email: 'boss@voltake.com', staff_name: 'Palsu', department: 'HR', status: 'Dibayar' }));
  assert.match(c.claim_id, /^CLM-\d{4}-00001$/);
  assert.equal(c.status, 'Dihantar');
  assert.equal(c.staff_name, 'Ali Technician');
  assert.equal(c.department, 'OMP');
  assert.equal(c.amaun_rm, 48.5);
  const row = gas.spreadsheet.getSheetByName('Claims').rows()[0];
  assert.equal(row.staff_email, 'ali@gmail.com', 'emel dari sesi, bukan input');
  const file = gas.drive.files.get(row.receipt_file_id);
  assert.match(file.getName(), new RegExp(`^${c.claim_id}_resit_\\d{8}-\\d{6}\\.png$`));
  const month = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 7);
  const rec = gas.ctx.DriveApp.getFolderById('claimpro-root').folders[0].folders.find((f) => f.name === 'Receipts');
  assert.ok(rec.folders.some((f) => f.name === month && f.files.length === 1));
  assert.deepEqual(gas.spreadsheet.getSheetByName('Approvals').rows().map((a) => [a.dari_status, a.ke_status]), [['Draf', 'Dihantar']]);
  assert.equal(gas.mails.length, 1);
  assert.equal(gas.mails[0].to, 'hr-claim@example.test');
  assert.ok(!gas.mails[0].body.includes('ali@gmail.com'), 'emel staf tak dalam emel admin');
  assert.ok(!JSON.stringify(c).includes('file-'), 'ID fail Drive tak didedah');
  assert.ok(!('staff_email' in c));
});

test('Validasi: tarikh masa depan, jenis tak sah, amaun, keterangan, pax, resit wajib, had jenis', async () => {
  const gas = setupClaimProGas();
  const bad = [
    { tarikh: daysAgo(-1) }, { tarikh: '2026-02-30' }, { tarikh: '2019-12-31' }, { jenis: 'Rahsia' }, { jenis: '' },
    { amaun_rm: 0 }, { amaun_rm: -5 }, { amaun_rm: 'abc' }, { amaun_rm: 2000000 }, { keterangan: '' }, { keterangan: 'x'.repeat(501) }, { pax: 0 }, { pax: 1.5 },
  ];
  for (const b of bad) assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, ...b, hantar: true })).status, 400, JSON.stringify(b));
  let r = await call(gas, U.ali, 'saveClaim', { ...FORM, resit: undefined, hantar: true });
  assert.equal(r.status, 400);
  assert.match(r.error, /Sekurang-kurangnya satu resit/);
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: undefined, hantar: false }));   // draf tanpa resit dibenarkan
  ok(await call(gas, U.hr, 'saveClaimType', { jenis: 'Perjalanan', had_rm: 30, perlu_resit: true, aktif: true }));
  r = await call(gas, U.ali, 'saveClaim', { ...FORM, amaun_rm: 48.5, hantar: true });
  assert.equal(r.status, 400);
  assert.match(r.error, /melebihi had/);
  ok(await call(gas, U.hr, 'saveClaimType', { jenis: 'Perjalanan', perlu_resit: false, aktif: true }));
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: undefined, hantar: true }));   // resit tak wajib lagi
  ok(await call(gas, U.hr, 'saveClaimType', { jenis: 'Perjalanan', perlu_resit: true, aktif: false }));
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, hantar: false })).status, 400, 'jenis tak aktif');
});

test('Fail: magic bytes disahkan (EXE bernama .jpg ditolak), 10MB, HEIC & PDF dibenarkan', async () => {
  const gas = setupClaimProGas();
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100, 1)]).toString('base64');
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { nama: 'resit.jpg', data: exe }, hantar: true })).status, 400);
  const html = Buffer.from('<html><script>alert(1)</script></html>  ').toString('base64');
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: html }, hantar: true })).status, 400);
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: '!!bukan base64!!' }, hantar: true })).status, 400);
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(10 * 1024 * 1024 + 10, 1)]).toString('base64');
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: big }, hantar: true })).status, 400, '>10MB');
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40, 0)]).toString('base64');
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: heic }, hantar: true }));
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: { data: pdf() }, hantar: true }));
  assert.equal(gas.drive.files.size, 2, 'tiada fail tertinggal dari percubaan ditolak');
});

test('Draf: simpan, tambah resit, buang resit tertentu (fail dibuang dari Drive), hantar; padam draf', async () => {
  const gas = setupClaimProGas();
  const d = ok(await call(gas, U.ali, 'saveClaim', FORM));
  assert.equal(d.status, 'Draf');
  const first = gas.spreadsheet.getSheetByName('Claims').rows()[0].receipt_file_id;
  const d2 = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: d.claim_id, amaun_rm: 60, resit: { data: pdf() } }));
  assert.equal(d2.amaun_rm, 60);
  assert.equal(d2.bil_resit, 2, 'resit baharu DITAMBAH (sehingga 10, ikut sistem lama)');
  const d2b = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: d.claim_id, amaun_rm: 60, resit: undefined, buang_resit: [0] }));
  assert.equal(d2b.bil_resit, 1);
  assert.equal(gas.drive.files.get(first).trashed, true, 'resit yang dibuang dialih ke tong sampah Drive');
  assert.equal(gas.mails.length, 0, 'draf tak hantar emel');
  const sent = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: d.claim_id, resit: undefined, hantar: true }));
  assert.equal(sent.status, 'Dihantar');
  assert.ok(sent.ada_resit, 'resit sedia ada kekal bila tak diganti');
  const d3 = ok(await call(gas, U.ali, 'saveClaim', FORM));
  ok(await call(gas, U.ali, 'deleteClaim', { claim_id: d3.claim_id }));
  assert.equal((await call(gas, U.ali, 'listMyClaims', {})).data.length, 1);
  assert.equal(gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === d3.claim_id).deleted, 'TRUE');
});

test('Cara lama: staf boleh betulkan/padam tuntutan Dihantar dan Ditolak; dikunci selepas Lulus', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas);
  const mails = gas.mails.length;
  const e = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: id, amaun_rm: 40, resit: undefined, hantar: false }));
  assert.equal(e.status, 'Dihantar', 'dibetulkan sebelum kelulusan: kekal Dihantar');
  assert.equal(e.amaun_rm, 40);
  assert.equal(e.boleh_ubah, true);
  assert.equal(gas.mails.length, mails, 'tiada emel berulang kepada admin');
  const sej = ok(await call(gas, U.ali, 'getClaim', { claim_id: id })).sejarah.at(-1);
  assert.equal(`${sej.dari}>${sej.ke}`, 'Dihantar>Dihantar');
  assert.match(sej.catatan, /amaun 48\.50 -> 40\.00/);
  // resit wajib kekal walaupun Dihantar
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: id, resit: undefined, buang_resit: true })).status, 400);

  // Ditolak -> dibetulkan -> hantar semula; kelulusan lama dikosongkan
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'Resit tak jelas' }));
  const back = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: id, resit: { data: pdf() }, hantar: true }));
  assert.equal(back.status, 'Dihantar');
  assert.equal(back.sebab_tolak, '');
  assert.equal(back.approved_by_name, '');
  assert.match(gas.mails.at(-1).subject, /menunggu kelulusan/);
  assert.ok(gas.spreadsheet.getSheetByName('AuditLog').rows().some((a) => a.tindakan === 'RESUBMIT'));

  // Ditolak -> simpan sebagai draf
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'Salah jenis' }));
  assert.equal(ok(await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: id, resit: undefined })).status, 'Draf');

  // Padam tuntutan Dihantar: resit ke tong sampah
  const id2 = await submitted(gas);
  const f2 = gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === id2).receipt_file_id;
  ok(await call(gas, U.ali, 'deleteClaim', { claim_id: id2 }));
  assert.equal(gas.drive.files.get(f2).trashed, true);
  assert.match(gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === id2).deleted_reason, /status Dihantar/);

  // Selepas Lulus: staf tak boleh ubah/padam
  const id3 = await submitted(gas);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id3, keputusan: 'Lulus' }));
  const l = ok(await call(gas, U.ali, 'getClaim', { claim_id: id3 }));
  assert.equal(l.boleh_ubah, false);
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: id3, amaun_rm: 1 })).status, 409);
  assert.equal((await call(gas, U.ali, 'deleteClaim', { claim_id: id3 })).status, 409);
});

test('Cara lama: Admin HR / Head of HR boleh ubah & padam tuntutan staf (apa-apa status) dengan sebab; ikut peraturan pelulus', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  const asHr = ok(await call(gas, U.hr, 'getClaim', { claim_id: id }));
  assert.equal(asHr.boleh_ubah, true);
  assert.equal(asHr.ubah_sebagai_admin, true);
  assert.equal((await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: id, amaun_rm: 45, resit: undefined })).status, 400, 'sebab wajib');
  const e = ok(await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: id, amaun_rm: 45, resit: undefined, hantar: true, sebab_ubah: 'Staf tersilap taip amaun' }));
  assert.equal(e.status, 'Lulus', 'status kekal');
  assert.equal(e.amaun_rm, 45);
  assert.equal(e.staff_name, 'Ali Technician', 'identiti staf kekal (bukan nama admin)');
  const row = gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === id);
  assert.equal(row.staff_email, 'ali@gmail.com');
  assert.equal(gas.mails.at(-1).to, 'ali@gmail.com');
  assert.match(gas.mails.at(-1).body, /Staf tersilap taip amaun/);
  assert.match(gas.mails.at(-1).body, /amaun 48\.50 -> 45\.00/);
  assert.ok(gas.spreadsheet.getSheetByName('AuditLog').rows().some((a) => a.tindakan === 'ADMIN_EDIT' && a.email === 'hr@voltake.com'));

  // Bayaran syarikat RM45 direkod -> amaun tak boleh diturunkan bawah jumlah dibayar
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: id, bukti: { data: PDF_B64 } }));
  assert.equal((await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: id, amaun_rm: 30, resit: undefined, sebab_ubah: 'cuba turun' })).status, 400);

  // Dibayar: admin ubah amaun -> beza_bayaran dikira semula
  ok(await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 45 }));
  const paid = ok(await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: id, amaun_rm: 50, resit: undefined, sebab_ubah: 'Pembetulan amaun' }));
  assert.equal(paid.status, 'Dibayar');
  assert.equal(paid.beza_bayaran, true);

  // Peraturan pelulus: Admin HR tak boleh ubah/padam claim rakan HR; Head of HR boleh
  const hrClaim = await submitted(gas, U.hr2);
  assert.equal((await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: hrClaim, sebab_ubah: 'xxx' })).status, 403);
  assert.equal((await call(gas, U.hr, 'deleteClaim', { claim_id: hrClaim, sebab: 'xxx' })).status, 403);
  assert.equal(ok(await call(gas, U.head, 'getClaim', { claim_id: hrClaim })).ubah_sebagai_admin, true);
  // Admin HR tak boleh ubah tuntutan sendiri selepas lulus (ikut peraturan pemilik)
  const own = await submitted(gas, U.hr);
  ok(await call(gas, U.head, 'decideClaim', { claim_id: own, keputusan: 'Lulus' }));
  assert.equal((await call(gas, U.hr, 'saveClaim', { ...FORM, claim_id: own, amaun_rm: 999, sebab_ubah: 'naik' })).status, 409);
  // Staf biasa tak boleh guna laluan admin
  assert.equal((await call(gas, U.abu, 'deleteClaim', { claim_id: id, sebab: 'xxx' })).status, 403);

  // Admin padam: sebab wajib, fail DISIMPAN (bukti), staf diemel
  assert.equal((await call(gas, U.head, 'deleteClaim', { claim_id: id })).status, 400);
  const fid = gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === id).receipt_file_id;
  ok(await call(gas, U.head, 'deleteClaim', { claim_id: id, sebab: 'Tuntutan berganda' }));
  const del = gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === id);
  assert.equal(del.deleted, 'TRUE');
  assert.match(del.deleted_reason, /Head HR: Tuntutan berganda/);
  assert.equal(gas.drive.files.get(fid).trashed, false, 'resit disimpan sebagai bukti');
  assert.match(gas.mails.at(-1).subject, /dipadam oleh HR/);
  assert.equal((await call(gas, U.ali, 'listMyClaims', {})).data.length, 0);
});

test('Senarai saya: terbaru dahulu walaupun cap masa sama', async () => {
  const gas = setupClaimProGas();
  const a = ok(await call(gas, U.ali, 'saveClaim', FORM)).claim_id;
  const b = ok(await call(gas, U.ali, 'saveClaim', FORM)).claim_id;
  const c = ok(await call(gas, U.ali, 'saveClaim', FORM)).claim_id;
  assert.deepEqual(ok(await call(gas, U.ali, 'listMyClaims', {})).map((x) => x.claim_id), [c, b, a]);
});

test('Skop data: staf A tak boleh getClaim/getFile/save/padam claim staf B (403); admin boleh baca semua', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali);
  assert.equal((await call(gas, U.abu, 'getClaim', { claim_id: id })).status, 403);
  assert.equal((await call(gas, U.abu, 'getFile', { claim_id: id, jenis: 'resit' })).status, 403);
  assert.equal((await call(gas, U.abu, 'saveClaim', { ...FORM, claim_id: id })).status, 403);
  assert.equal((await call(gas, U.abu, 'deleteClaim', { claim_id: id })).status, 403);
  assert.equal((await call(gas, U.abu, 'listMyClaims', {})).data.length, 0);
  assert.equal(ok(await call(gas, U.hr, 'getClaim', { claim_id: id })).claim_id, id);
  const f = ok(await call(gas, U.hr, 'getFile', { claim_id: id, jenis: 'resit' }));
  assert.equal(f.mime, 'image/png');
  assert.equal(Buffer.from(f.data, 'base64').subarray(1, 4).toString(), 'PNG');
  const audit = gas.spreadsheet.getSheetByName('AuditLog').rows();
  assert.ok(audit.some((a) => a.tindakan === 'FORBIDDEN' && a.email === 'abu@gmail.com'));
  assert.ok(audit.some((a) => a.tindakan === 'VIEW_FILE' && a.email === 'hr@voltake.com'), 'bacaan resit direkod');
});

test('HR cuba lulus claim: hanya Admin; staf biasa 403; admin lulus -> status Lulus + emel staf', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali);
  assert.equal((await call(gas, U.abu, 'decideClaim', { claim_id: id, keputusan: 'Lulus' })).status, 403);
  const r = ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  assert.equal(r.status, 'Lulus');
  assert.equal(r.approved_by_name, 'Siti HR');
  assert.equal(gas.mails.at(-1).to, 'ali@gmail.com');
  assert.match(gas.mails.at(-1).subject, /diluluskan/);
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'salah' })).status, 409, 'sudah diputuskan');
});

test('Peraturan 20/11/2026: Admin HR tak lulus claim sendiri / rakan HR; Head of HR (ketua) boleh semua termasuk sendiri', async () => {
  const gas = setupClaimProGas();
  const own = await submitted(gas, U.hr);
  let r = await call(gas, U.hr, 'decideClaim', { claim_id: own, keputusan: 'Lulus' });
  assert.equal(r.status, 403);
  assert.match(r.error, /sendiri hanya boleh diluluskan Head of HR/);
  r = await call(gas, U.hr2, 'decideClaim', { claim_id: own, keputusan: 'Lulus' });
  assert.equal(r.status, 403, 'Admin HR lain tak boleh lulus claim rakan HR');
  assert.match(r.error, /staf HR hanya boleh diluluskan Head of HR/);
  assert.equal(ok(await call(gas, U.head, 'decideClaim', { claim_id: own, keputusan: 'Lulus' })).status, 'Lulus', 'Head of HR lulus claim Admin HR');

  const headClaim = await submitted(gas, U.head);
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: headClaim, keputusan: 'Lulus' })).status, 403, 'Admin HR tak lulus claim Head (staf HR)');
  assert.equal(ok(await call(gas, U.head, 'decideClaim', { claim_id: headClaim, keputusan: 'Lulus' })).status, 'Lulus', 'Head of HR lulus claim sendiri');

  const spClaim = await submitted(gas, U.sp);
  assert.equal((await call(gas, U.sp, 'decideClaim', { claim_id: spClaim, keputusan: 'Lulus' })).status, 403, 'Strategic bukan lagi pelulus');
  assert.equal(ok(await call(gas, U.hr, 'decideClaim', { claim_id: spClaim, keputusan: 'Lulus' })).status, 'Lulus', 'Admin HR lulus claim staf bukan HR');

  // ketua sahaja (tanpa role admin) boleh buka skrin pelulus
  assert.equal(ok(await call(gas, U.head, 'listToPay', {})).tuntutan.length, 3);
  assert.equal((await call(gas, U.head, 'claimReport', {})).ok, true);
});

test('Senarai kelulusan memaparkan boleh_lulus dan sebab (satu sumber dengan keputusan)', async () => {
  const gas = setupClaimProGas();
  await submitted(gas, U.ali);
  await submitted(gas, U.hr);
  const asHr = ok(await call(gas, U.hr, 'listPending', {}));
  assert.equal(asHr.length, 2);
  assert.deepEqual(asHr.map((c) => [c.staff_name, c.boleh_lulus]).sort(), [['Ali Technician', true], ['Siti HR', false]]);
  assert.match(asHr.find((c) => c.staff_name === 'Siti HR').sebab_tak_boleh, /sendiri/);
  const asHead = ok(await call(gas, U.head, 'listPending', {}));
  assert.deepEqual(asHead.map((c) => c.boleh_lulus), [true, true], 'Head of HR boleh lulus kedua-duanya');
});

test('Tolak: sebab wajib, emel staf bawa sebab; staf nampak sebab; boleh dibetulkan', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas);
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak' })).status, 400);
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'ab' })).status, 400);
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Mungkin' })).status, 400);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'Resit tak jelas' }));
  const mine = ok(await call(gas, U.ali, 'getClaim', { claim_id: id }));
  assert.equal(mine.status, 'Ditolak');
  assert.equal(mine.sebab_tolak, 'Resit tak jelas');
  assert.match(gas.mails.at(-1).body, /Resit tak jelas/);
  assert.deepEqual(mine.sejarah.map((h) => `${h.dari}>${h.ke}:${h.oleh}`), ['Draf>Dihantar:Ali Technician', 'Dihantar>Ditolak:Siti HR']);
  assert.equal(mine.boleh_ubah, true, 'cara lama: staf boleh betulkan tuntutan ditolak');
});

test('Sahkan bayaran: claim staf lain 403; admin tak boleh tanda Dibayar; bukan status Lulus 409', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali);
  const body = { claim_id: id, received_date: today(), received_amount_rm: 48.5 };
  assert.equal((await call(gas, U.ali, 'confirmReceived', body)).status, 409, 'belum Lulus');
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  assert.equal((await call(gas, U.abu, 'confirmReceived', body)).status, 403, 'staf B untuk claim staf A');
  assert.equal((await call(gas, U.hr, 'confirmReceived', body)).status, 403, 'admin tak boleh tanda Dibayar');
  assert.equal((await call(gas, U.head, 'confirmReceived', body)).status, 403);
  assert.equal(gas.spreadsheet.getSheetByName('Claims').rows()[0].status, 'Lulus', 'status tak berubah');
});

test('Sahkan bayaran: validasi tarikh/jumlah; jumlah sama -> Dibayar; beza -> beza_bayaran + emel admin', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  for (const b of [{ received_date: daysAgo(-1) }, { received_date: daysAgo(30) }, { received_date: 'esok' }, { received_amount_rm: 0 }, { received_amount_rm: 'x' }]) {
    assert.equal((await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 48.5, ...b })).status, 400, JSON.stringify(b));
  }
  const mails0 = gas.mails.length;
  const done = ok(await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 40, bukti: { data: PNG_B64 } }));
  assert.equal(done.status, 'Dibayar');
  assert.equal(done.beza_bayaran, true);
  assert.ok(done.ada_bukti);
  assert.equal(gas.mails.length, mails0 + 1);
  assert.equal(gas.mails.at(-1).to, 'hr-claim@example.test');
  assert.match(gas.mails.at(-1).subject, /Beza bayaran/);
  assert.equal((await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 40 })).status, 409, 'tak boleh sahkan dua kali');
  const bukti = gas.ctx.DriveApp.getFolderById('claimpro-root').folders[0].folders.find((f) => f.name === 'Payments');
  assert.equal(bukti.files.length, 1);

  const id2 = await submitted(gas, U.ali);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: id2, keputusan: 'Lulus' }));
  const n = gas.mails.length;
  const ok2 = ok(await call(gas, U.ali, 'confirmReceived', { claim_id: id2, received_date: today(), received_amount_rm: 48.5 }));
  assert.equal(ok2.beza_bayaran, false);
  assert.equal(gas.mails.length, n, 'tiada emel bila jumlah sama');
});

test('Senarai Lulus belum dibayar (HR), laporan ikut bulan/jenis/status, jumlah dan ringkasan', async () => {
  const gas = setupClaimProGas();
  const a = await submitted(gas, U.ali, { jenis: 'Keraian', amaun_rm: 50 });
  const b = await submitted(gas, U.abu, { jenis: 'Perjalanan', amaun_rm: 120.25 });
  const c = await submitted(gas, U.ali, { jenis: 'Keraian', amaun_rm: 30 });
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: a, keputusan: 'Lulus' }));
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: b, keputusan: 'Lulus' }));
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: c, keputusan: 'Ditolak', sebab: 'Duplikat' }));
  ok(await call(gas, U.ali, 'confirmReceived', { claim_id: a, received_date: today(), received_amount_rm: 50 }));
  await call(gas, U.ali, 'saveClaim', { ...FORM, hantar: false });   // draf tak masuk laporan

  const pay = ok(await call(gas, U.hr, 'listToPay', {}));
  assert.deepEqual(pay.tuntutan.map((x) => x.claim_id), [b]);
  assert.equal(pay.jumlah_rm, 120.25);
  assert.ok(!JSON.stringify(pay).includes('@'), 'tiada emel dalam senarai bayaran');

  const all = ok(await call(gas, U.head, 'claimReport', {}));
  assert.equal(all.bilangan, 3, 'Draf dikecualikan');
  assert.equal(all.jumlah_rm, 200.25);
  assert.deepEqual(all.ikut_status.Lulus, { bilangan: 1, jumlah_rm: 120.25 });
  assert.deepEqual(all.ikut_jenis.Keraian, { bilangan: 2, jumlah_rm: 80 });
  assert.equal(ok(await call(gas, U.head, 'claimReport', { jenis: 'Perjalanan' })).bilangan, 1);
  assert.equal(ok(await call(gas, U.head, 'claimReport', { status: 'Dibayar' })).bilangan, 1);
  assert.equal(ok(await call(gas, U.head, 'claimReport', { bulan: daysAgo(1).slice(0, 7) })).bilangan, 3);
  assert.equal(ok(await call(gas, U.head, 'claimReport', { bulan: '2020-01' })).bilangan, 0);
  assert.equal((await call(gas, U.head, 'claimReport', { bulan: 'Januari' })).status, 400);
  assert.equal(ok(await call(gas, U.head, 'claimReport', { dari: daysAgo(1), hingga: today() })).bilangan, 3);
  assert.equal(ok(await call(gas, U.head, 'claimReport', { dari: today() })).bilangan, 0);
  assert.equal((await call(gas, U.head, 'claimReport', { dari: today(), hingga: daysAgo(3) })).status, 400);
  assert.equal((await call(gas, U.head, 'claimReport', { dari: '2026-02-30' })).status, 400);
});

test('Jenis tuntutan: admin cipta/ubah; staf nampak yang aktif sahaja; nama tak sah ditolak', async () => {
  const gas = setupClaimProGas();
  ok(await call(gas, U.hr, 'saveClaimType', { jenis: 'Tol', had_rm: 100, perlu_resit: false, aktif: true }));
  ok(await call(gas, U.hr, 'saveClaimType', { jenis: 'Lain-lain', perlu_resit: true, aktif: false }));
  const staff = ok(await call(gas, U.ali, 'listClaimTypes', {}));
  assert.ok(staff.some((t) => t.jenis === 'Tol' && t.had_rm === 100 && t.perlu_resit === false));
  assert.ok(!staff.some((t) => t.jenis === 'Lain-lain'), 'tak aktif disembunyi dari staf');
  assert.ok(ok(await call(gas, U.hr, 'listClaimTypes', {})).some((t) => t.jenis === 'Lain-lain' && t.aktif === false));
  assert.equal(gas.spreadsheet.getSheetByName('ClaimTypes').rows().filter((r) => r.jenis === 'Tol').length, 1);
  for (const bad of [{ jenis: 'x' }, { jenis: 'y'.repeat(41) }, { jenis: 'Tol', had_rm: -1 }]) assert.equal((await call(gas, U.hr, 'saveClaimType', bad)).status, 400, JSON.stringify(bad));
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, jenis: 'Tol', resit: undefined, hantar: true }));
});

test('Formula injection: keterangan =HYPERLINK disimpan dengan prefix petik, dipapar tanpa prefix', async () => {
  const gas = setupClaimProGas();
  const c = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, keterangan: '=HYPERLINK("http://x","klik")', hantar: true }));
  assert.equal(gas.spreadsheet.getSheetByName('Claims').rows()[0].keterangan, `'=HYPERLINK("http://x","klik")`);
  assert.equal(c.keterangan, '=HYPERLINK("http://x","klik")');
});

test('Peringatan 14 hari: emel staf, ulang 7 hari sekali sahaja; tak ganggu claim baru', async () => {
  const gas = setupClaimProGas();
  const old = await submitted(gas, U.ali);
  const fresh = await submitted(gas, U.abu);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: old, keputusan: 'Lulus' }));
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: fresh, keputusan: 'Lulus' }));
  const sh = gas.spreadsheet.getSheetByName('Claims');
  const h = sh.header();
  const setApproved = (id, days) => { const r = sh.data.find((x, i) => i > 0 && x[h.indexOf('claim_id')] === id); r[h.indexOf('approved_at')] = new Date(Date.now() - days * 864e5).toISOString(); };
  setApproved(old, 15);
  setApproved(fresh, 3);
  const before = gas.mails.length;
  assert.equal(gas.ctx.dailyReminders(), 1);
  assert.equal(gas.mails.length, before + 1);
  assert.equal(gas.mails.at(-1).to, 'ali@gmail.com');
  assert.equal(gas.ctx.dailyReminders(), 0, 'tidak ulang esoknya');
  const r = sh.data.find((x, i) => i > 0 && x[h.indexOf('claim_id')] === old);
  r[h.indexOf('peringatan_at')] = new Date(Date.now() - 8 * 864e5).toISOString();
  assert.equal(gas.ctx.dailyReminders(), 1, 'ulang selepas 7 hari');
});

test('Arkib: Dibayar > 12 bulan ke Archive_<tahun>, baris lain kekal, teks "=..." kekal teks; had satu larian', async () => {
  const gas = setupClaimProGas();
  assert.equal(gas.ctx.ARCHIVE_AFTER_MONTHS, 12, 'keputusan 11/12/2026: 12 bulan');
  const a = await submitted(gas, U.ali, { tarikh: '2024-03-10', keterangan: '=HYPERLINK("http://x.contoh","klik")' });
  const b = await submitted(gas, U.ali, { tarikh: '2024-04-10' });
  const c = await submitted(gas, U.ali, { tarikh: daysAgo(2) });
  for (const id of [a, b, c]) ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  for (const id of [a, c]) ok(await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 48.5 }));
  const sh = gas.spreadsheet.getSheetByName('Claims');
  const h = sh.header();
  const rowOf = (id) => sh.data.find((x, i) => i > 0 && x[h.indexOf('claim_id')] === id);
  rowOf(a)[h.indexOf('received_date')] = daysAgo(13 * 31);   // > 12 bulan: diarkib
  rowOf(c)[h.indexOf('received_date')] = daysAgo(11 * 30);   // < 12 bulan: kekal
  // getValues pulang teks tanpa prefix ' (Sheets sorok): salinan arkib mesti disanitize semula
  rowOf(a)[h.indexOf('keterangan')] = '=HYPERLINK("http://x.contoh","klik")';
  assert.equal(gas.ctx.dailyArchive(), 1);
  assert.deepEqual(sh.rows().map((r) => r.claim_id), [b, c], 'belum dibayar & dibayar < 12 bulan kekal');
  const arch = gas.spreadsheet.getSheetByName('Archive_2024');
  assert.equal(arch.rows()[0].claim_id, a);
  assert.equal(arch.rows()[0].keterangan, '\'=HYPERLINK("http://x.contoh","klik")', 'bukan formula aktif dalam Archive');
  assert.deepEqual(arch.header(), sh.header());
  assert.equal(gas.ctx.dailyArchive(), 0, 'idempotent');

  // Had satu larian: baki dipindah larian berikutnya
  gas.ctx.ARCHIVE_MAX_PER_RUN = 1;
  for (const id of [b]) { ok(await call(gas, U.ali, 'confirmReceived', { claim_id: id, received_date: today(), received_amount_rm: 48.5 })); rowOf(id)[h.indexOf('received_date')] = daysAgo(400); }
  rowOf(c)[h.indexOf('received_date')] = daysAgo(400);
  assert.equal(gas.ctx.dailyArchive(), 1);
  assert.equal(gas.ctx.dailyArchive(), 1);
  assert.equal(gas.ctx.dailyArchive(), 0);
  assert.equal(sh.rows().length, 0);
});

test('Tandatangan salah ditolak sebelum Sheet dibuka; modul lain tak boleh guna secret ClaimPro', async () => {
  const gas = setupClaimProGas();
  const before = gas.counters.openById;
  const body = JSON.stringify(await signEnvelope('salah'.repeat(12), 'listMyClaims', {}, U.ali));
  const r = JSON.parse(gas.ctx.doPost({ postData: { contents: body } }).getContent());
  assert.equal(r.status, 401);
  assert.equal(gas.counters.openById, before);
});

test('Serentak: dua simpanan berturutan tak menimpa baris (appendRow) dan ID unik', async () => {
  const gas = setupClaimProGas();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await submitted(gas, i % 2 ? U.ali : U.abu));
  assert.equal(new Set(ids).size, 5);
  assert.equal(gas.spreadsheet.getSheetByName('Claims').rows().length, 5);
  assert.equal(gas.spreadsheet.getSheetByName('Approvals').rows().length, 5);
});

// ------------------------------------------------------------------ peraturan sistem lama (voltake-energy/claimpro)
const setSetting = (gas, key, value) => {
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  sh.data.forEach((r, i) => { if (i > 0 && r[0] === key) r[h.indexOf('value')] = value; });
};

test('Sesi makan (09/12/2026): hanya Malam RM15 aktif; had = kadar x pax; sesi tak aktif ditolak', async () => {
  const gas = setupClaimProGas();
  const M = { ...FORM, jenis: 'Makan & Minum', pax: 2, hantar: true, get resit() { return { data: png() }; } };
  let r = await call(gas, U.ali, 'saveClaim', { ...M, amaun_rm: 10 });
  assert.equal(r.status, 400);
  assert.match(r.error, /Sila pilih sesi makan \(Malam\)/);
  const c = ok(await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'malam', amaun_rm: 30 }));
  assert.deepEqual([c.sesi_makan, c.sesi_label], ['malam', 'Malam']);
  r = await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'malam', amaun_rm: 30.01 });
  assert.equal(r.status, 400);
  assert.match(r.error, /had makan RM 30\.00 \(Malam, 2 pax\)/);
  for (const sesi of ['siang', 'siang+malam', 'pagi']) assert.equal((await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: sesi, amaun_rm: 5 })).status, 400, sesi);
  const types = ok(await call(gas, U.ali, 'listClaimTypes', {}));
  const mm = types.find((t) => t.jenis === 'Makan & Minum');
  assert.deepEqual(mm.sesi_makan.filter((m) => m.aktif), [{ kod: 'malam', label: 'Malam', kadar_rm: 15, aktif: true }]);
  assert.equal(mm.kadar_makan, undefined);
  assert.equal(types.find((t) => t.jenis === 'Perjalanan').sesi_makan, undefined);
  assert.equal(ok(await call(gas, U.ali, 'saveClaim', { ...FORM, sesi_makan: 'malam', hantar: true })).sesi_makan, '', 'jenis lain abaikan sesi');
});

test('Sesi makan: admin tambah / ubah kadar / nyahaktif di portal; staf tak boleh; tuntutan lama kekal sesi tak aktif', async () => {
  const gas = setupClaimProGas();
  const M = { ...FORM, jenis: 'Makan & Minum', pax: 1, get resit() { return { data: png() }; } };
  assert.equal((await call(gas, U.ali, 'saveMealSession', { label: 'Pagi', kadar_rm: 8 })).status, 403);
  assert.equal((await call(gas, U.ali, 'listMealSessions', {})).status, 403);
  const draf = ok(await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'malam', amaun_rm: 15 }));
  // tambah sesi baharu (kod dijana dari label), nama pendua ditolak
  let list = ok(await call(gas, U.hr, 'saveMealSession', { label: 'Sahur  Ramadan', kadar_rm: 12 }));
  assert.deepEqual(list.find((m) => m.label === 'Sahur Ramadan'), { kod: 'sahur-ramadan', label: 'Sahur Ramadan', kadar_rm: 12, aktif: true });
  assert.equal((await call(gas, U.hr, 'saveMealSession', { label: 'malam', kadar_rm: 9 })).status, 409);
  for (const bad of [{ label: 'X', kadar_rm: 5 }, { label: 'Pagi', kadar_rm: 0 }, { label: 'Pagi', kadar_rm: 5000 }, { kod: 'tiada', label: 'Pagi', kadar_rm: 5 }]) {
    assert.ok([400, 404].includes((await call(gas, U.hr, 'saveMealSession', bad)).status), JSON.stringify(bad));
  }
  ok(await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'sahur-ramadan', amaun_rm: 12, hantar: true }));
  // naikkan kadar malam (superadmin juga boleh); had baharu terpakai serta-merta
  ok(await call(gas, U.sup, 'saveMealSession', { kod: 'malam', label: 'Makan Malam', kadar_rm: 20 }));
  const c = ok(await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'malam', amaun_rm: 20, hantar: true }));
  assert.equal(c.sesi_label, 'Makan Malam');
  // nyahaktif malam: tuntutan baharu ditolak, tetapi draf lama dengan sesi malam masih boleh diubah
  ok(await call(gas, U.head, 'saveMealSession', { kod: 'malam', label: 'Makan Malam', kadar_rm: 20, aktif: false }));
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'malam', amaun_rm: 5 })).status, 400);
  ok(await call(gas, U.ali, 'saveClaim', { ...M, claim_id: draf.claim_id, sesi_makan: 'malam', amaun_rm: 18 }));
  list = ok(await call(gas, U.hr, 'listMealSessions', {}));
  assert.deepEqual(list.map((m) => [m.kod, m.aktif]), [['siang', false], ['malam', false], ['siang+malam', false], ['sahur-ramadan', true]]);
  const log = gas.spreadsheet.getSheetByName('AuditLog').rows().map((x) => x.tindakan);
  assert.ok(log.includes('CREATE_MEAL_SESSION') && log.includes('UPDATE_MEAL_SESSION'));
  // semua sesi tak aktif: mesej jelas
  ok(await call(gas, U.hr, 'saveMealSession', { kod: 'sahur-ramadan', label: 'Sahur Ramadan', kadar_rm: 12, aktif: false }));
  assert.match((await call(gas, U.ali, 'saveClaim', { ...M, sesi_makan: 'sahur-ramadan', amaun_rm: 5 })).error, /Tiada sesi makan aktif/);
});

test('Lama: Perubatan had tahunan RM350 setiap staf ikut tahun; Draf & Ditolak tak dikira; baki dipapar', async () => {
  const gas = setupClaimProGas();
  const P = { ...FORM, jenis: 'Perubatan', pax: 1, hantar: true, get resit() { return { data: png() }; } };
  const year = daysAgo(1).slice(0, 4);
  ok(await call(gas, U.ali, 'saveClaim', { ...P, amaun_rm: 200 }));
  ok(await call(gas, U.ali, 'saveClaim', { ...P, amaun_rm: 50, hantar: false }));            // draf: tak dikira
  const third = ok(await call(gas, U.ali, 'saveClaim', { ...P, amaun_rm: 150 }));
  let r = await call(gas, U.ali, 'saveClaim', { ...P, amaun_rm: 1 });
  assert.equal(r.status, 400);
  assert.match(r.error, new RegExp(`baki ${year} tinggal RM 0\\.00`));
  let t = ok(await call(gas, U.ali, 'listClaimTypes', {})).find((x) => x.jenis === 'Perubatan');
  assert.deepEqual([t.had_tahunan_rm, t.digunakan_rm, t.baki_rm], [350, 350, 0]);
  ok(await call(gas, U.hr, 'decideClaim', { claim_id: third.claim_id, keputusan: 'Ditolak', sebab: 'Bukan klinik panel' }));
  ok(await call(gas, U.ali, 'saveClaim', { ...P, amaun_rm: 150 }));                           // ditolak: baki kembali
  ok(await call(gas, U.abu, 'saveClaim', { ...P, amaun_rm: 350 }));                           // staf lain: had sendiri
  ok(await call(gas, U.ali, 'saveClaim', { ...P, tarikh: '2025-06-01', amaun_rm: 300 }));     // tahun lain
  t = ok(await call(gas, U.ali, 'listClaimTypes', { tahun: '2025' })).find((x) => x.jenis === 'Perubatan');
  assert.equal(t.baki_rm, 50);
});

test('Lama: pax wajib nombor bulat 1-100; amaun maksimum RM50,000', async () => {
  const gas = setupClaimProGas();
  for (const pax of ['', undefined, 0, 101, 2.5]) assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, pax })).status, 400, String(pax));
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, amaun_rm: 50000.01 })).status, 400);
  ok(await call(gas, U.ali, 'saveClaim', { ...FORM, amaun_rm: 50000, pax: 100 }));
});

test('Lama: sehingga 10 resit setiap tuntutan; baca ikut indeks; WEBP diterima', async () => {
  const gas = setupClaimProGas();
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(20, 0)]).toString('base64');
  const c = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: [{ data: png() }, { data: pdf() }, { data: webp }], hantar: true }));
  assert.equal(c.bil_resit, 3);
  assert.equal(ok(await call(gas, U.ali, 'getFile', { claim_id: c.claim_id, jenis: 'resit', index: 1 })).mime, 'application/pdf');
  assert.equal(ok(await call(gas, U.hr, 'getFile', { claim_id: c.claim_id, jenis: 'resit', index: 2 })).mime, 'image/webp');
  assert.equal((await call(gas, U.ali, 'getFile', { claim_id: c.claim_id, jenis: 'resit', index: 3 })).status, 404);
  const many = Array.from({ length: 11 }, () => ({ data: png() }));
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, resit: many })).status, 400);
  const d = ok(await call(gas, U.ali, 'saveClaim', { ...FORM, resit: many.slice(0, 9) }));
  assert.equal((await call(gas, U.ali, 'saveClaim', { ...FORM, claim_id: d.claim_id, resit: [{ data: png() }, { data: png() }] })).status, 400, 'jumlah melebihi 10');
});

test('Sheet lama (tanpa lajur baharu): mesej jelas 503; setupSystem tambah lajur & Settings; syncOldClaimRules betulkan jenis', async () => {
  const gas = setupClaimProGas();
  const sh = gas.spreadsheet.getSheetByName('Claims');
  const col = sh.header().indexOf('sesi_makan');
  sh.data.forEach((r) => r.splice(col, 1));                          // simulasi Sheet versi awal
  const st = gas.spreadsheet.getSheetByName('Settings');
  st.data = st.data.filter((r) => r[0] !== 'auto_sah_hari');
  gas.spreadsheet.sheets.delete('MealSessions');
  // sebelum setupSystem: borang masih jalan dengan kadar lama (Settings) supaya tak rosak semasa peralihan
  ok(await call(gas, U.ali, 'listClaimTypes', {}));
  assert.deepEqual(JSON.parse(JSON.stringify(gas.ctx.readMealSessions_(gas.spreadsheet).map((m) => [m.kod, m.kadar_rm, m.aktif]))), [['siang', 10, true], ['malam', 15, true], ['siang+malam', 25, true]]);
  assert.equal((await call(gas, U.hr, 'saveMealSession', { label: 'Pagi', kadar_rm: 5 })).status, 503);
  const ct = gas.spreadsheet.getSheetByName('ClaimTypes');
  const ch = ct.header();
  ct.data.forEach((r, i) => { if (i > 0 && r[ch.indexOf('jenis')] === 'Makan & Minum') { r[ch.indexOf('jenis')] = 'Makan & Minuman'; r[ch.indexOf('guna_sesi_makan')] = 'FALSE'; } if (i > 0 && r[ch.indexOf('jenis')] === 'Perubatan') r[ch.indexOf('had_tahunan_rm')] = ''; });
  const r = await call(gas, U.ali, 'saveClaim', FORM);
  assert.equal(r.status, 503);
  assert.match(r.error, /setupSystem/);
  gas.ctx.setupSystem();
  assert.ok(sh.header().includes('sesi_makan'));
  assert.ok(st.rows().some((x) => x.key === 'auto_sah_hari' && String(x.value) === '14'));
  assert.ok(gas.spreadsheet.getSheetByName('MealSessions').rows().some((x) => x.kod === 'malam' && String(x.aktif) === 'TRUE'));
  const v = gas.spreadsheet.getSheetByName('Claims').validations;
  assert.equal(v.filter((x) => x.col === sh.header().indexOf('sesi_makan') + 1).at(-1).rule, null, 'validasi sesi_makan lama dibuang');
  ok(await call(gas, U.ali, 'saveClaim', FORM));
  const log = gas.ctx.syncOldClaimRules();
  assert.ok(log.some((l) => l.startsWith('Makan & Minum')));
  const rows = ct.rows();
  assert.ok(rows.some((x) => x.jenis === 'Makan & Minum' && x.guna_sesi_makan === 'TRUE'));
  assert.ok(!rows.some((x) => x.jenis === 'Makan & Minuman'));
  assert.equal(Number(rows.find((x) => x.jenis === 'Perubatan').had_tahunan_rm), 350);
  assert.deepEqual([...gas.ctx.syncOldClaimRules()], [], 'idempotent');
});

// ------------------------------------------------------------------ bukti bayaran syarikat (permintaan pemilik 20/11/2026)
async function approved(gas, user, amaun) {
  const id = await submitted(gas, user, { amaun_rm: amaun });
  ok(await call(gas, U.head, 'decideClaim', { claim_id: id, keputusan: 'Lulus' }));
  return id;
}

test('Bukti bayaran: satu bukti untuk beberapa tuntutan staf sama, separa dibenarkan, status kekal Lulus, satu emel', async () => {
  const gas = setupClaimProGas();
  const a = await approved(gas, U.ali, 100);
  const b = await approved(gas, U.ali, 80);
  const mails0 = gas.mails.length;
  const r = ok(await call(gas, U.hr, 'recordPayment', { claims: [{ claim_id: a }, { claim_id: b, jumlah_dibayar_rm: 50 }], bukti: { data: PDF_B64 }, tarikh_bayar: today() }));
  assert.equal(r.jumlah_rm, 150);
  const [ca, cb] = r.tuntutan;
  assert.deepEqual([ca.status, ca.ada_bukti_bayar, ca.bayar_jumlah_rm, ca.separa], ['Lulus', true, 100, false]);
  assert.deepEqual([cb.status, cb.bayar_jumlah_rm, cb.separa], ['Lulus', 50, true]);
  assert.equal(ca.bayar_oleh_nama, 'Siti HR');
  const rows = gas.spreadsheet.getSheetByName('Claims').rows();
  assert.equal(rows.find((x) => x.claim_id === a).paid_proof_file_id, rows.find((x) => x.claim_id === b).paid_proof_file_id, 'satu fail dikongsi');
  assert.equal(gas.mails.length, mails0 + 1, 'satu emel kepada staf');
  assert.equal(gas.mails.at(-1).to, 'ali@gmail.com');
  assert.match(gas.mails.at(-1).body, /separa/);
  const pay = gas.ctx.DriveApp.getFolderById('claimpro-root').folders[0].folders.find((f) => f.name === 'Payments');
  assert.equal(pay.files.length, 1);
  assert.match(pay.files[0].getName(), /_bayaran_/);
  // staf masih sahkan sendiri
  assert.equal((await call(gas, U.hr, 'confirmReceived', { claim_id: a, received_date: today(), received_amount_rm: 100 })).status, 403);
  assert.equal(ok(await call(gas, U.ali, 'confirmReceived', { claim_id: a, received_date: today(), received_amount_rm: 100 })).status, 'Dibayar');
  // pemilik & pelulus boleh lihat bukti; staf lain tidak
  assert.equal(ok(await call(gas, U.ali, 'getFile', { claim_id: b, jenis: 'bayaran' })).mime, 'application/pdf');
  assert.equal((await call(gas, U.abu, 'getFile', { claim_id: b, jenis: 'bayaran' })).status, 403);
});

test('Bukti bayaran: peraturan - bukti wajib, tak lebih jumlah, staf sama, status Lulus, peraturan pelulus, tarikh', async () => {
  const gas = setupClaimProGas();
  const a = await approved(gas, U.ali, 100);
  const x = await approved(gas, U.abu, 40);
  const pending = await submitted(gas, U.ali, { amaun_rm: 10 });
  const hrClaim = await approved(gas, U.hr2, 30);
  const B = { bukti: { data: PNG_B64 } };
  assert.equal((await call(gas, U.hr, 'recordPayment', { claims: [{ claim_id: a }] })).status, 400, 'bukti wajib');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claims: [{ claim_id: a, jumlah_dibayar_rm: 100.01 }] })).status, 400, 'lebih jumlah');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claims: [{ claim_id: a }, { claim_id: x }] })).status, 400, 'staf berbeza');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claims: [{ claim_id: pending }] })).status, 409, 'belum Lulus');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claims: [{ claim_id: a }, { claim_id: a }] })).status, 400, 'berulang');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claim_id: hrClaim })).status, 403, 'Admin HR tak boleh rekod untuk staf HR');
  ok(await call(gas, U.head, 'recordPayment', { ...B, claim_id: hrClaim }));
  assert.equal((await call(gas, U.ali, 'recordPayment', { ...B, claim_id: a })).status, 403, 'staf biasa');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claim_id: a, tarikh_bayar: daysAgo(-1) })).status, 400, 'masa depan');
  assert.equal((await call(gas, U.hr, 'recordPayment', { ...B, claim_id: a, tarikh_bayar: daysAgo(30) })).status, 400, 'sebelum kelulusan');
  assert.equal(gas.drive.files.size >= 1, true);
  const proofs = [...gas.drive.files.values()].filter((f) => /_bayaran_/.test(f.getName()));
  assert.equal(proofs.length, 1, 'percubaan ditolak tak tinggalkan fail');
});

test('Bukti bayaran: ganti bukti; fail lama dibuang hanya bila tiada tuntutan lain merujuknya', async () => {
  const gas = setupClaimProGas();
  const a = await approved(gas, U.ali, 100);
  const b = await approved(gas, U.ali, 80);
  ok(await call(gas, U.hr, 'recordPayment', { claims: [{ claim_id: a }, { claim_id: b }], bukti: { data: PNG_B64 } }));
  const first = gas.spreadsheet.getSheetByName('Claims').rows().find((r) => r.claim_id === a).paid_proof_file_id;
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: a, bukti: { data: PDF_B64 } }));
  assert.equal(gas.drive.files.get(first).trashed, false, 'masih dirujuk oleh tuntutan b');
  ok(await call(gas, U.hr, 'recordPayment', { claim_id: b, bukti: { data: PDF_B64 } }));
  assert.equal(gas.drive.files.get(first).trashed, true, 'tiada rujukan lagi: dibuang');
  const hist = ok(await call(gas, U.ali, 'getClaim', { claim_id: a })).sejarah.map((h) => h.catatan).filter(Boolean);
  assert.ok(hist.some((c) => /dimuat naik/.test(c)) && hist.some((c) => /diganti/.test(c)));
});

test('Lulus serentak dengan bukti bayaran; Tolak dengan bukti ditolak 400', async () => {
  const gas = setupClaimProGas();
  const id = await submitted(gas, U.ali, { amaun_rm: 70 });
  assert.equal((await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Ditolak', sebab: 'salah', bayar: { bukti: { data: PNG_B64 } } })).status, 400);
  const c = ok(await call(gas, U.hr, 'decideClaim', { claim_id: id, keputusan: 'Lulus', bayar: { bukti: { data: PNG_B64 }, jumlah_dibayar_rm: 70 } }));
  assert.deepEqual([c.status, c.ada_bukti_bayar, c.bayar_jumlah_rm], ['Lulus', true, 70]);
  assert.match(gas.mails.at(-1).body, /Syarikat telah merekod bayaran RM 70\.00/);
  const pay = ok(await call(gas, U.hr, 'listToPay', {}));
  assert.equal(pay.tanpa_bukti_bayar, 0);
});
