// UserAccess format matriks (11/12/2026): satu baris satu staf, satu lajur satu modul.
// Migrasi dari format lama, baca kedua-dua format, setAccess tulis satu baris, skop per modul, nama ikut Staff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupAccessGas, addStaff, addAccess, SUPER_EMAIL } from './helpers.mjs';

const SUPER = { email: SUPER_EMAIL, nama: 'Pentadbir Ujian', roles: ['superadmin'], isSuper: true, isAdmin: true };
const LEGACY_HEADER = ['email', 'module_id', 'roles', 'skop', 'tamat_pada', 'created_at', 'created_by', 'updated_at', 'updated_by', 'deleted', 'deleted_reason'];

/** Tukar tab UserAccess kepada format lama (seperti Sheet produksi sebelum 11/12/2026). */
function makeLegacy(gas, rows) {
  const sh = gas.spreadsheet.getSheetByName('UserAccess');
  sh.data = [LEGACY_HEADER, ...rows.map((r) => LEGACY_HEADER.map((h) => r[h] ?? (h === 'deleted' ? 'FALSE' : '')))];
}
/** Objek dari konteks vm Apps Script -> objek biasa (deepStrictEqual semak prototaip). */
const plain = (x) => JSON.parse(JSON.stringify(x));
const ua = (gas) => gas.spreadsheet.getSheetByName('UserAccess').rows();
const ss = (gas) => gas.spreadsheet;

function seedStaff(gas) {
  addStaff(gas, { staff_id: 'VE0100', email: 'auzan@voltake.com', nama: 'Auzan', department: 'PSS', designation: 'Manager PSS' });
  addStaff(gas, { staff_id: 'VE0101', email: 'abdurrahman@voltake.com', nama: 'Abdurrahman', department: 'OMP', designation: 'Engineer' });
  addStaff(gas, { staff_id: 'VE0102', email: 'farah@voltake.com', nama: 'Farah', department: 'HR', designation: 'Executive HR' });
}

test('Matriks: setupSystem cipta UserAccess satu baris superadmin dengan lajur modul', () => {
  const gas = setupAccessGas();
  const sh = ss(gas).getSheetByName('UserAccess');
  assert.deepEqual(sh.header().slice(0, 12), ['email', 'nama', 'portal', 'hr', 'costcalc', 'gwr', 'ams', 'claimpro', 'compliance', 'claimreport', 'voltrack', 'skop']);
  assert.deepEqual(ua(gas).map((r) => [r.email, r.nama, r.portal]), [[SUPER_EMAIL, 'Pentadbir Ujian', 'superadmin']]);
});

test('Format lama dibaca sama (sebelum migrasi); setupSystem tukar ke matriks, salinan lama kekal, idempotent', () => {
  const gas = setupAccessGas();
  seedStaff(gas);
  makeLegacy(gas, [
    { email: SUPER_EMAIL, module_id: '*', roles: 'superadmin' },
    { email: 'auzan@voltake.com', module_id: 'costcalc', roles: 'user,admin' },
    { email: 'auzan@voltake.com', module_id: 'gwr', roles: 'manager', skop: 'dept=OMP,PSS' },
    { email: 'auzan@voltake.com', module_id: 'compliance', roles: 'pss,staff_self' },
    { email: 'auzan@voltake.com', module_id: 'ams', roles: 'staff' },
    { email: 'Abdurrahman@Voltake.com ', module_id: 'gwr', roles: 'engineer' },
    { email: 'abdurrahman@voltake.com', module_id: 'gwr', roles: 'supervisor' },              // baris pendua: digabung
    { email: 'abdurrahman@voltake.com', module_id: 'claimpro', roles: 'staff', deleted: 'TRUE' }, // dipadam: tak dibawa
    { email: 'abdurrahman@voltake.com', module_id: 'ams', roles: 'staff', tamat_pada: '2020-01-01' }, // tamat: tak dibawa
    { email: 'farah@voltake.com', module_id: 'hr', roles: 'hr_admin' },
    { email: 'farah@voltake.com', module_id: 'voltrack', roles: 'admin,claim' },
  ]);
  const before = {
    auzan: plain(gas.ctx.effectiveAccess_(ss(gas), 'auzan@voltake.com')),
    abd: plain(gas.ctx.effectiveAccess_(ss(gas), 'abdurrahman@voltake.com')),
  };
  assert.deepEqual(before.auzan.scope, { gwr: 'dept=OMP,PSS' });
  assert.deepEqual(before.abd.roles, { gwr: ['engineer', 'supervisor'] });
  // setAccess ditolak selagi format lama (elak tulis separuh)
  assert.throws(() => plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'farah@voltake.com', sebab: 'Uji', changes: [{ module_id: 'ams', roles: ['staff'] }] })), /format lama/);

  gas.ctx.setupSystem();
  assert.ok(gas.logs.some((l) => /UserAccess ditukar ke matriks: 11 baris lama -> 4 staf/.test(l)), gas.logs.join('\n'));
  const lama = ss(gas).getSheetByName('UserAccess_lama');
  assert.ok(lama, 'salinan lama');
  assert.equal(lama.rows().length, 11);
  const rows = ua(gas);
  assert.equal(rows.length, 4, 'satu baris setiap staf');
  const by = Object.fromEntries(rows.map((r) => [r.email, r]));
  assert.deepEqual([by['auzan@voltake.com'].nama, by['auzan@voltake.com'].costcalc, by['auzan@voltake.com'].gwr, by['auzan@voltake.com'].compliance, by['auzan@voltake.com'].skop],
    ['Auzan', 'user,admin', 'manager', 'pss,staff_self', 'gwr=OMP,PSS']);
  assert.deepEqual([by['abdurrahman@voltake.com'].gwr, by['abdurrahman@voltake.com'].claimpro, by['abdurrahman@voltake.com'].ams], ['engineer,supervisor', '', '']);
  assert.equal(by[SUPER_EMAIL].portal, 'superadmin');
  // akses efektif sama sebelum & selepas
  assert.deepEqual(plain(gas.ctx.effectiveAccess_(ss(gas), 'auzan@voltake.com')), before.auzan);
  assert.deepEqual(plain(gas.ctx.effectiveAccess_(ss(gas), 'abdurrahman@voltake.com')), before.abd);
  // validasi dropdown deleted ikut lajur nama (bukan nombor lajur lama)
  const sh = ss(gas).getSheetByName('UserAccess');
  const delCol = sh.header().indexOf('deleted') + 1;
  assert.ok(sh.validations.every((v) => v.col === delCol), JSON.stringify(sh.validations.map((v) => v.col)));
  // jalan semula: tiada migrasi / salinan kedua
  gas.ctx.setupSystem();
  assert.equal(ua(gas).length, 4);
  assert.equal(ss(gas).getSheets().filter((x) => x.name.startsWith('UserAccess_lama')).length, 1);
});

test('setAccess: semua perubahan dalam satu baris; buang role = sel kosong; skop per modul; log setiap modul', () => {
  const gas = setupAccessGas();
  seedStaff(gas);
  let r = plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'auzan@voltake.com', sebab: 'Onboard', changes: [
    { module_id: 'costcalc', roles: ['user', 'admin'] }, { module_id: 'gwr', roles: ['manager'], skop: 'dept=OMP,PSS' },
    { module_id: 'hr', roles: ['interviewer'], skop: 'dept=pss' }, { module_id: 'ams', roles: ['staff'] }] }));
  assert.equal(r.changed, 4);
  let rows = ua(gas).filter((x) => x.email === 'auzan@voltake.com');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].nama, rows[0].costcalc, rows[0].gwr, rows[0].hr, rows[0].ams, rows[0].skop], ['Auzan', 'user,admin', 'manager', 'interviewer', 'staff', 'gwr=OMP,PSS; hr=PSS']);
  assert.deepEqual(r.access.scope, { gwr: 'dept=OMP,PSS', hr: 'dept=PSS' });
  // tarik gwr: sel kosong + skop gwr dibuang; modul lain tak disentuh
  r = plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'auzan@voltake.com', sebab: 'Tukar jawatan', changes: [{ module_id: 'gwr', roles: [] }] }));
  assert.equal(r.changed, 1);
  rows = ua(gas).filter((x) => x.email === 'auzan@voltake.com');
  assert.deepEqual([rows.length, rows[0].gwr, rows[0].costcalc, rows[0].skop], [1, '', 'user,admin', 'hr=PSS']);
  // tiada perubahan sebenar
  assert.equal(plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'auzan@voltake.com', sebab: 'Sama', changes: [{ module_id: 'ams', roles: ['staff'] }] })).changed, 0);
  const log = ss(gas).getSheetByName('AccessChangeLog').rows().filter((x) => x.staff_email === 'auzan@voltake.com');
  assert.deepEqual(log.map((x) => [x.module_id, x.roles_lama, x.roles_baru]), [
    ['costcalc', '', 'user,admin'], ['gwr', '', 'manager [dept=OMP,PSS]'], ['hr', '', 'interviewer [dept=PSS]'], ['ams', '', 'staff'], ['gwr', 'manager [dept=OMP,PSS]', '']]);
  assert.throws(() => plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'auzan@voltake.com', sebab: 'x y', changes: [{ module_id: 'gwr', roles: ['manager'], skop: 'OMP' }] })), /Skop mesti/);
});

test('Lajur modul baru ditambah sendiri; baris pendua (edit manual) digabung; nama & emel ikut perubahan Staff', () => {
  const gas = setupAccessGas();
  seedStaff(gas);
  // modul baru dalam tab Modules
  const mods = ss(gas).getSheetByName('Modules');
  const mh = mods.header();
  mods.data.push(mh.map((k) => ({ module_id: 'project', nama: 'Project', path: '/project/', ikon: 'briefcase', roles_sah: 'user,admin', susunan: 9, status: 'aktif', deleted: 'FALSE' }[k] ?? '')));
  gas.ctx.setupSystem();
  assert.ok(ss(gas).getSheetByName('UserAccess').header().includes('project'));
  // pendua manual
  addAccess(gas, 'farah@voltake.com', 'hr', 'hr_admin');
  const sh = ss(gas).getSheetByName('UserAccess');
  const h = sh.header();
  sh.data.push(h.map((k) => ({ email: 'farah@voltake.com', claimpro: 'staff,admin', deleted: 'FALSE' }[k] ?? '')));
  assert.deepEqual(plain(gas.ctx.effectiveAccess_(ss(gas), 'farah@voltake.com')).roles, { hr: ['hr_admin'], claimpro: ['staff', 'admin'] });
  plain(gas.ctx.setAccess_(ss(gas), SUPER, { email: 'farah@voltake.com', sebab: 'Tambah', changes: [{ module_id: 'project', roles: ['admin'] }] }));
  const live = ua(gas).filter((x) => x.email === 'farah@voltake.com' && x.deleted !== 'TRUE');
  assert.equal(live.length, 1);
  assert.deepEqual([live[0].hr, live[0].claimpro, live[0].project], ['hr_admin', 'staff,admin', 'admin']);
  // Staff tukar nama & emel -> baris UserAccess ikut
  gas.ctx.updateStaff_(ss(gas), SUPER, { staff_id: 'VE0102', sebab: 'Betulkan', fields: { nama: 'Farah Aziz', email: 'farah.aziz@voltake.com' } });
  const moved = ua(gas).filter((x) => x.deleted !== 'TRUE' && x.email.startsWith('farah'));
  assert.deepEqual(moved.map((x) => [x.email, x.nama]), [['farah.aziz@voltake.com', 'Farah Aziz']]);
  assert.deepEqual(plain(gas.ctx.effectiveAccess_(ss(gas), 'farah.aziz@voltake.com')).roles.project, ['admin']);
});

test('listAccess: satu objek setiap staf (roles + skop per modul), format dilapor', () => {
  const gas = setupAccessGas();
  seedStaff(gas);
  addAccess(gas, 'auzan@voltake.com', 'gwr', 'manager', { skop: 'dept=OMP,PSS' });
  addAccess(gas, 'auzan@voltake.com', 'ams', 'staff');
  const d = plain(gas.ctx.listAccess_(ss(gas), SUPER));
  assert.equal(d.format, 'matriks');
  const a = d.access.find((x) => x.email === 'auzan@voltake.com');
  assert.deepEqual(a, { email: 'auzan@voltake.com', roles: { gwr: ['manager'], ams: ['staff'] }, skop: { gwr: 'dept=OMP,PSS' } });
  assert.equal(d.access.length, 2);
});
