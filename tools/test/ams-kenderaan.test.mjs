// Ujian 21/12/2026: kenderaan dalam AMS (dipindah dari Compliance), roadtax (role HR), PIC, Rak/Level,
// padanan lokasi kenderaan, audit kenderaan, laporan Isnin, importKenderaan dan sync sistem AMS lama.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signEnvelope } from '../../functions/_lib/sign.js';
import { setupAmsGas, AMS_SECRET, PNG_B64, PDF_B64 } from './helpers.mjs';

const U = {
  admin: { email: 'aset@voltake.com', nama: 'Admin Aset', staff_id: 'VE40', department: 'SP', roles: ['admin'] },
  aud: { email: 'audit@voltake.com', nama: 'Auditor', staff_id: 'VE41', department: 'OMP', roles: ['auditor'] },
  hr: { email: 'hr@voltake.com', nama: 'HR Roadtax', staff_id: 'VE42', department: 'HR', roles: ['roadtax'] },
  pic: { email: 'pic@gmail.com', nama: 'Pic Kenderaan', staff_id: 'VE43', department: 'OMP', roles: ['staff'] },
  ali: { email: 'ali@gmail.com', nama: 'Ali Technician', staff_id: 'VE10', department: 'OMP', roles: ['staff'] },
  sup: { email: 'boss@voltake.com', nama: 'Superadmin', staff_id: 'VE01', department: 'MGMT', roles: ['superadmin'] },
};
const myt = (d = 0) => new Date(Date.now() + 8 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const dmy = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);

async function call(gas, user, action, payload) {
  const body = JSON.stringify(await signEnvelope(AMS_SECRET, action, payload, user));
  return JSON.parse(gas.ctx.doPost({ postData: { contents: body } }).getContent());
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const rowsOf = (gas, tab) => gas.spreadsheet.getSheetByName(tab).rows();
// Tab Kenderaan (21/12/2026) dibaca dalam bentuk baris aset supaya semakan sama untuk peralatan & kenderaan
const vehRows = (gas) => rowsOf(gas, 'Kenderaan').map((r) => ({ ...r, asset_no: r.kenderaan_no, serial_no: r.no_plat, kategori: r.jenis, lokasi_asal: r.lokasi, jenis_aset: 'Kenderaan' }));
const assetRow = (gas, no) => (/^K\d+$/.test(String(no)) ? vehRows(gas) : rowsOf(gas, 'Assets')).find((r) => String(r.asset_no) === String(no) && r.deleted !== 'TRUE');

const EQ = { kategori: 'Test Set', make: 'Megger', model: 'MIT525', serial_no: 'SN-001', lokasi_asal: 'HQ', calib_expiry: myt(200), calib_by: 'SIRIM' };
const VEH = { jenis_aset: 'Kenderaan', serial_no: 'vba  1234', kategori: 'Kereta', make: 'Toyota', model: 'Hilux', lokasi_asal: 'HQ', pic_nama: 'Pic Kenderaan', pic_email: 'PIC@gmail.com' };
const addEq = async (gas, over = {}) => ok(await call(gas, U.admin, 'saveAsset', { ...EQ, ...over }));
const addVeh = async (gas, over = {}) => ok(await call(gas, U.admin, 'saveAsset', { ...VEH, ...over }));
const borrow = (gas, user, no, lokasi = 'Site X') => call(gas, user, 'checkout', {
  items: [{ asset_no: no, keadaan_pinjam: 'Baik' }], nama_projek: 'Projek', lokasi, tarikh_mula: myt(0), tarikh_jangka_pulang: myt(3),
});

test('Daftar kenderaan: no K berasingan, plat dinormal & unik, PIC disemak, roadtax semasa daftar direkod; tiada pinjaman / tempahan / kalibrasi / audit biasa', async () => {
  const gas = setupAmsGas();
  const e1 = await addEq(gas);
  const v = await addVeh(gas, { roadtax_expiry: myt(100), dokumen_roadtax: { data: PDF_B64 }, gambar: { data: PNG_B64 } });
  assert.equal(v.asset_no, 'K1');
  assert.equal(v.serial_no, 'VBA 1234');
  assert.equal(v.jenis_aset, 'Kenderaan');
  assert.equal(v.pic_email, 'pic@gmail.com');
  assert.equal(v.roadtax_status, 'Aktif');
  assert.equal(v.ada_roadtax, true);
  assert.equal(v.ada_gambar, true);
  assert.equal(v.boleh_pinjam, false);
  assert.equal((await addEq(gas, { serial_no: 'SN-002' })).asset_no, '2', 'nombor peralatan tak terganggu');
  assert.equal((await addVeh(gas, { serial_no: 'WXY 9', pic_nama: '', pic_email: '' })).asset_no, 'K2');

  const dup = await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'VBA-1234' });
  assert.equal(dup.status, 409);
  assert.match(dup.error, /K1/);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'AB@12' })).status, 400, 'plat tak sah');
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'ZZ 1', pic_email: 'bukan-emel' })).status, 400);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'ZZ 2', pic_nama: '' })).status, 400, 'emel PIC tanpa nama');
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'ZZ 3', kategori: '' })).status, 400);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'ZZ 4', lokasi_asal: '' })).status, 400);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'ZZ 5', jenis_aset: 'Lori' })).status, 400, 'jenis aset tak sah');

  const logs = rowsOf(gas, 'RoadtaxLog');
  assert.equal(logs.length, 1);
  assert.deepEqual([logs[0].asset_no, logs[0].tarikh_tamat, logs[0].oleh_nama], ['K1', myt(100), 'Admin Aset']);
  assert.ok(logs[0].file_id);

  assert.equal((await call(gas, U.admin, 'saveAsset', { ...EQ, asset_no: 'K1', jenis_aset: 'Peralatan' })).status, 400, 'jenis tak boleh ditukar');
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, asset_no: e1.asset_no })).status, 400);
  const v2 = ok(await call(gas, U.admin, 'saveAsset', { ...VEH, jenis_aset: undefined, asset_no: 'K1', lokasi_asal: 'Plant Gemas' }));
  assert.equal(v2.lokasi_asal, 'Plant Gemas');
  assert.equal(v2.lokasi_semasa, 'Plant Gemas');
  assert.equal(assetRow(gas, 'K1').roadtax_expiry, myt(100), 'ubah kenderaan tidak menyentuh roadtax');
  assert.equal(assetRow(gas, 'K1').jenis_aset, 'Kenderaan');

  assert.equal((await borrow(gas, U.ali, 'K1')).status, 409);
  assert.equal((await call(gas, U.ali, 'reserve', { items: ['K1'], nama_projek: 'P', lokasi: 'L', tarikh_mula: myt(3), tarikh_akhir: myt(4) })).status, 409);
  assert.equal((await call(gas, U.admin, 'recalibrate', { asset_no: 'K1', tarikh_kalibrasi: myt(0), tarikh_luput: myt(300), calib_by: 'X', sijil: { data: PDF_B64 } })).status, 400);
  assert.equal((await call(gas, U.aud, 'recordAudit', { asset_no: 'K1', keadaan: 'Baik', gambar: { data: PNG_B64 } })).status, 400);
  ok(await call(gas, U.admin, 'disposeAsset', { asset_no: 'K2', sebab: 'Dijual 2026' }));
  assert.equal((await addVeh(gas, { serial_no: 'NEW 1' })).asset_no, 'K3', 'nombor K tidak diguna semula');
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'CREATE_VEHICLE' && l.sasaran === 'K1'));
});

test('Role: roadtax (HR) nampak kenderaan sahaja + kemas kini roadtax; staf paparan minimum; auditor tanpa emel PIC; PIC nampak kenderaan sendiri', async () => {
  const gas = setupAmsGas();
  const e = await addEq(gas, { gambar: { data: PNG_B64 } });
  await addVeh(gas, { roadtax_expiry: myt(10), dokumen_roadtax: { data: PDF_B64 } });

  const hr = ok(await call(gas, U.hr, 'listAssets', {}));
  assert.deepEqual(hr.aset.map((a) => a.asset_no), ['K1']);
  assert.deepEqual(hr.lokasi_list, []);
  assert.equal(hr.ciri.kenderaan, true);
  assert.equal(hr.aset[0].pic_email, 'pic@gmail.com');
  assert.equal(hr.aset[0].roadtax_status, 'Hampir tamat');
  assert.equal(hr.aset[0].roadtax_hari, 10);
  assert.equal(hr.aset[0].boleh_audit, false);
  assert.equal((await call(gas, U.hr, 'getAsset', { asset_no: e.asset_no })).status, 403);
  assert.equal((await call(gas, U.hr, 'getFile', { asset_no: e.asset_no, jenis: 'gambar' })).status, 403);
  for (const [act, p] of [['saveAsset', VEH], ['checkout', {}], ['listMovements', {}], ['recordAudit', { asset_no: 'K1' }], ['disposeAsset', { asset_no: 'K1', sebab: 'xxx' }]]) {
    assert.equal((await call(gas, U.hr, act, p)).status, 403, 'roadtax ' + act);
  }
  const d = ok(await call(gas, U.hr, 'getAsset', { asset_no: 'K1' }));
  assert.equal(d.roadtax_log.length, 1);
  assert.equal(d.kandungan, null, 'HR (bukan PIC) tak nampak barang dalam kenderaan');
  assert.equal(ok(await call(gas, U.hr, 'getFile', { asset_no: 'K1', jenis: 'roadtax' })).mime, 'application/pdf');
  assert.equal(ok(await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(365) })).roadtax_status, 'Aktif');

  const staff = ok(await call(gas, U.ali, 'listAssets', {}));
  const st = staff.aset.find((a) => a.asset_no === 'K1');
  assert.equal(st.serial_no, 'VBA 1234');
  assert.equal(st.pic_nama, 'Pic Kenderaan');
  for (const k of ['pic_email', 'roadtax_expiry', 'roadtax_status', 'nama_lokasi', 'ada_roadtax', 'boleh_audit']) assert.equal(st[k], undefined, k);
  assert.ok(!JSON.stringify(staff).includes('@'), 'tiada emel dalam senarai staf');
  assert.equal((await call(gas, U.ali, 'getFile', { asset_no: 'K1', jenis: 'roadtax' })).status, 403);
  assert.equal((await call(gas, U.ali, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(300) })).status, 403);
  assert.equal(ok(await call(gas, U.ali, 'getAsset', { asset_no: 'K1' })).roadtax_log, null);

  const au = ok(await call(gas, U.aud, 'listAssets', {})).aset.find((a) => a.asset_no === 'K1');
  assert.equal(au.roadtax_status, 'Aktif');
  assert.equal(au.pic_email, undefined);
  assert.equal(au.boleh_audit, true);
  assert.equal((await call(gas, U.aud, 'getFile', { asset_no: 'K1', jenis: 'roadtax' })).status, 403);
  assert.equal((await call(gas, U.aud, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(300) })).status, 403);

  const pv = ok(await call(gas, U.pic, 'listAssets', {})).aset.find((a) => a.asset_no === 'K1');
  assert.equal(pv.pic_saya, true);
  assert.equal(pv.roadtax_status, 'Aktif');
  assert.equal(pv.boleh_audit, true);
  assert.equal(pv.pic_email, undefined);
  assert.equal(ok(await call(gas, U.sup, 'listAssets', {})).aset.find((a) => a.asset_no === 'K1').pic_email, 'pic@gmail.com', 'superadmin = admin');
});

test('Roadtax: tarikh wajib, dokumen pilihan (lama disimpan), sejarah RoadtaxLog, status Tamat / Hampir tamat / Aktif / Tiada tarikh', async () => {
  const gas = setupAmsGas();
  await addVeh(gas);
  assert.equal(ok(await call(gas, U.hr, 'listAssets', {})).aset[0].roadtax_status, 'Tiada tarikh');
  assert.equal((await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1' })).status, 400);
  assert.equal((await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: '31/12/2026' })).status, 400);
  assert.equal((await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(10), dokumen: { data: Buffer.from('MZ bukan pdf 1234').toString('base64') } })).status, 400);
  assert.equal(ok(await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(-1), dokumen: { data: PDF_B64 } })).roadtax_status, 'Tamat');
  const doc1 = assetRow(gas, 'K1').roadtax_file_id;
  assert.equal(ok(await call(gas, U.hr, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(0), catatan: 'Diperbaharui' })).roadtax_status, 'Hampir tamat');
  assert.equal(assetRow(gas, 'K1').roadtax_file_id, doc1, 'tanpa dokumen baharu: dokumen terkini kekal');
  assert.equal(ok(await call(gas, U.admin, 'updateRoadtax', { asset_no: 'K1', tarikh_tamat: myt(31), dokumen: { data: PNG_B64 } })).roadtax_status, 'Aktif');
  assert.equal(gas.drive.files.get(doc1).trashed, false, 'dokumen lama tidak dipadam');
  const d = ok(await call(gas, U.admin, 'getAsset', { asset_no: 'K1' }));
  assert.deepEqual(d.roadtax_log.map((l) => [l.tarikh_tamat, l.ada_dokumen, l.oleh_nama]), [[myt(31), true, 'Admin Aset'], [myt(0), false, 'HR Roadtax'], [myt(-1), true, 'HR Roadtax']]);
  assert.equal(ok(await call(gas, U.hr, 'getFile', { asset_no: 'K1', jenis: 'roadtax_log', log_id: d.roadtax_log[2].log_id })).mime, 'application/pdf');
  assert.equal((await call(gas, U.ali, 'getFile', { asset_no: 'K1', jenis: 'roadtax_log', log_id: d.roadtax_log[2].log_id })).status, 403);
  const e = await addEq(gas);
  assert.equal((await call(gas, U.admin, 'updateRoadtax', { asset_no: e.asset_no, tarikh_tamat: myt(10) })).status, 400, 'peralatan tiada roadtax');
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'UPDATE_ROADTAX' && l.email === 'hr@voltake.com'));
});

test('Padanan lokasi: plat / nama lokasi (abai huruf, ruang, kurungan, tarikh hujung), unik antara kenderaan, maks 10; kandungan, kenderaan_no, plat dalam pilihan lokasi', async () => {
  const gas = setupAmsGas();
  const a = await addEq(gas, { serial_no: 'A1', lokasi_asal: 'vba1234' });
  const b = await addEq(gas, { serial_no: 'B1', lokasi_asal: 'Hilux (VBA 1234) - 01/02/2025' });
  const c = await addEq(gas, { serial_no: 'C1', lokasi_asal: 'HQ' });
  const v = await addVeh(gas, { nama_lokasi: ['HILUX VBA1234', 'hilux  vba1234', 'VBA 1234'] });
  assert.deepEqual(v.nama_lokasi, ['HILUX VBA1234'], 'pendua & plat sendiri dibuang');
  const list = ok(await call(gas, U.admin, 'listAssets', {}));
  const by = Object.fromEntries(list.aset.map((x) => [x.asset_no, x]));
  assert.equal(by[a.asset_no].kenderaan_no, 'K1');
  assert.equal(by[b.asset_no].kenderaan_no, 'K1');
  assert.equal(by[c.asset_no].kenderaan_no, '');
  assert.equal(by.K1.bil_kandungan, 2);
  assert.ok(list.lokasi_list.includes('VBA 1234'), 'kenderaan baharu dalam pilihan lokasi');
  assert.equal(list.aset[list.aset.length - 1].asset_no, 'K1', 'peralatan dahulu, kenderaan kemudian');

  const clash = await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'WXY 1', nama_lokasi: ['Hilux-VBA1234'] });
  assert.equal(clash.status, 409);
  assert.match(clash.error, /VBA 1234/);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'HILUX VBA1234' })).status, 409, 'plat sama dengan nama lokasi kenderaan lain');
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...VEH, serial_no: 'WXY 2', nama_lokasi: Array.from({ length: 11 }, (_, i) => 'Lokasi ' + i) })).status, 400);
  ok(await call(gas, U.admin, 'saveAsset', { ...VEH, jenis_aset: undefined, asset_no: 'K1' }));
  assert.equal(assetRow(gas, 'K1').nama_lokasi, 'HILUX VBA1234', 'tanpa nama_lokasi dalam payload: kekal');

  ok(await borrow(gas, U.ali, a.asset_no));
  assert.equal(ok(await call(gas, U.admin, 'listAssets', {})).aset.find((x) => x.asset_no === 'K1').bil_kandungan, 1, 'barang dipinjam tak dikira');
  const d = ok(await call(gas, U.admin, 'getAsset', { asset_no: 'K1' }));
  assert.deepEqual(d.kandungan.dijangka.map((x) => x.asset_no), [b.asset_no]);
  assert.deepEqual(d.kandungan.di_luar.map((x) => [x.asset_no, x.status_pinjaman, x.pemegang_nama]), [[a.asset_no, 'Dipinjam', 'Ali Technician']]);
  const eb = ok(await call(gas, U.ali, 'getAsset', { asset_no: b.asset_no }));
  assert.equal(eb.kenderaan_no, 'K1');
  assert.equal(eb.kenderaan_plat, v.serial_no, 'plat dihantar bersama butiran peralatan');
  assert.equal(ok(await call(gas, U.ali, 'getAsset', { asset_no: c.asset_no })).kenderaan_plat, undefined);
  assert.equal(ok(await call(gas, U.ali, 'getAsset', { asset_no: 'K1' })).kandungan, null, 'staf bukan PIC');
});

test('Audit kenderaan: PIC / auditor / admin sahaja; gambar wajib; setiap barang mesti ditanda; Tiada / Rosak -> emel admin; status aset tak berubah; sejarah + status lepas', async () => {
  const gas = setupAmsGas();
  const a = await addEq(gas, { serial_no: 'A1', lokasi_asal: 'VBA 1234' });
  const b = await addEq(gas, { serial_no: 'B1', lokasi_asal: 'VBA 1234' });
  const c = await addEq(gas, { serial_no: 'C1', lokasi_asal: 'VBA 1234' });
  await addVeh(gas);
  ok(await borrow(gas, U.ali, c.asset_no, 'Site'));
  assert.equal((await call(gas, U.ali, 'vehicleChecklist', { asset_no: 'K1' })).status, 403, 'staf bukan PIC');
  assert.equal((await call(gas, U.hr, 'vehicleChecklist', { asset_no: 'K1' })).status, 403, 'HR bukan PIC');
  const cl = ok(await call(gas, U.pic, 'vehicleChecklist', { asset_no: 'K1' }));
  assert.deepEqual(cl.dijangka.map((x) => x.asset_no), [a.asset_no, b.asset_no]);
  assert.deepEqual(cl.di_luar.map((x) => x.asset_no), [c.asset_no]);
  assert.equal(cl.audit_lepas, '');
  assert.equal((await call(gas, U.aud, 'vehicleChecklist', { asset_no: a.asset_no })).status, 400, 'bukan kenderaan');

  const items = [{ asset_no: a.asset_no, status: 'Ada' }, { asset_no: b.asset_no, status: 'Tiada', catatan: 'Tak jumpa' }];
  const base = { asset_no: 'K1', keadaan: 'Baik', items, gambar: { data: PNG_B64 } };
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, gambar: undefined })).status, 400, 'gambar wajib');
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, gambar: { data: PDF_B64 } })).status, 400, 'PDF ditolak');
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, keadaan: 'Rosak' })).status, 400, 'Rosak perlukan catatan');
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, items: [items[0]] })).status, 409, 'barang tertinggal');
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, items: [...items, { asset_no: c.asset_no, status: 'Ada' }] })).status, 409, 'barang lebih');
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, items: [items[0], { asset_no: b.asset_no, status: 'Hilang' }] })).status, 400);
  assert.equal((await call(gas, U.pic, 'recordVehicleAudit', { ...base, items: [items[0], items[0], items[1]] })).status, 400, 'berulang');
  assert.equal((await call(gas, U.ali, 'recordVehicleAudit', base)).status, 403);
  const auditFiles = () => [...gas.drive.files.values()].filter((f) => /_audit_/.test(f.getName()) && !f.trashed).length;
  assert.equal(auditFiles(), 0, 'gambar audit yang gagal dibuang');

  gas.mails.length = 0;
  const r = ok(await call(gas, U.pic, 'recordVehicleAudit', base));
  assert.deepEqual(r.ringkasan, { ada: 1, tiada: 1, rosak: 0 });
  assert.equal(r.emel_admin, true);
  assert.equal(r.kenderaan.diaudit_bulan_ini, true);
  assert.equal(r.kenderaan.audit_status, 'Baik');
  const mail = gas.mails.find((m) => m.to === 'aset@example.test');
  assert.match(mail.subject, /Audit kenderaan VBA 1234: 1 barang Tiada/);
  assert.match(mail.body, /Tak jumpa/);
  assert.match(mail.body, /TIDAK diubah automatik/);
  assert.ok(!mail.body.includes('pic@gmail.com'));
  assert.equal(assetRow(gas, b.asset_no).status_pinjaman, 'Tersedia');
  assert.equal(assetRow(gas, b.asset_no).audit_status, '', 'status aset barang tidak diubah');
  const kand = rowsOf(gas, 'AuditKandungan');
  assert.deepEqual(kand.map((k) => [k.kenderaan_no, String(k.asset_no), k.status, k.catatan]), [['K1', a.asset_no, 'Ada', ''], ['K1', b.asset_no, 'Tiada', 'Tak jumpa']]);
  const auditRow = rowsOf(gas, 'AuditKenderaan').find((x) => x.kenderaan_no === 'K1');
  assert.equal(rowsOf(gas, 'Audits').length, 0, 'audit kenderaan tidak masuk tab Audits peralatan');
  assert.equal(auditRow.auditor_nama, 'Pic Kenderaan');
  assert.equal(kand[0].audit_id, auditRow.audit_id);
  assert.equal(assetRow(gas, 'K1').photo_file_id, auditRow.photo_file_id, 'gambar audit jadi gambar kenderaan');

  gas.mails.length = 0;
  const allAda = [{ asset_no: a.asset_no, status: 'Ada' }, { asset_no: b.asset_no, status: 'Ada' }];
  assert.equal(ok(await call(gas, U.aud, 'recordVehicleAudit', { ...base, items: allAda })).emel_admin, false);
  assert.equal(gas.mails.length, 0, 'semua Ada + Baik: tiada emel');
  const d = ok(await call(gas, U.pic, 'getAsset', { asset_no: 'K1' }));
  assert.equal(d.audit.length, 2);
  const withIssue = d.audit.find((x) => x.kandungan.tiada === 1);
  assert.deepEqual(withIssue.masalah.map((m) => [m.asset_no, m.status, m.catatan]), [[b.asset_no, 'Tiada', 'Tak jumpa']]);
  assert.match(withIssue.masalah[0].label, /Megger MIT525/);
  assert.equal(ok(await call(gas, U.pic, 'getFile', { asset_no: 'K1', jenis: 'audit', audit_id: withIssue.audit_id })).mime, 'image/png');
  assert.equal((await call(gas, U.ali, 'getFile', { asset_no: 'K1', jenis: 'audit', audit_id: withIssue.audit_id })).status, 403);
  const cl2 = ok(await call(gas, U.pic, 'vehicleChecklist', { asset_no: 'K1' }));
  assert.equal(cl2.audit_lepas, myt(0));
  assert.deepEqual(cl2.dijangka.map((x) => x.status_lepas), ['Ada', 'Ada']);

  gas.mails.length = 0;
  ok(await call(gas, U.admin, 'recordVehicleAudit', { ...base, keadaan: 'Rosak', catatan: 'Tayar pancit', items: allAda }));
  assert.match(gas.mails[0].subject, /kenderaan rosak/);
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'AUDIT_VEHICLE' && /tiada 1/.test(l.butiran)));
});

test('Laporan Isnin: roadtax ke HR + Strategic (tamat/30/60/90/tiada), PIC diingatkan <= 30 hari, admin: belum diaudit + tanpa emel PIC; kalibrasi tanpa kenderaan', async () => {
  const gas = setupAmsGas({ settings: { roadtax_notify_emails: 'hr@example.test, strategic@example.test' } });
  await addVeh(gas, { serial_no: 'AAA 1', roadtax_expiry: myt(-3) });
  await addVeh(gas, { serial_no: 'AAA 2', roadtax_expiry: myt(20), pic_nama: 'Abu', pic_email: 'abu@gmail.com' });
  await addVeh(gas, { serial_no: 'AAA 3', roadtax_expiry: myt(45), pic_nama: '', pic_email: '' });
  await addVeh(gas, { serial_no: 'AAA 4', roadtax_expiry: myt(80) });
  await addVeh(gas, { serial_no: 'AAA 5', roadtax_expiry: myt(200) });
  await addVeh(gas, { serial_no: 'AAA 6' });
  gas.mails.length = 0;
  gas.ctx.weeklyReport();
  const hr = gas.mails.find((m) => /^\[Voltake AMS\] Roadtax kenderaan \d/.test(m.subject));
  assert.equal(hr.to, 'hr@example.test,strategic@example.test');
  assert.match(hr.body, /TELAH TAMAT \(1\)/);
  assert.match(hr.body, /Tamat dalam 30 hari \(1\)/);
  assert.match(hr.body, /31 hingga 60 hari \(1\)/);
  assert.match(hr.body, /61 hingga 90 hari \(1\)/);
  assert.match(hr.body, /Tiada tarikh roadtax dalam sistem \(1\)/);
  assert.ok(!hr.body.includes('AAA 5'), 'roadtax > 90 hari tak disenaraikan');
  assert.ok(!hr.body.includes('@'), 'tiada emel PIC dalam laporan');
  const toPic = gas.mails.filter((m) => m.to === 'pic@gmail.com');
  assert.equal(toPic.length, 1, 'satu emel setiap PIC');
  assert.match(toPic[0].body, /AAA 1/);
  assert.ok(!toPic[0].body.includes('AAA 4'), 'PIC: hanya tamat / <= 30 hari');
  assert.equal(gas.mails.filter((m) => m.to === 'abu@gmail.com').length, 1);
  const adm = gas.mails.find((m) => m.to === 'aset@example.test' && /Laporan mingguan/.test(m.subject));
  assert.match(adm.body, /Kenderaan belum diaudit bulan ini \(6\)/);
  assert.match(adm.body, /Kenderaan tanpa emel PIC \(1\)/);
  assert.ok(!/Kalibrasi/.test(adm.body), 'kenderaan tidak masuk bahagian kalibrasi');

  const gas2 = setupAmsGas();
  await addVeh(gas2, { roadtax_expiry: myt(-1) });
  gas2.mails.length = 0;
  gas2.ctx.weeklyReport();
  assert.ok(gas2.mails.some((m) => m.to === 'aset@example.test' && /Roadtax kenderaan/.test(m.subject)), 'roadtax_notify_emails kosong: guna admin');
});

test('Rak / Level: simpan, papar, betulkan semasa sahkan pulang; payload lama (tiada rak) tidak mengubah; lajur teks', async () => {
  const gas = setupAmsGas();
  const sh = gas.spreadsheet.getSheetByName('Assets');
  const h = sh.header();
  for (const k of ['rak', 'level', 'no_lama']) assert.ok(sh.formats.some((f) => f.col === h.indexOf(k) + 1 && f.f === '@'), 'format teks ' + k);
  for (const k of ['jenis_aset', 'pic_email', 'roadtax_expiry', 'nama_lokasi']) assert.equal(h.indexOf(k), -1, 'Assets tiada lajur kenderaan: ' + k);
  const vsh = gas.spreadsheet.getSheetByName('Kenderaan');
  for (const k of ['no_plat', 'roadtax_expiry', 'nama_lokasi', 'pic_email']) assert.ok(vsh.formats.some((f) => f.col === vsh.header().indexOf(k) + 1 && f.f === '@'), 'format teks Kenderaan ' + k);
  const a = await addEq(gas, { rak: ' B ', level: '3-1' });
  assert.deepEqual([a.rak, a.level], ['B', '3-1']);
  assert.equal((await call(gas, U.admin, 'saveAsset', { ...EQ, serial_no: 'X2', rak: 'x'.repeat(21) })).status, 400);
  ok(await call(gas, U.admin, 'saveAsset', { ...EQ, asset_no: a.asset_no, lokasi_asal: 'Stor B' }));
  assert.deepEqual([assetRow(gas, a.asset_no).rak, assetRow(gas, a.asset_no).level], ['B', '3-1'], 'payload tanpa rak: kekal');
  const [m] = ok(await borrow(gas, U.ali, a.asset_no, 'Site'));
  const mine = ok(await call(gas, U.ali, 'listMovements', { skop: 'saya' }));
  assert.deepEqual([mine[0].aset.rak, mine[0].aset.level, mine[0].aset.lokasi_asal], ['B', '3-1', 'Stor B']);
  ok(await call(gas, U.ali, 'returnAssets', { tarikh_pulang: myt(0), items: [{ movement_id: m.movement_id, keadaan_pulang: 'Baik' }] }));
  ok(await call(gas, U.admin, 'approveReturn', { movement_id: m.movement_id, keadaan_akhir: 'Baik', lokasi_akhir: 'HQ', rak: 'C', level: '1' }));
  assert.deepEqual([assetRow(gas, a.asset_no).rak, assetRow(gas, a.asset_no).level], ['C', '1']);
  assert.equal(ok(await call(gas, U.ali, 'listAssets', {})).aset[0].rak, 'C');
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'APPROVE_RETURN' && /rak C, level 1/.test(l.butiran)));
});

test('Naik taraf Sheet sedia ada: lajur baharu di hujung, ciri dimatikan sebelum setupSystem (frontend tahan GAS lama), aktif selepas', async () => {
  const gas = setupAmsGas();
  await addEq(gas);
  const sh = gas.spreadsheet.getSheetByName('Assets');
  const h = sh.header();
  const cut = h.indexOf('rak');
  sh.data = sh.data.map((line) => line.slice(0, cut));
  for (const t of ['Kenderaan', 'AuditKenderaan', 'RoadtaxLog', 'AuditKandungan', '_SyncLama']) gas.spreadsheet.deleteSheet(gas.spreadsheet.getSheetByName(t));
  const before = ok(await call(gas, U.admin, 'listAssets', {}));
  assert.deepEqual(before.ciri, { kenderaan: false, rak: false, audit_kenderaan: false, tak_perlu_kalibrasi: false, maintenance: false });
  assert.equal((await call(gas, U.admin, 'setTakPerluKalibrasi', { kategori: [{ nama: 'X', tak_perlu: true }] })).status, 409);
  assert.equal(before.aset[0].rak, '');
  ok(await call(gas, U.admin, 'saveAsset', { ...EQ, serial_no: 'OLD-2' }));
  ok(await call(gas, U.admin, 'saveAsset', { ...EQ, asset_no: '1', lokasi_asal: 'Stor' }));
  const veh = await call(gas, U.admin, 'saveAsset', VEH);
  assert.equal(veh.status, 409);
  assert.match(veh.error, /setupSystem/);
  gas.ctx.setupSystem();
  const h2 = sh.header();
  assert.deepEqual(h2.slice(0, cut), h.slice(0, cut), 'lajur lama kekal di tempat');
  assert.deepEqual(h2.slice(cut), ['rak', 'level', 'no_lama', 'tak_perlu_kalibrasi']);
  assert.deepEqual(ok(await call(gas, U.admin, 'listAssets', {})).ciri, { kenderaan: true, rak: true, audit_kenderaan: true, tak_perlu_kalibrasi: true, maintenance: true });
  assert.equal((await addVeh(gas)).asset_no, 'K1');
});

test('importKenderaan: tab Vehicles Compliance + tab UniTrack lama, deleted / plat tak sah dilangkau, tarikh & dokumen dibawa, padanan lokasi automatik, ulang = dilangkau', async () => {
  const gas = setupAmsGas();
  const e1 = await addEq(gas, { serial_no: 'A1', lokasi_asal: 'Hilux (VBA 1234)' });
  await addEq(gas, { serial_no: 'A2', lokasi_asal: 'Stor VBA12345' });
  const docId = '1DocIdAbCdEfGhIjKlMnOpQrStUv';
  gas.spreadsheet.insertSheet('IMPORT_KENDERAAN').data = [
    ['vehicle_id', 'jenis', 'plate_no', 'lokasi', 'keadaan', 'roadtax_expiry', 'doc_file_id', 'catatan', 'created_at', 'created_by', 'updated_at', 'updated_by', 'deleted', 'deleted_reason'],
    ['VEH-2026-00001', 'Kereta', 'vba 1234', 'HQ', 'Baik', '2027-01-31', docId, 'Kereta pool', '', '', '', '', 'FALSE', ''],
    ['VEH-2026-00002', 'Motosikal', 'JKL 55', 'Plant Gemas', 'Rosak', new Date('2026-12-25T00:00:00+08:00'), '', '', '', '', '', '', 'FALSE', ''],
    ['VEH-2026-00003', 'Kereta', 'DEL 1', 'HQ', 'Baik', '', '', '', '', '', '', '', 'TRUE', 'salah'],
    ['VEH-2026-00004', 'Kereta', 'BAD@@', 'HQ', 'Baik', '', '', '', '', '', '', '', 'FALSE', ''],
  ];
  gas.spreadsheet.insertSheet('IMPORT_MOTOSIKAL').data = [
    ['SENARAI MOTOSIKAL PLANT'],
    ['No.', 'Plate No.', 'Location', 'Condition', 'Expired Date', 'Document'],
    [1, 'MNO 7', 'Plant Kerian -PIC (ABU BAKAR)', 'Baik', '15/06/2027', `https://drive.google.com/file/d/${docId}/view`],
    [2, 'JKL55', 'Plant Gemas', 'Baik', '', ''],
  ];
  const r1 = gas.ctx.importKenderaan();
  assert.equal(r1.ditambah, 3);
  assert.equal(r1.dilangkau, 1);
  assert.equal(r1.dipadankan, 1);
  assert.ok(r1.amaran.some((w) => /BAD@@/.test(w)));
  assert.equal(r1.pic_auto, 1);
  assert.ok(rowsOf(gas, 'Assets').every((r) => !/^K/.test(r.asset_no)), 'kenderaan tidak masuk Assets');
  const veh = vehRows(gas);
  assert.deepEqual(veh.map((r) => r.pic_nama), ['', '', 'Abu Bakar'], 'PIC dari teks lokasi');
  assert.deepEqual(veh.map((r) => [r.asset_no, r.serial_no, r.kategori, r.lokasi_asal, r.roadtax_expiry]), [
    ['K1', 'VBA 1234', 'Kereta', 'HQ', '2027-01-31'],
    ['K2', 'JKL 55', 'Motosikal', 'Plant Gemas', '2026-12-25'],
    ['K3', 'MNO 7', 'Motosikal', 'Plant Kerian', '2027-06-15'],
  ]);
  assert.equal(veh[0].roadtax_file_id, docId);
  assert.equal(veh[2].roadtax_file_id, docId);
  assert.equal(veh[0].nama_lokasi, 'Hilux (VBA 1234)', 'padanan automatik (Stor VBA12345 bukan plat ini)');
  assert.match(veh[0].catatan, /Kereta pool/);
  assert.match(veh[0].catatan, /VEH-2026-00001/);
  assert.match(veh[1].catatan, /Keadaan \(Compliance\): Rosak/);
  assert.equal(veh[0].pic_email, '');
  assert.equal(rowsOf(gas, 'RoadtaxLog').length, 3);
  assert.equal(ok(await call(gas, U.admin, 'listAssets', {})).aset.find((x) => x.asset_no === e1.asset_no).kenderaan_no, 'K1');
  const again = gas.ctx.importKenderaan();
  assert.equal(again.ditambah, 0);
  assert.equal(again.dilangkau, 4);
  assert.equal(rowsOf(gas, 'RoadtaxLog').length, 3);
});

// ---------------------------------------------------------------- sync sistem AMS lama

const OLD_HEAD = ['No', 'Category', 'Make', 'Model', 'Serial No', 'Location Origin', 'Expired Date', 'Cert', 'Calibration By', 'Test Set Picture', 'Current Location', 'Current Holder', 'Last Audit Date', 'Audit Status', 'Remark', 'Audit Picture', 'Status Pinjaman'];
const H = (k) => OLD_HEAD.indexOf(k);
const oldRow = (no, sn, over = {}) => {
  const o = {
    No: no, Category: 'Test Set', Make: 'Fluke', Model: '1587', 'Serial No': sn, 'Location Origin': 'HQ', 'Expired Date': '15/03/2030', Cert: '',
    'Calibration By': 'SIRIM', 'Test Set Picture': '', 'Current Location': 'HQ', 'Current Holder': '', 'Last Audit Date': '05/11/2020', 'Audit Status': 'Baik',
    Remark: '', 'Audit Picture': '', 'Status Pinjaman': 'Tersedia', ...over,
  };
  return OLD_HEAD.map((k) => o[k]);
};
function oldDb(gas, rows) {
  const ss = gas.ctx.SpreadsheetApp.create('AMS LAMA');
  const sh = ss.getSheetByName('Sheet1');
  sh.setName('MASTERLIST');
  sh.data = [OLD_HEAD, ...rows];
  gas.store.AMS_LAMA_SPREADSHEET_ID = ss.id;
  return sh;
}

test('Sync sistem lama: semak tanpa ubah, sync pertama (lama menang), aset baharu, No bertindih, dilupus, tiada dalam lama, kenderaan tak disentuh, ulang = tiada perubahan', async () => {
  const gas = setupAmsGas();
  const imp = gas.spreadsheet.insertSheet('IMPORT_MASTERLIST');
  imp.data = [OLD_HEAD, oldRow(1, 'FL-1'), oldRow(2, 'FL-2'), oldRow(3, 'FL-3'), oldRow(4, 'FL-4')];
  gas.ctx.importMasterlist();
  gas.spreadsheet.deleteSheet(imp);
  ok(await call(gas, U.admin, 'disposeAsset', { asset_no: '3', sebab: 'Rosak teruk' }));
  assert.equal((await addEq(gas, { serial_no: 'NEW-5' })).asset_no, '5');
  await addVeh(gas);
  ok(await call(gas, U.admin, 'saveAsset', { ...EQ, asset_no: '2', kategori: 'Test Set', make: 'Fluke', model: '1587', serial_no: 'FL-2', lokasi_asal: 'HQ', calib_expiry: '2030-03-15', rak: 'A', level: '2' }));
  oldDb(gas, [
    oldRow(1, 'FL-1', { Model: '1587 FC' }),
    oldRow(2, 'FL-2'),
    oldRow(3, 'FL-3'),
    oldRow(5, 'OLD-5', { Make: 'Hioki' }),
    oldRow(6, 'FL-6', { Make: 'Kyoritsu', 'Status Pinjaman': 'Dipinjam', 'Current Holder': 'Ahmad', 'Current Location': 'Site Lama' }),
  ]);
  const before = JSON.stringify(rowsOf(gas, 'Assets'));
  const dry = gas.ctx.semakSyncLama();
  assert.equal(JSON.stringify(rowsOf(gas, 'Assets')), before, 'semakan tidak mengubah Assets');
  assert.deepEqual([dry.baru, dry.kemaskini, dry.dilupus, dry.tiada_dalam_lama], [2, 1, 1, 1]);
  const rep = rowsOf(gas, 'SYNC_LAMA_LAPORAN');
  assert.equal(rep[0].jenis, 'RINGKASAN');
  assert.ok(rep.some((r) => r.jenis === 'KEMAS KINI' && String(r.asset_no) === '1' && /model: "1587" -> "1587 FC"/.test(r.butiran)));
  assert.ok(rep.some((r) => r.jenis === 'DILUPUS' && String(r.asset_no) === '3'));
  assert.ok(rep.some((r) => r.jenis === 'TIADA DALAM LAMA' && String(r.asset_no) === '4'));
  assert.ok(rep.some((r) => r.jenis === 'BARU' && String(r.no_lama) === '5' && /sudah diguna/.test(r.butiran)));

  const res = gas.ctx.syncLama();
  assert.equal(res.baru, 2);
  assert.equal(assetRow(gas, '1').model, '1587 FC');
  assert.equal(assetRow(gas, '1').no_lama, '1');
  assert.equal(assetRow(gas, '1').updated_by, 'sync-lama');
  assert.equal(assetRow(gas, '2').no_lama, '2');
  assert.notEqual(assetRow(gas, '2').updated_by, 'sync-lama', 'paut sahaja: updated_* tidak diubah');
  assert.deepEqual([assetRow(gas, '2').rak, assetRow(gas, '2').level], ['A', '2'], 'Rak/Level tidak disentuh');
  assert.equal(assetRow(gas, '5').serial_no, 'NEW-5', 'aset AMS tidak ditimpa');
  assert.equal(assetRow(gas, '5').no_lama, '');
  const old5 = rowsOf(gas, 'Assets').find((r) => r.no_lama === '5');
  assert.deepEqual([String(old5.asset_no), old5.make], ['7', 'Hioki']);
  const a6 = assetRow(gas, '6');
  assert.deepEqual([a6.make, a6.no_lama, a6.status_pinjaman, a6.pemegang_nama, a6.lokasi_semasa], ['Kyoritsu', '6', 'Dipinjam', 'Ahmad', 'Site Lama']);
  assert.equal(rowsOf(gas, 'Assets').filter((r) => String(r.asset_no) === '3').length, 1);
  assert.equal(rowsOf(gas, 'Assets').find((r) => String(r.asset_no) === '3').deleted, 'TRUE', 'aset dilupus tidak dihidupkan');
  assert.equal(assetRow(gas, 'K1').updated_by, 'aset@voltake.com', 'kenderaan tidak disentuh');
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'SYNC_LAMA'));

  const res2 = gas.ctx.syncLama();
  assert.deepEqual([res2.baru, res2.kemaskini, res2.konflik], [0, 0, 0], 'ulang: tiada perubahan');
  assert.equal(rowsOf(gas, '_SyncLama').length, 4);
  assert.equal(ok(await call(gas, U.admin, 'listAssets', {})).aset.find((x) => x.asset_no === '7').make, 'Hioki');
});

test('Sync 3 hala: perubahan AMS kekal, perubahan lama masuk, konflik dilapor sekali; kalibrasi & audit terkini menang; pinjaman aktif AMS dilangkau', async () => {
  const gas = setupAmsGas();
  const sh = oldDb(gas, [oldRow(1, 'FL-1'), oldRow(2, 'FL-2'), oldRow(3, 'FL-3')]);
  assert.equal(gas.ctx.syncLama().baru, 3);
  const eq = (no, over) => ({ asset_no: no, kategori: 'Test Set', make: 'Fluke', model: '1587', serial_no: 'FL-' + no, lokasi_asal: 'HQ', calib_expiry: '2030-03-15', calib_by: 'SIRIM', ...over });
  ok(await call(gas, U.admin, 'saveAsset', eq('1', { make: 'Fluke Corp' })));
  ok(await call(gas, U.admin, 'saveAsset', eq('2', { lokasi_asal: 'Stor A' })));
  ok(await borrow(gas, U.ali, '3', 'Site'));
  sh.data[1][H('Model')] = '1587 FC';
  sh.data[1][H('Expired Date')] = '01/01/2031';
  sh.data[1][H('Calibration By')] = 'Lab X';
  sh.data[2][H('Location Origin')] = 'Stor B';
  sh.data[2][H('Last Audit Date')] = '01/12/2021';
  sh.data[2][H('Audit Status')] = 'Rosak';
  sh.data[2][H('Remark')] = 'Kabel putus';
  sh.data[3][H('Status Pinjaman')] = 'Dipinjam';
  sh.data[3][H('Current Holder')] = 'Ahmad';
  sh.data[3][H('Current Location')] = 'Site Lama';
  const r = gas.ctx.syncLama();
  assert.equal(assetRow(gas, '1').make, 'Fluke Corp', 'perubahan AMS kekal');
  assert.equal(assetRow(gas, '1').model, '1587 FC', 'perubahan lama masuk');
  assert.deepEqual([assetRow(gas, '1').calib_expiry, assetRow(gas, '1').calib_by], ['2031-01-01', 'Lab X']);
  assert.ok(rowsOf(gas, 'CalibrationLog').some((l) => String(l.asset_no) === '1' && l.catatan === 'Sync dari sistem AMS lama' && l.tarikh_luput === '2031-01-01' && /^CAL-\d{4}-00001$/.test(l.log_id)));
  assert.equal(r.konflik, 1);
  assert.equal(assetRow(gas, '2').lokasi_asal, 'Stor A', 'konflik: AMS kekal');
  assert.ok(rowsOf(gas, 'SYNC_LAMA_LAPORAN').some((x) => x.jenis === 'KONFLIK' && /lokasi_asal: AMS "Stor A", lama "Stor B"/.test(x.butiran)));
  assert.deepEqual([assetRow(gas, '2').last_audit_date, assetRow(gas, '2').audit_status, assetRow(gas, '2').audit_remark], ['2021-12-01', 'Rosak', 'Kabel putus']);
  assert.ok(rowsOf(gas, 'Audits').some((a) => String(a.asset_no) === '2' && a.auditor_nama === '(sistem lama)' && a.keadaan === 'Rosak'));
  assert.deepEqual([assetRow(gas, '3').status_pinjaman, assetRow(gas, '3').pemegang_nama], ['Dipinjam', 'Ali Technician'], 'pinjaman aktif AMS tidak ditimpa');
  assert.ok(rowsOf(gas, 'SYNC_LAMA_LAPORAN').some((x) => x.jenis === 'NOTA' && /pinjaman aktif/.test(x.butiran)));
  assert.equal(gas.ctx.syncLama().konflik, 0, 'konflik dilapor sekali sahaja');

  ok(await call(gas, U.admin, 'recalibrate', { asset_no: '1', tarikh_kalibrasi: myt(0), tarikh_luput: '2099-06-30', calib_by: 'SIRIM', sijil: { data: PDF_B64 } }));
  gas.ctx.syncLama();
  assert.equal(assetRow(gas, '1').calib_expiry, '2099-06-30', 'kalibrasi AMS lebih baharu kekal');

  sh.data[1][H('Make')] = 'Fluke Lama';
  sh.data[1][H('Remark')] = '=HYPERLINK("x")';
  sh.data[1][H('Last Audit Date')] = '02/02/2022';
  gas.ctx.syncLama();
  assert.equal(assetRow(gas, '1').make, 'Fluke Corp', 'kedua-dua berubah: AMS kekal');
  assert.equal(assetRow(gas, '1').audit_remark, '\'=HYPERLINK("x")', 'formula disanitasi');
});

test('Sync: kawalan > 50% berubah dibatalkan tanpa tulisan kecuali syncLamaPaksa; No lama merujuk aset lain (SN beza) = SEMAK; header salah ditolak', () => {
  const gas = setupAmsGas();
  const sh = oldDb(gas, Array.from({ length: 12 }, (_, i) => oldRow(i + 1, 'SN-' + (i + 1))));
  assert.equal(gas.ctx.syncLama().baru, 12);
  sh.data.forEach((l, i) => { if (i > 0) l[H('Make')] = 'XXX'; });
  const before = JSON.stringify(rowsOf(gas, 'Assets'));
  const r = gas.ctx.syncLama();
  assert.equal(r.dibatal, true);
  assert.equal(JSON.stringify(rowsOf(gas, 'Assets')), before, 'dibatal: tiada tulisan');
  assert.equal(rowsOf(gas, 'SYNC_LAMA_LAPORAN')[1].jenis, 'DIBATAL');
  assert.equal(gas.ctx.syncLamaPaksa().kemaskini, 12);
  assert.ok(rowsOf(gas, 'Assets').every((x) => x.make === 'XXX'));

  sh.data[1][H('Serial No')] = 'LAIN-1';
  const s = gas.ctx.syncLama();
  assert.equal(s.semak, 1);
  assert.equal(assetRow(gas, '1').serial_no, 'SN-1');
  assert.ok(rowsOf(gas, 'SYNC_LAMA_LAPORAN').some((x) => x.jenis === 'SEMAK' && /No. siri berbeza/.test(x.butiran)));

  sh.data[0] = sh.data[0].map((x) => (x === 'No' ? 'Nombor' : x));
  assert.throws(() => gas.ctx.semakSyncLama(), /Header tak dikenali/);
});

test('Sync harian: perlu AMS_LAMA_SPREADSHEET_ID, trigger tanpa pendua, dihentikan; emel admin bila konflik / gagal sahaja; sumber IMPORT_MASTERLIST', async () => {
  const gas = setupAmsGas();
  assert.throws(() => gas.ctx.semakSyncLama(), /Tiada sumber/);
  assert.throws(() => gas.ctx.pasangSyncHarian(), /AMS_LAMA_SPREADSHEET_ID/);
  gas.spreadsheet.insertSheet('IMPORT_MASTERLIST').data = [OLD_HEAD, oldRow(1, 'FL-1')];
  assert.equal(gas.ctx.syncLama().baru, 1);
  const sh = oldDb(gas, [oldRow(1, 'FL-1')]);
  gas.ctx.pasangSyncHarian();
  gas.ctx.pasangSyncHarian();
  const t = gas.triggers.filter((x) => x.handler === 'syncLamaHarian');
  assert.deepEqual(t.map((x) => [x.everyDays, x.hour]), [[1, 6]]);
  gas.mails.length = 0;
  gas.ctx.syncLamaHarian();
  assert.equal(gas.mails.length, 0, 'tiada konflik: senyap');
  ok(await call(gas, U.admin, 'saveAsset', { asset_no: '1', kategori: 'Test Set', make: 'Fluke', model: '1587', serial_no: 'FL-1', lokasi_asal: 'Stor AMS', calib_expiry: '2030-03-15', calib_by: 'SIRIM' }));
  sh.data[1][H('Location Origin')] = 'Stor Lama';
  gas.ctx.syncLamaHarian();
  assert.equal(gas.mails.length, 1);
  assert.equal(gas.mails[0].to, 'aset@example.test');
  assert.match(gas.mails[0].subject, /1 perkara perlu disemak/);
  gas.mails.length = 0;
  gas.store.AMS_LAMA_SPREADSHEET_ID = 'tiada-id';
  assert.throws(() => gas.ctx.syncLamaHarian(), /Tak dapat buka spreadsheet AMS lama/);
  assert.match(gas.mails[0].subject, /GAGAL/);
  assert.equal(gas.ctx.hentikanSyncHarian(), 1);
  assert.equal(gas.triggers.filter((x) => x.handler === 'syncLamaHarian').length, 0);
  assert.deepEqual(gas.triggers.map((x) => x.handler), ['weeklyReport', 'dailyReminders'], 'trigger lain kekal');
});

test('Pindah kenderaan dari Assets ke tab Kenderaan (setupSystem): no K kekal, PIC dari lokasi, audit dipindah, lajur kenderaan lama dibuang, ulang = tiada perubahan', async () => {
  const gas = setupAmsGas();
  const ss = gas.spreadsheet;
  // Keadaan selepas kod 21/12/2026: kenderaan sebagai baris Assets + lajur kenderaan dalam Assets
  for (const t of ['Kenderaan', 'AuditKenderaan']) ss.deleteSheet(ss.getSheetByName(t));
  const sh = ss.getSheetByName('Assets');
  const LEG = ['jenis_aset', 'pic_nama', 'pic_email', 'roadtax_expiry', 'roadtax_file_id', 'nama_lokasi'];
  sh.data[0] = sh.header().concat(LEG);
  const e1 = await addEq(gas, { serial_no: 'VES9833', lokasi_asal: 'VES 9833' });   // no. siri sama bunyi dengan plat: bukan kenderaan
  const h = sh.header();
  const put = (o) => { sh.data[sh.getLastRow()] = h.map((k) => o[k] ?? ''); };
  put({ asset_no: 'K1', jenis_aset: 'Kenderaan', kategori: 'Kereta', serial_no: 'VES 9833', lokasi_asal: 'HQ -PIC (HAIRYIZAD)', lokasi_semasa: 'HQ -PIC (HAIRYIZAD)', status_pinjaman: 'Tersedia', roadtax_expiry: '2027-03-01', roadtax_file_id: '1RtDocAbCdEfGhIjKlMnOpQrSt', last_audit_date: myt(0), audit_status: 'Baik', deleted: 'FALSE' });
  put({ asset_no: 'K2', jenis_aset: 'Kenderaan', kategori: 'Motosikal', serial_no: 'PRA 8141', lokasi_asal: 'SELARONG', pic_nama: 'Siti', pic_email: 'siti@gmail.com', deleted: 'FALSE' });
  put({ asset_no: 'K3', jenis_aset: 'Kenderaan', kategori: 'Kereta', serial_no: 'RAD 2188', lokasi_asal: 'HQ', deleted: 'TRUE', deleted_reason: 'Dilupus: jual' });
  const ah = ss.getSheetByName('Audits');
  ah.data[ah.getLastRow()] = ah.header().map((k) => ({ audit_id: 'AUD-00009', asset_no: 'K1', tarikh: myt(0), keadaan: 'Baik', photo_file_id: 'p1', auditor_nama: 'Pic', deleted: 'FALSE' })[k] ?? '');

  const before = ok(await call(gas, U.admin, 'listAssets', {}));
  assert.equal(before.ciri.kenderaan, false);
  assert.deepEqual(before.aset.map((a) => a.asset_no), [e1.asset_no], 'baris kenderaan lama tidak muncul sebagai peralatan');

  gas.ctx.setupSystem();
  const v = vehRows(gas);
  assert.deepEqual(v.map((r) => [r.asset_no, r.serial_no, r.kategori, r.lokasi_asal, r.pic_nama, r.pic_email, r.deleted]), [
    ['K1', 'VES 9833', 'Kereta', 'HQ', 'Hairyizad', '', 'FALSE'],
    ['K2', 'PRA 8141', 'Motosikal', 'SELARONG', 'Siti', 'siti@gmail.com', 'FALSE'],
    ['K3', 'RAD 2188', 'Kereta', 'HQ', '', '', 'TRUE'],
  ]);
  assert.deepEqual([v[0].roadtax_expiry, v[0].roadtax_file_id, v[0].audit_status], ['2027-03-01', '1RtDocAbCdEfGhIjKlMnOpQrSt', 'Baik']);
  assert.deepEqual(rowsOf(gas, 'Assets').map((r) => r.asset_no), [e1.asset_no], 'Assets: peralatan sahaja');
  for (const k of LEG) assert.equal(sh.header().indexOf(k), -1, 'lajur lama dibuang: ' + k);
  assert.equal(assetRow(gas, e1.asset_no).serial_no, 'VES9833', 'data peralatan tidak beralih lajur');
  assert.equal(rowsOf(gas, 'Audits').length, 0);
  assert.deepEqual(rowsOf(gas, 'AuditKenderaan').map((a) => [a.audit_id, a.kenderaan_no, a.photo_file_id]), [['AUD-00009', 'K1', 'p1']]);
  assert.ok(rowsOf(gas, 'AuditLog').some((l) => l.tindakan === 'PINDAH_KENDERAAN' && /1 PIC diisi dari lokasi/.test(l.butiran)));

  const after = ok(await call(gas, U.admin, 'listAssets', {}));
  assert.equal(after.ciri.kenderaan, true);
  assert.deepEqual(after.aset.map((a) => a.asset_no), [e1.asset_no, 'K1', 'K2']);
  assert.equal(after.aset[0].kenderaan_no, 'K1', 'peralatan di lokasi "VES 9833" dalam kenderaan K1');
  const d = ok(await call(gas, U.admin, 'getAsset', { asset_no: 'K1' }));
  assert.equal(d.audit.length, 1);
  assert.equal(d.kandungan.dijangka.length, 1);
  assert.equal((await addVeh(gas, { serial_no: 'NEW 1' })).asset_no, 'K4', 'nombor dilupus tidak diguna semula');

  const snap = JSON.stringify([rowsOf(gas, 'Kenderaan'), rowsOf(gas, 'Assets'), sh.header()]);
  gas.ctx.setupSystem();
  assert.equal(JSON.stringify([rowsOf(gas, 'Kenderaan'), rowsOf(gas, 'Assets'), sh.header()]), snap, 'ulang: tiada perubahan');
});
