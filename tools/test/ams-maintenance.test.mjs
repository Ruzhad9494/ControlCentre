// Ujian 28/12/2026: maintenance kenderaan (Maintenance.gs): lapor oleh PIC, rekod oleh admin, kos tersembunyi, keadaan dikira, import.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signEnvelope } from '../../functions/_lib/sign.js';
import { setupAmsGas, AMS_SECRET, PNG_B64, PDF_B64 } from './helpers.mjs';

const mk = (email, nama, ...roles) => ({ email, nama, staff_id: 'VE' + nama.length, department: 'X', roles });
const U = {
  admin: mk('aset@voltake.com', 'Admin Aset', 'admin'), aud: mk('audit@voltake.com', 'Auditor', 'auditor'), hr: mk('hr@voltake.com', 'HR', 'roadtax'),
  pic: mk('pic@gmail.com', 'Pic Kenderaan', 'staff'), ali: mk('ali@gmail.com', 'Ali', 'staff'), sup: mk('boss@voltake.com', 'Boss', 'superadmin'),
};
const myt = (d = 0) => new Date(Date.now() + 8 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
async function call(gas, user, action, payload = {}) {
  return JSON.parse(gas.ctx.doPost({ postData: { contents: JSON.stringify(await signEnvelope(AMS_SECRET, action, payload, user)) } }).getContent());
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const no = (r, status, re) => { assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.status, status, JSON.stringify(r)); if (re) assert.match(r.error, re); };
const rows = (gas, tab = 'Maintenance') => gas.spreadsheet.getSheetByName(tab).rows();
const addVeh = async (gas, plat = 'VBA 1234', over = {}) => ok(await call(gas, U.admin, 'saveAsset', { jenis_aset: 'Kenderaan', serial_no: plat, kategori: 'Pikap', make: 'Toyota', model: 'Hilux', lokasi_asal: 'HQ', pic_nama: 'Pic Kenderaan', pic_email: 'pic@gmail.com', ...over })).asset_no;
const veh = async (gas, user, k) => ok(await call(gas, user, 'listAssets')).aset.find((a) => a.asset_no === k);
const SIAP = (k, over = {}) => ({ kenderaan_no: k, status: 'Siap', jenis: 'Repair', komponen: 'Brek', tarikh_siap: myt(-1), kerja_dibuat: 'Tukar brake pad', kos: '1,108.50', bengkel: 'Bengkel Contoh', no_invois: 'INV-1', ...over });

test('PIC lapor -> admin hantar bengkel -> siap: keadaan dikira, emel admin, kos dan invois tak sampai kepada PIC', async () => {
  const gas = setupAmsGas();
  const k = await addVeh(gas);
  assert.equal(ok(await call(gas, U.admin, 'listAssets')).ciri.maintenance, true);
  assert.equal((await veh(gas, U.pic, k)).maint.keadaan, 'Good');
  const mails = gas.mails?.length ?? 0;
  const r = ok(await call(gas, U.pic, 'reportMaintenance', { kenderaan_no: k, tahap: 'Boleh guna', masalah: 'Brek berbunyi', komponen: 'Brek', odometer: '125,000', gambar: { data: PNG_B64 } }));
  const id = r.rekod.maint_id;
  assert.match(id, /^MNT-\d{4}-00001$/);
  assert.equal(r.emel_admin, true);
  if (gas.mails) assert.equal(gas.mails.length, mails + 1);
  assert.deepEqual((await veh(gas, U.aud, k)).maint, { keadaan: 'Satisfactory', nota: 'Brek', terbuka: 1 });

  ok(await call(gas, U.pic, 'reportMaintenance', { kenderaan_no: k, tahap: 'Perlu dibaiki', masalah: 'Bush longgar', komponen: 'Bush' }));
  assert.deepEqual((await veh(gas, U.pic, k)).maint, { keadaan: 'Need to repair', nota: 'Bush', terbuka: 2 });

  no(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Di bengkel' }), 400, /Bengkel wajib/);
  ok(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Di bengkel', bengkel: 'Bengkel Contoh', tarikh_hantar: myt(), quotation: { data: PDF_B64 } }));
  assert.equal((await veh(gas, U.admin, k)).maint.keadaan, 'Repairing');
  no(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Siap', tarikh_siap: myt(), kerja_dibuat: 'Tukar pad' }), 400, /Kos wajib/);
  const s = ok(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Siap', tarikh_siap: myt(), kerja_dibuat: 'Tukar pad', kos: '816', invois: { data: PDF_B64 } }));
  assert.equal(s.kos, 816);
  assert.equal(s.masalah, 'Brek berbunyi');   // medan tak dihantar kekal
  assert.equal(s.odometer, 125000);
  assert.equal(rows(gas)[0].pic_nama, 'Pic Kenderaan');

  const dp = ok(await call(gas, U.pic, 'getAsset', { asset_no: k }));
  const mp = dp.maintenance.find((m) => m.maint_id === id);
  assert.equal(mp.kerja_dibuat, 'Tukar pad');
  assert.doesNotMatch(JSON.stringify(dp.maintenance), /"kos"|invois|quotation|dilapor_email|file_id/);
  for (const [medan, u, st] of [['gambar', U.pic, 200], ['invois', U.pic, 403], ['quotation', U.pic, 403], ['gambar', U.ali, 403], ['gambar', U.hr, 403], ['invois', U.aud, 200], ['quotation', U.admin, 200]]) {
    const f = await call(gas, u, 'getFile', { jenis: 'maintenance', maint_id: id, medan });
    if (st === 200) assert.ok(ok(f).data); else no(f, st);
  }
  no(await call(gas, U.admin, 'getFile', { jenis: 'maintenance', maint_id: id, medan: 'dilapor_email' }), 400);
});

test('Role: staf lain dan HR tak nampak maintenance; hanya PIC / admin lapor; hanya admin rekod dan batal; auditor baca', async () => {
  const gas = setupAmsGas();
  const k = await addVeh(gas);
  const id = ok(await call(gas, U.sup, 'saveMaintenance', SIAP(k))).maint_id;
  for (const u of [U.ali, U.hr]) {
    assert.equal((await veh(gas, u, k)).maint, undefined);
    assert.equal(ok(await call(gas, u, 'getAsset', { asset_no: k })).maintenance, null);
    no(await call(gas, u, 'reportMaintenance', { kenderaan_no: k, tahap: 'Boleh guna', masalah: 'Ujian' }), 403);
  }
  for (const u of [U.ali, U.hr, U.pic]) no(await call(gas, u, 'listMaintenance'), 403);
  for (const u of [U.aud, U.pic]) {
    no(await call(gas, u, 'saveMaintenance', SIAP(k, { no_invois: 'B' })), 403);
    no(await call(gas, u, 'cancelMaintenance', { maint_id: id, sebab: 'cuba' }), 403);
  }
  const l = ok(await call(gas, U.aud, 'listMaintenance'));
  assert.equal(l.rekod[0].kos, 1108.5);
  assert.equal(l.kenderaan[0].no_plat, 'VBA 1234');
  assert.equal(rows(gas).length, 1);
});

test('Semakan: kos, tarikh, invois berganda, plat bukan kenderaan; batal tidak dikira; kenderaan dilupus kekal dalam senarai kos', async () => {
  const gas = setupAmsGas();
  const k = await addVeh(gas);
  const save = (over) => call(gas, U.admin, 'saveMaintenance', SIAP(k, over));
  for (const kos of ['-5', 'abc', '1.234', '2000000', '']) no(await save({ kos }), 400, /Kos/);
  no(await save({ tarikh_siap: myt(1) }), 400, /masa depan/);
  no(await save({ tarikh_hantar: myt(), tarikh_siap: myt(-2) }), 400, /sebelum/);
  no(await save({ status: 'Dibatal' }), 400, /Status/);
  no(await save({ gambar: { data: PDF_B64 } }), 400, /hanya gambar/);
  no(await save({ kenderaan_no: 'K99' }), 404);
  assert.equal(rows(gas).length, 0);
  const id = ok(await save({ kos: 0 })).maint_id;
  no(await save({ no_invois: 'inv-1' }), 409, /sudah direkod/);
  ok(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Siap', kos: 200 }));   // rekod sendiri bukan pendua
  no(await call(gas, U.admin, 'cancelMaintenance', { maint_id: id, sebab: '' }), 400);
  ok(await call(gas, U.admin, 'cancelMaintenance', { maint_id: id, sebab: 'Tersalah kenderaan' }));
  no(await call(gas, U.admin, 'cancelMaintenance', { maint_id: id, sebab: 'lagi' }), 409);
  no(await call(gas, U.admin, 'saveMaintenance', { maint_id: id, status: 'Siap' }), 409);
  ok(await save({ masalah: '=HYPERLINK("x")' }));   // invois rekod dibatal boleh diguna semula; formula tidak dilaksana
  assert.equal(String(rows(gas)[1].masalah)[0], "'");
  ok(await call(gas, U.admin, 'disposeAsset', { asset_no: k, sebab: 'Dijual' }));
  const l = ok(await call(gas, U.admin, 'listMaintenance'));
  assert.equal(l.kenderaan[0].dilupus, true);
  assert.equal(l.rekod.length, 2);
  assert.equal(l.rekod.find((m) => m.status === 'Siap').masalah, '=HYPERLINK("x")');
});

test('Sheet belum setupSystem: ciri tutup, tiada ralat pada senarai dan butiran', async () => {
  const gas = setupAmsGas();
  const k = await addVeh(gas);
  const real = gas.spreadsheet.getSheetByName.bind(gas.spreadsheet);
  gas.spreadsheet.getSheetByName = (n) => (n === 'Maintenance' ? null : real(n));
  assert.equal(ok(await call(gas, U.admin, 'listAssets')).ciri.maintenance, false);
  assert.equal((await veh(gas, U.admin, k)).maint, undefined);
  assert.equal(ok(await call(gas, U.admin, 'getAsset', { asset_no: k })).maintenance, null);
  no(await call(gas, U.admin, 'listMaintenance'), 409, /setupSystem/);
});

test('importMaintenance: format tarikh dan RM lama, dua baris sama dikekalkan, plat tak berdaftar dilangkau, ulang = tiada pendua', async () => {
  const gas = setupAmsGas();
  await addVeh(gas);
  const sh = gas.spreadsheet.insertSheet('IMPORT_MAINTENANCE');
  sh.data = [['no_plat', 'tarikh', 'kos'], ['VBA1234', '30/9/2026', 'RM 1,737.00'], ['vba 1234', '10/05/2026', 839], ['VBA 1234', '10/05/2026', 839], ['ZZZ 9', '10/05/2026', 5], ['VBA 1234', '99/99/2026', 5], ['', '', '']];
  const r = gas.ctx.importMaintenance();
  assert.equal(r.ditambah, 3, JSON.stringify(r));
  assert.equal(r.jumlah, 3415);
  assert.equal(r.amaran.length, 2);
  const m = rows(gas)[0];
  assert.equal(m.tarikh_siap, '2026-09-30');
  assert.equal(m.status, 'Siap');
  assert.equal(new Set(rows(gas).map((x) => x.maint_id)).size, 3);
  const again = gas.ctx.importMaintenance();
  assert.equal(again.ditambah, 0);
  assert.equal(again.dilangkau, 3);
  assert.equal(rows(gas).length, 3);
  // admin lengkapkan butiran rekod import
  ok(await call(gas, U.admin, 'saveMaintenance', { maint_id: m.maint_id, status: 'Siap', kerja_dibuat: 'Overhaul gearbox' }));
});
