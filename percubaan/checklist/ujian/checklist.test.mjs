// Ujian backend Checklist Chargeman (kod .gs sebenar dalam mock Apps Script). Ikut IPD modul 6 dan PRD 7.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { signEnvelope } from '../../../functions/_lib/sign.js';
import { CONFIG_CONTOH, dataContoh } from '../simulasi/contoh.js';
import * as F from '../web/fields.js';
import * as R from '../web/rules.js';

const { createGas, loadGas } = createRequire(import.meta.url)('../../../tools/test/gas-mock.js');
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'q'.repeat(48);
const U = {
  pic: { email: 'pic.ujian@example.test', nama: 'Pic Ujian', roles: ['pic'] },
  pic2: { email: 'pic.dua@example.test', nama: 'Pic Dua', roles: ['pic'] },
  mgr: { email: 'mgr.ujian@example.test', nama: 'Pengurus Ujian', roles: ['manager'] },
  adm: { email: 'adm.ujian@example.test', nama: 'Admin Ujian', roles: ['admin'] },
  sup: { email: 'super.ujian@example.test', nama: 'Super Ujian', roles: ['superadmin'] },
  lain: { email: 'lain.ujian@example.test', nama: 'Lain', roles: ['viewer'] },
};
const JPG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xFF, 0xDA, 0, 2, 1, 2, 3, 0xFF, 0xD9]).toString('base64');
const JPG_EXIF = Buffer.from([0xFF, 0xD8, 0xFF, 0xE1, 0, 8, 69, 120, 105, 102, 0, 0, 0xFF, 0xDA, 0, 2, 1, 0xFF, 0xD9]).toString('base64');
const klon = (x) => JSON.parse(JSON.stringify(x));
let seq = 0;
const rid = () => 'ujian-req-' + (++seq);

async function call(gas, user, action, payload = {}) {
  const body = JSON.stringify(await signEnvelope(SECRET, action, payload, user));
  return JSON.parse(gas.ctx.doPost({ postData: { contents: body } }).getContent());
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const gagal = (r, status, re) => { assert.equal(r.ok, false, 'sepatutnya gagal'); assert.equal(r.status, status, JSON.stringify(r)); if (re) assert.match(r.error, re); };

async function sedia({ emel = 'alert@example.test', plant = 'UJIAN', mula = '2026-10-26' } = {}) {
  const gas = loadGas(createGas({ props: { SPREADSHEET_ID: 's', ROOT_FOLDER_ID: 'r', ENV: 'prod', MODULE_SECRET: SECRET }, spreadsheetName: 'VP-Checklist' }), path.join(DIR, 'gas'));
  gas.ctx.setupSystem();
  const p = { plant_code: plant, nama: 'Loji Ujian', kapasiti: '8 MWac', status: 'draf', emel_alert: emel, tarikh_mula: mula };
  ok(await call(gas, U.adm, 'savePlant', { ...p, baharu: true }));
  const c = ok(await call(gas, U.adm, 'savePlantConfig', { plant_code: plant, config: CONFIG_CONTOH }));
  ok(await call(gas, U.adm, 'savePlant', { ...p, status: 'aktif' }));
  return { gas, config_id: c.config_id, plant: p };
}
const badan = (s, tarikh, n, lebih, extra = {}) => ({ client_req_id: rid(), plant_code: 'UJIAN', config_id: s.config_id, tarikh, diisi_pada: tarikh + 'T02:00:00Z', data: dataContoh(CONFIG_CONTOH, n, lebih), ...extra });
const foto = (jenis, x = {}) => ({ client_photo_id: rid(), jenis, data: JPG, ...x });
const SLOT = ['W1_1', 'W1_2', 'W2_1', 'W2_2', 'W3_1', 'W3_2', 'W4_1', 'W4_2', 'W5', 'W6', 'W7'];
const WAJIB = () => SLOT.map((slot) => foto('wajib', { slot }));
async function hantar(s, user, b, gambar = WAJIB()) {
  const r = ok(await call(s.gas, user, 'submitChecklist', b));
  for (let i = 0; i < gambar.length; i += 3) ok(await call(s.gas, user, 'addPhotos', { checklist_id: r.checklist_id, batch_id: rid(), foto: gambar.slice(i, i + 3) }));
  return { ...r, siap: ok(await call(s.gas, user, 'finishChecklist', { checklist_id: r.checklist_id, foto_ids: gambar.map((g) => g.client_photo_id) })) };
}
const tab = (s, n) => s.gas.spreadsheet.getSheetByName(n).rows();
const MASALAH = {
  'stn.1.lv.A.mccb.1QA5': { v: 'Off', c: 'Inverter diselenggara' }, 'stn.1.lv.A.mccb.1QA7': { v: 'Off', c: 'Inverter diselenggara' }, 'stn.1.lv.A.mccb.1QA8': { v: 'Off', c: 'Inverter diselenggara' },
  'swg.export.counter': { v: 121, c: 'Shutdown TNB' }, 'swg.incoming.counter': { v: 121, c: 'Shutdown TNB' },
};

test('fields.js, rules.js dan VP*.gs selaras dengan sumber', () => {
  execFileSync(process.execPath, [path.join(DIR, 'alat/selaras.mjs'), '--semak'], { stdio: 'pipe' });
});

test('katalog: 212 medan, 5 spare, tiada key berulang, 207 diisi', () => {
  const k = F.buatKatalog(CONFIG_CONTOH);
  assert.equal(k.length, 212);
  assert.equal(k.filter((f) => f.spare).length, 5);
  assert.equal(new Set(k.map((f) => f.key)).size, 212);
  assert.equal(R.semakBorang(CONFIG_CONTOH, k, dataContoh(), null).jumlah, 207);
  assert.deepEqual(k.filter((f) => !f.wajib).map((f) => f.key), ['chg.2.a', 'stn.1.sf6_bar', 'stn.1.lv.A.irr', 'stn.1.lv.B.irr', 'stn.2.sf6_bar', 'stn.2.lv.A.irr', 'stn.2.lv.B.irr']);
});

test('config: ID berulang, spare luar julat, min > max, slot gambar kosong ditolak', () => {
  const cuba = (fn) => { const c = klon(CONFIG_CONTOH); fn(c); return F.semakConfig(c).join(' | '); };
  assert.equal(cuba(() => {}), '');
  assert.match(cuba((c) => { c.station[1].id = '1'; }), /berulang/);
  assert.match(cuba((c) => { c.station[0].panel[0].mccb.spare = [18]; }), /spare 18 luar julat/);
  assert.match(cuba((c) => { c.had.volt_kv = { min: 35, max: 31 }; }), /min lebih besar/);
  assert.match(cuba((c) => { c.foto_wajib = []; }), /Gambar wajib/);
  assert.match(cuba((c) => { c.foto_wajib[0].label = ''; }), /Label gambar W1 kosong/);
  for (const c of [null, [], 'x', {}, { station: 5 }, { switchgear: { feeder: [null] }, station: [null], am: [null], foto_wajib: [null] }]) assert.ok(F.semakConfig(c).length, 'mesti ditolak tanpa ralat JS');
});

test('minggu ISO hujung tahun: 28/12/2026 dan 03/01/2027 = minggu 53 tahun 2026', () => {
  assert.deepEqual([F.mingguIso('2026-12-28'), F.mingguIso('2027-01-03')].map((w) => [w.tahun, w.minggu]), [[2026, 53], [2026, 53]]);
  assert.deepEqual([F.mingguIso('2027-01-04').minggu, F.mingguIso('2026-11-03').minggu, F.mingguIso('2026-11-16').minggu], [1, 45, 47]);
  assert.equal(F.tarikhSah('2026-02-30'), false);
});

test('had tepat: 31.35 dan 34.65 diterima; 31.34 dan 34.66 ditanda', () => {
  const k = F.buatKatalog(CONFIG_CONTOH);
  const kod = (v) => R.semakBorang(CONFIG_CONTOH, k, dataContoh(CONFIG_CONTOH, 0, { 'swg.export.v_ry': { v } }), null).tanda.map((t) => t.kod);
  assert.deepEqual([kod(31.35), kod(34.65), kod(31.34), kod(34.66)], [[], [], ['LUAR_HAD'], ['LUAR_HAD']]);
});

test('peraturan: status, sebab tak diambil, suis berubah, counter menurun, oil level', () => {
  const k = F.buatKatalog(CONFIG_CONTOH);
  const semak = (lebih, lepas = null, cfg = CONFIG_CONTOH) => R.semakBorang(cfg, k, dataContoh(cfg, 0, lebih), lepas);
  assert.equal(semak({ 'chg.led': { v: 'Not OK' } }).tiada_catatan.length, 1);
  let h = semak({ 'stn.1.lv.A.amp': { x: 'Tiada meter' } });
  assert.deepEqual([h.kosong, h.tiada_catatan, h.tanda[0].kod, h.tanda[0].alert], [[], [], 'TAK_DIAMBIL', false]);
  assert.equal(semak({ 'stn.1.lv.A.amp': { x: 'Lain-lain' } }).tiada_catatan.length, 1, 'Lain-lain perlu diterangkan');
  assert.equal(semak({ 'stn.1.lv.A.amp': { x: 'Reka' } }).ralat.length, 1);
  h = semak({ 'swg.export.counter': { v: 119 }, 'stn.1.rmu.G3.ds': { v: 'Open' } }, dataContoh());
  assert.deepEqual(h.tanda.map((t) => [t.kod, t.alert]), [['BERUBAH', false], ['SUIS_BERUBAH', true]]);
  assert.match(h.tanda[0].sebab, /menurun/);
  assert.equal(semak({ 'swg.export.counter': { v: 119 } }, null).tanda.length, 0, 'tiada checklist terdahulu: dilangkau');
  const oil = { 'stn.1.tx.temp': { v: 45 }, 'stn.1.tx.level': { v: 9 } };
  assert.equal(semak(oil).tanda.length, 0, 'jalur belum aktif: tiada tanda');
  const aktif = klon(CONFIG_CONTOH); aktif.had.oil_level.aktif = true;
  assert.equal(semak(oil, null, aktif).tanda[0].kod, 'LUAR_HAD');
  for (const [key, d] of [['stn.1.lv.A.mccb.1QA6', { v: 'On' }], ['constructor', { v: 1 }], ['swg.export.v_ry', { v: '33' }], ['swg.export.counter', { v: 1.5 }], ['stn.1.tx.level', { v: 11 }], ['stn.1.tx.time', { v: '25:00' }], ['chg.led', { v: 'On' }]]) {
    assert.equal(semak({ [key]: d }).ralat.length, 1, key);
  }
});

test('setupSystem: 11 tab, trigger 09:00, selamat diulang; lajur kurang ditambah tanpa padam data', async () => {
  const s = await sedia();
  assert.equal(s.gas.spreadsheet.getSheets().length, 11);
  assert.deepEqual(s.gas.triggers.map((t) => [t.handler, t.hour]), [['semakMinggu', 9]]);
  const sh = s.gas.spreadsheet.getSheetByName('Plants');
  sh.deleteColumn(sh.header().indexOf('kapasiti') + 1);
  s.gas.ctx.setupSystem();
  assert.ok(sh.header().includes('kapasiti'));
  assert.equal(tab(s, 'Plants')[0].nama, 'Loji Ujian');
  assert.equal(s.gas.triggers.length, 1);
  assert.equal(tab(s, 'Settings').length, 4);
});

test('set normal: tiada tanda, tiada emel; 212 medan boleh dibaca balik', async () => {
  const s = await sedia();
  const b = badan(s, '2026-11-03', 0);
  const r = await hantar(s, U.pic, b);
  assert.match(r.checklist_id, /^CHK-UJIAN-\d{4}-00001$/);
  assert.equal(r.siap.status, 'Dihantar');
  assert.equal(s.gas.mails.length, 0);
  const d = ok(await call(s.gas, U.mgr, 'getChecklist', { checklist_id: r.checklist_id }));
  assert.deepEqual(d.data, b.data);
  assert.deepEqual([d.tahun, d.minggu, d.bil_flag, d.bil_gambar, d.pic, d.milik, d.boleh_betul], [2026, 45, 0, 11, 'Pic Ujian', false, false]);
  assert.ok(JSON.stringify(b.data).length < 12000);
});

test('set bermasalah: MCCB_OFF x3 + BERUBAH x2, disekat tanpa catatan, satu emel walaupun diulang', async () => {
  const s = await sedia();
  await hantar(s, U.pic, badan(s, '2026-11-03', 0));
  const tanpa = klon(MASALAH); delete tanpa['stn.1.lv.A.mccb.1QA7'].c;
  gagal(await call(s.gas, U.pic, 'submitChecklist', badan(s, '2026-11-16', 0, tanpa)), 422, /1 perkara perlukan catatan: .*1QA7/);
  const r = await hantar(s, U.pic, badan(s, '2026-11-16', 0, MASALAH));
  assert.deepEqual(tab(s, 'Flags').map((f) => f.kod).sort(), ['BERUBAH', 'BERUBAH', 'MCCB_OFF', 'MCCB_OFF', 'MCCB_OFF']);
  ok(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: r.checklist_id }));
  ok(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: r.checklist_id }));
  assert.equal(s.gas.mails.length, 1);
  assert.equal(s.gas.mails[0].to, 'alert@example.test');
  assert.match(s.gas.mails[0].body, /1QA5: Off\n {2}Catatan: Inverter diselenggara/);
  assert.doesNotMatch(s.gas.mails[0].body, /CB Counter/, 'perubahan counter tak beralert');
  const h = ok(await call(s.gas, U.mgr, 'listChecklists', { plant_code: 'UJIAN' }));
  assert.ok(h.terlepas.some((w) => w.minggu === 46 && w.status === 'Lewat'), 'minggu 46 tertinggal nampak');
  assert.ok(!h.terlepas.some((w) => w.minggu === 45 || w.minggu === 47));
});

test('putus semasa hantar: data, gambar dan selesai boleh diulang tanpa pendua', async () => {
  const s = await sedia();
  const isu = { client_req_id: rid(), butiran: 'Pintu panel longgar', criticality: 'High' };
  const b = badan(s, '2026-11-03', 0, {}, { isu_baharu: [isu] });
  const a = ok(await call(s.gas, U.pic, 'submitChecklist', b));
  const a2 = ok(await call(s.gas, U.pic, 'submitChecklist', b));
  assert.equal(a2.checklist_id, a.checklist_id);
  assert.equal(a2.ulang, true);
  assert.deepEqual(a2.isu, a.isu);
  gagal(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: a.checklist_id }), 422, /Gambar wajib belum lengkap/);
  const kump = { checklist_id: a.checklist_id, batch_id: rid(), foto: WAJIB() };
  const baki = kump.foto.splice(3), lain = [];
  while (baki.length) lain.push({ ...kump, batch_id: rid(), foto: baki.splice(0, 3) });
  for (const k of [kump, kump, ...lain]) ok(await call(s.gas, U.pic, 'addPhotos', k));
  const fi = foto('isu', { issue_id: a.isu[isu.client_req_id] });
  gagal(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: a.checklist_id, foto_ids: [fi.client_photo_id] }), 503);
  ok(await call(s.gas, U.pic, 'addPhotos', { checklist_id: a.checklist_id, batch_id: rid(), foto: [fi, foto('tambahan', { kapsyen: 'Pandangan am' })] }));
  ok(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: a.checklist_id }));
  assert.deepEqual([tab(s, 'Checklists').length, tab(s, 'ChecklistData').length, tab(s, 'Photos').length, tab(s, 'Issues').length, tab(s, 'IssueLog').length], [1, 1, 13, 1, 1]);
  assert.equal(s.gas.mails.length, 1, 'isu High hantar alert');
  // Baris isu hilang di tengah (contoh pelaksanaan terputus): dihantar semula, disambung sekali
  const b2 = badan(s, '2026-11-10', 0, {}, { isu_baharu: [{ client_req_id: rid(), butiran: 'Lampu', criticality: 'Low' }] });
  const asal = s.gas.ctx.simpanIsu_;
  s.gas.ctx.simpanIsu_ = () => { throw new Error('putus'); };
  gagal(await call(s.gas, U.pic, 'submitChecklist', b2), 500);
  s.gas.ctx.simpanIsu_ = asal;
  const c = ok(await call(s.gas, U.pic, 'submitChecklist', b2));
  assert.equal(Object.keys(c.isu).length, 1);
  assert.deepEqual([tab(s, 'Checklists').length, tab(s, 'Issues').length, tab(s, 'IssueLog').length], [2, 2, 3]);
});

test('gambar: hanya JPEG tanpa EXIF; had bilangan; ID Drive tak pernah keluar', async () => {
  const s = await sedia();
  const r = ok(await call(s.gas, U.pic, 'submitChecklist', badan(s, '2026-11-03', 0)));
  const tambah = (f, user = U.pic) => call(s.gas, user, 'addPhotos', { checklist_id: r.checklist_id, batch_id: rid(), foto: f });
  gagal(await tambah([foto('wajib', { slot: 'W1_1', data: JPG_EXIF })]), 400, /lokasi/);
  gagal(await tambah([foto('wajib', { slot: 'W1_1', data: Buffer.from('<svg onload=alert(1)>xxxx').toString('base64') })]), 400, /JPEG/);
  gagal(await tambah([foto('wajib', { slot: 'W9' })]), 400);
  gagal(await tambah([foto('isu', { issue_id: 'ISU-LAIN' })]), 400);
  gagal(await tambah([foto('tambahan'), foto('tambahan'), foto('tambahan'), foto('tambahan')]), 400);
  gagal(await tambah([foto('tambahan')], U.pic2), 403);
  for (let i = 0; i < 10; i++) ok(await tambah([foto('tambahan')]));
  gagal(await tambah([foto('tambahan')]), 400, /Had gambar/);
  const w = WAJIB();
  while (w.length) ok(await tambah(w.splice(0, 3)));
  ok(await call(s.gas, U.pic, 'finishChecklist', { checklist_id: r.checklist_id }));
  gagal(await tambah([foto('tambahan')]), 409, /dikunci/);
  const d = ok(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id }));
  assert.equal(d.foto.length, 21);
  assert.ok(!JSON.stringify(d).includes('file-'), 'file_id tak didedah');
  assert.equal(ok(await call(s.gas, U.pic, 'getFile', { photo_id: d.foto[0].photo_id })).data, JPG);
});

test('pembetulan: sebab wajib, sendiri <= 48 jam, versi bertembung ditolak, versi asal kekal', async () => {
  const s = await sedia();
  const r = await hantar(s, U.pic, badan(s, '2026-11-03', 0));
  const data = dataContoh(CONFIG_CONTOH, 0, { 'swg.export.mw': { v: 6.6 } });
  const p = { checklist_id: r.checklist_id, versi: 1, data, sebab: 'Salah taip' };
  gagal(await call(s.gas, U.pic, 'correctChecklist', { ...p, sebab: ' ' }), 400, /Sebab/);
  gagal(await call(s.gas, U.pic2, 'correctChecklist', p), 403);
  gagal(await call(s.gas, U.mgr, 'correctChecklist', p), 403);
  assert.equal(ok(await call(s.gas, U.pic, 'correctChecklist', p)).versi, 2);
  gagal(await call(s.gas, U.adm, 'correctChecklist', p), 409);
  const kini = ok(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id }));
  assert.deepEqual([kini.status, kini.versi, kini.data['swg.export.mw'].v, kini.versi_list.length, kini.versi_list[1].oleh], ['Dibetulkan', 2, 6.6, 2, 'Pic Ujian']);
  const lama = ok(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id, versi: 1 }));
  assert.equal(lama.data['swg.export.mw'].v, dataContoh()['swg.export.mw'].v);
  const sh = s.gas.spreadsheet.getSheetByName('Checklists');
  sh.data[1][sh.header().indexOf('diterima_pada')] = new Date(Date.now() - 49 * 3600e3).toISOString();
  gagal(await call(s.gas, U.pic, 'correctChecklist', { ...p, versi: 2 }), 403, /48 jam/);
  assert.equal(ok(await call(s.gas, U.adm, 'correctChecklist', { ...p, versi: 2 })).versi, 3);
});

test('isu: Existing pada checklist berikut, berhenti bila Selesai, PDF lama tak berubah', async () => {
  const s = await sedia();
  const a = await hantar(s, U.pic, badan(s, '2026-11-03', 0, {}, { isu_baharu: [{ client_req_id: rid(), butiran: 'Kabel longgar', criticality: 'Medium', key: 'stn.1.relay' }] }));
  const isu = ok(await call(s.gas, U.pic, 'getOfflinePack')).plants[0].isu;
  assert.equal(isu.length, 1);
  const b = await hantar(s, U.pic, badan(s, '2026-11-10', 0, {}, { isu_log: [{ issue_id: isu[0].issue_id, catatan: 'Masih longgar' }] }));
  const jenis = async (id) => ok(await call(s.gas, U.mgr, 'getChecklist', { checklist_id: id })).isu.map((i) => [i.jenis, i.status, i.catatan]);
  assert.deepEqual(await jenis(a.checklist_id), [['New', 'Terbuka', '']]);
  assert.deepEqual(await jenis(b.checklist_id), [['Existing', 'Terbuka', 'Masih longgar']]);
  gagal(await call(s.gas, U.pic, 'updateIssue', { issue_id: isu[0].issue_id, status: 'Selesai', catatan: 'x' }), 403);
  gagal(await call(s.gas, U.mgr, 'updateIssue', { issue_id: isu[0].issue_id, status: 'Selesai' }), 400, /Catatan/);
  ok(await call(s.gas, U.mgr, 'updateIssue', { issue_id: isu[0].issue_id, status: 'Selesai', catatan: 'Diketatkan' }));
  const c = await hantar(s, U.pic, badan(s, '2026-11-17', 0));
  assert.deepEqual(await jenis(c.checklist_id), []);
  assert.deepEqual(await jenis(b.checklist_id), [['Existing', 'Terbuka', 'Masih longgar']]);
  const l = ok(await call(s.gas, U.mgr, 'listIssues', {})).isu[0];
  assert.deepEqual([l.status, l.tindakan, l.selesai_oleh, l.log.length], ['Selesai', 'Diketatkan', 'Pengurus Ujian', 3]);
});

test('akses: role salah 403; plant tak aktif, tarikh depan, config asing ditolak; emel tak dipulangkan', async () => {
  const s = await sedia();
  const b = badan(s, '2026-11-03', 0);
  gagal(await call(s.gas, U.mgr, 'submitChecklist', b), 403);
  for (const a of ['savePlant', 'savePlantConfig', 'getPlantConfig', 'deleteChecklist', 'getSettings', 'saveSettings', 'exportReadings', 'updateIssue']) gagal(await call(s.gas, U.pic, a, {}), 403);
  for (const a of Object.keys(s.gas.ctx.ACTION_ROLES)) gagal(await call(s.gas, U.lain, a, {}), 403);
  gagal(await call(s.gas, U.pic, 'submitChecklist', { ...b, tarikh: '2099-01-01' }), 400, /masa depan/);
  gagal(await call(s.gas, U.pic, 'submitChecklist', { ...b, config_id: 'LAIN-v1' }), 400);
  const kosong = klon(b.data); delete kosong['fap.ac'];
  gagal(await call(s.gas, U.pic, 'submitChecklist', { ...b, data: kosong }), 422, /1 medan belum diisi: Fire Alarm Panel - AC Supply/);
  await hantar(s, U.pic, b);
  gagal(await call(s.gas, U.pic2, 'submitChecklist', b), 403);
  for (const [a, p] of [['getHome'], ['getOfflinePack'], ['listChecklists'], ['listIssues'], ['getTrend', { plant_code: 'UJIAN' }], ['getChecklist', { checklist_id: tab(s, 'Checklists')[0].checklist_id }]]) {
    assert.ok(!JSON.stringify(ok(await call(s.gas, U.pic, a, p || {}))).includes('@'), a + ' tak pulangkan emel');
  }
  ok(await call(s.gas, U.adm, 'savePlant', { ...s.plant, status: 'tidak_aktif' }));
  gagal(await call(s.gas, U.pic, 'submitChecklist', badan(s, '2026-11-10', 0)), 409);
  assert.equal(ok(await call(s.gas, U.pic, 'getHome')).plants.length, 0);
  assert.equal(ok(await call(s.gas, U.sup, 'getHome')).plants.length, 1);
});

test('dua PIC minggu sama: dua rekod, amaran pendua, ID berbeza', async () => {
  const s = await sedia();
  const a = await hantar(s, U.pic, badan(s, '2026-11-03', 0));
  const b = await hantar(s, U.pic2, badan(s, '2026-11-04', 0));
  assert.notEqual(a.checklist_id, b.checklist_id);
  assert.equal(a.pendua.length, 0);
  assert.deepEqual(b.pendua.map((x) => [x.checklist_id, x.pic]), [[a.checklist_id, 'Pic Ujian']]);
});

test('input berbahaya disimpan sebagai teks', async () => {
  const s = await sedia();
  const r = await hantar(s, U.pic, badan(s, '2026-11-03', 0, { 'am.lvdb': { v: 'Not OK', c: '=1+1' } }, { saksi: '<img onerror=x>', isu_baharu: [{ client_req_id: rid(), butiran: '=HYPERLINK("x")', criticality: 'Low' }] }));
  assert.equal(tab(s, 'Flags')[0].catatan, "'=1+1");
  assert.equal(tab(s, 'Issues')[0].butiran, "'=HYPERLINK(\"x\")");
  const d = ok(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id }));
  assert.deepEqual([d.tanda[0].catatan, d.saksi, d.isu[0].butiran], ['=1+1', '<img onerror=x>', '=HYPERLINK("x")']);
});

test('config baharu: rekod lama guna versi lama; label gambar kosong sekat pengaktifan', async () => {
  const s = await sedia();
  const r = await hantar(s, U.pic, badan(s, '2026-11-03', 0));
  const c = klon(CONFIG_CONTOH); c.station[0].panel[0].mccb.bilangan = 10; c.station.push({ ...klon(c.station[1]), id: '3', label: 'Station 3' });
  assert.equal(ok(await call(s.gas, U.adm, 'savePlantConfig', { plant_code: 'UJIAN', config: c, versi: 1 })).versi, 2);
  gagal(await call(s.gas, U.adm, 'savePlantConfig', { plant_code: 'UJIAN', config: CONFIG_CONTOH, versi: 1 }), 409);
  const d = ok(await call(s.gas, U.mgr, 'getChecklist', { checklist_id: r.checklist_id }));
  assert.equal(F.buatKatalog(d.config).length, 212);
  assert.equal(F.buatKatalog(ok(await call(s.gas, U.pic, 'getOfflinePack')).plants[0].config).length, 212 - 7 + 76);
  c.foto_wajib[0].label = 'BELUM DITETAPKAN 1';
  gagal(await call(s.gas, U.adm, 'savePlantConfig', { plant_code: 'UJIAN', config: c, versi: 2 }), 409, /label gambar/);
  ok(await call(s.gas, U.adm, 'savePlant', { ...s.plant, plant_code: 'DUA', status: 'draf', baharu: true }));
  gagal(await call(s.gas, U.adm, 'savePlant', { ...s.plant, plant_code: 'DUA', status: 'aktif' }), 409, /perlu config/);
  ok(await call(s.gas, U.adm, 'savePlantConfig', { plant_code: 'DUA', config: c }));
  gagal(await call(s.gas, U.adm, 'savePlant', { ...s.plant, plant_code: 'DUA', status: 'aktif' }), 409, /label gambar/);
  c.station[0].panel[0].mccb.spare = [99];
  gagal(await call(s.gas, U.adm, 'savePlantConfig', { plant_code: 'DUA', config: c }), 400, /spare 99/);
});

test('trend dan eksport: titik sebenar sahaja, banding ikut tarikh, had 12 bulan', async () => {
  const s = await sedia();
  await hantar(s, U.pic, badan(s, '2026-11-17', 2));
  await hantar(s, U.pic, badan(s, '2026-11-03', 0, { 'stn.1.lv.A.amp': { x: 'Tiada meter' } }));
  const t = ok(await call(s.gas, U.pic, 'getTrend', { plant_code: 'UJIAN' })).titik;
  assert.deepEqual(t.map((x) => [x.tarikh, 'stn.1.lv.A.amp' in x.nilai]), [['2026-11-03', false], ['2026-11-17', true]]);
  assert.equal(tab(s, 'Flags').filter((f) => f.kod === 'BERUBAH').length, 0, 'rekod lewat diisi tak dibanding dengan masa depan');
  const e = ok(await call(s.gas, U.mgr, 'exportReadings', { plant_code: 'UJIAN', dari: '2026-11-01', hingga: '2026-11-30' }));
  assert.equal(e.rekod.length, 2);
  assert.equal(Object.keys(e.rekod[1].data).length, 207);
  gagal(await call(s.gas, U.mgr, 'exportReadings', { plant_code: 'UJIAN', dari: '2025-01-01', hingga: '2026-11-30' }), 400, /12 bulan/);
});

test('peringatan: Jumaat belum submit, Isnin terlepas, hari lain diam', async () => {
  const s = await sedia({ mula: '2026-11-02' });
  ok(await call(s.gas, U.adm, 'saveSettings', { emel_peringatan: 'bos@example.test', portal_url: 'https://portal.example.test' }));
  const pada = (d) => s.gas.ctx.semakMingguPada_(s.gas.spreadsheet, d).join();
  assert.equal(pada('2026-11-04'), '');
  assert.equal(pada('2026-11-06'), 'PERINGATAN');
  assert.equal(pada('2026-11-09'), 'TERLEPAS');
  assert.match(s.gas.mails[1].body, /Loji Ujian/);
  await hantar(s, U.pic, badan(s, '2026-11-10', 0));
  assert.equal(pada('2026-11-13'), '');
  assert.equal(pada('2026-11-16'), '');
  assert.equal(pada('2026-11-02'), '', 'sebelum tarikh mula');
  gagal(await call(s.gas, U.adm, 'saveSettings', { emel_peringatan: 'bukan emel' }), 400);
});

test('padam lembut: sebab wajib; minggu jadi terbuka semula; hantar semula tak hidupkan rekod', async () => {
  const s = await sedia();
  const b = badan(s, '2026-11-03', 0, {}, { isu_baharu: [{ client_req_id: rid(), butiran: 'X', criticality: 'Low' }] });
  const r = await hantar(s, U.pic, b);
  gagal(await call(s.gas, U.adm, 'deleteChecklist', { checklist_id: r.checklist_id }), 400);
  ok(await call(s.gas, U.adm, 'deleteChecklist', { checklist_id: r.checklist_id, sebab: 'Rekod ujian' }));
  gagal(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id }), 404);
  gagal(await call(s.gas, U.pic, 'submitChecklist', b), 410);
  assert.equal(tab(s, 'Checklists')[0].deleted_reason, 'Rekod ujian');
  assert.equal(ok(await call(s.gas, U.mgr, 'listIssues', {})).isu.length, 0);
});

test('gambar wajib: 4 perkara x 2 station + 3 laluan kabel; bacaan yang tak dapat diambil tak perlukan gambar', async () => {
  const s = await sedia();
  assert.deepEqual(F.slotFoto(CONFIG_CONTOH).map((x) => x.id).sort(), [...SLOT].sort());
  assert.equal(F.slotFoto(CONFIG_CONTOH)[1].label, 'Tx Oil Temperature - Station 2');
  const r = ok(await call(s.gas, U.pic, 'submitChecklist', badan(s, '2026-11-03', 0, { 'stn.2.sf6': { x: 'Peralatan berkunci' } })));
  const siap = () => call(s.gas, U.pic, 'finishChecklist', { checklist_id: r.checklist_id });
  const tambah = (slot) => call(s.gas, U.pic, 'addPhotos', { checklist_id: r.checklist_id, batch_id: rid(), foto: slot.map((x) => foto('wajib', { slot: x })) });
  gagal(await tambah(['W1']), 400, /tak sah/);
  ok(await tambah(['W1_1', 'W2_1', 'W3_1'])); ok(await tambah(['W4_1', 'W1_2', 'W2_2']));
  gagal(await siap(), 422, /Silica gel decolorization - Station 2/);
  ok(await tambah(['W3_2']));
  gagal(await siap(), 422, /33 kV Power Cable - Laluan kabel/);
  ok(await tambah(['W5', 'W6', 'W7']));
  ok(await siap());
  // Pembetulan yang isi semula bacaan itu tak boleh menuntut gambar yang tiada semasa submit
  const d = ok(await call(s.gas, U.pic, 'getChecklist', { checklist_id: r.checklist_id }));
  ok(await call(s.gas, U.pic, 'correctChecklist', { checklist_id: r.checklist_id, versi: 1, data: { ...d.data, 'stn.2.sf6': { v: 'Green' } }, saksi: '', sebab: 'Panel sudah dibuka' }));
  ok(await call(s.gas, U.pic, 'addPhotos', { checklist_id: r.checklist_id, batch_id: rid(), foto: [foto('tambahan')] }));
  ok(await siap());
});

test('config gambar: medan tak dikenali dan ID bertindih ditolak; config lama tanpa medan kekal sekali sahaja', () => {
  const c = klon(CONFIG_CONTOH);
  c.foto_wajib[0].medan = 'tx.entah';
  assert.match(F.semakConfig(c).join(), /tak dikenali/);
  c.foto_wajib[0].medan = 'kabel.tiada';
  assert.match(F.semakConfig(c).join(), /tak dikenali/);
  c.foto_wajib = [{ id: 'W1', label: 'A', min: 1, medan: 'sf6' }, { id: 'W1_1', label: 'B', min: 1 }];
  assert.match(F.semakConfig(c).join(), /bertindih/);
  c.foto_wajib = [{ id: 'W1', label: 'A', min: 1 }];
  assert.deepEqual(F.semakConfig(c), []);
  assert.deepEqual(F.slotFoto(c).map((x) => [x.id, x.langkah]), [['W1', 'foto']]);
});

test('E/Switch: TX feeder mula dengan Open; config boleh tukar atau kosongkan; Closed ditanda bila berubah', () => {
  const lalai = (c) => Object.fromEntries(F.buatKatalog(c).filter((f) => f.key.endsWith('.es')).map((f) => [f.key, f.lalai]));
  assert.deepEqual(lalai(CONFIG_CONTOH), { 'stn.1.rmu.G2.es': 'Open', 'stn.1.rmu.G3.es': '', 'stn.2.rmu.G2.es': 'Open', 'stn.2.rmu.G3.es': '' });
  const c = klon(CONFIG_CONTOH);
  c.station[0].rmu[1].lalai_es = ''; c.station[1].rmu[2].lalai_es = 'Closed';
  assert.deepEqual(F.semakConfig(c), []);
  assert.deepEqual([lalai(c)['stn.1.rmu.G2.es'], lalai(c)['stn.2.rmu.G3.es']], ['', 'Closed']);
  c.station[0].rmu[1].lalai_es = 'Entah';
  assert.match(F.semakConfig(c).join(), /pilihan awal E\/Switch/);
  const h = R.semakBorang(CONFIG_CONTOH, F.buatKatalog(CONFIG_CONTOH), dataContoh(CONFIG_CONTOH, 0, { 'stn.1.rmu.G2.es': { v: 'Closed' } }), dataContoh());
  assert.deepEqual(h.tanda.map((t) => t.kod), ['SUIS_BERUBAH']);
});
