// Ujian Fasa 2F: GWR OMP + PSS (IPD seksyen 6: F-30 hingga F-34) + gateway /public/api untuk tandatangan klien.
import test from 'node:test';
import assert from 'node:assert/strict';
import { signEnvelope } from '../../functions/_lib/sign.js';
import { setupGwrGas, GWR_SECRET, PNG_B64, installCaches, ORIGIN, env, ctx } from './helpers.mjs';
import * as pub from '../../functions/public/api/[[path]].js';

const U = {
  mgr: { email: 'mgr.pss@voltake.com', nama: 'Manager PSS', staff_id: 'VE40', department: 'PSS', roles: ['manager'] },
  eng: { email: 'eng.pss@voltake.com', nama: 'Engineer PSS', staff_id: 'VE41', department: 'PSS', roles: ['engineer'] },
  tech: { email: 'ali@gmail.com', nama: 'Ali Technician', staff_id: 'VE10', department: 'PSS', roles: ['technician'] },
  tech2: { email: 'abu@gmail.com', nama: 'Abu Technician', staff_id: 'VE11', department: 'PSS', roles: ['technician'] },
  omp: { email: 'sup.omp@voltake.com', nama: 'Supervisor OMP', staff_id: 'VE50', department: 'OMP', roles: ['supervisor'] },
  both: { email: 'gm@voltake.com', nama: 'GM Ops', staff_id: 'VE60', department: 'MGMT', roles: ['manager'], scope: 'dept=OMP,PSS' },
  hr: { email: 'hr@voltake.com', nama: 'Siti HR', staff_id: 'VE20', department: 'HR', roles: ['technician'] },
  pub: { email: 'public', nama: 'Orang awam', roles: ['public'], ip_hash: 'ip-klien' },
};
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

async function call(gas, user, action, payload) {
  const body = JSON.stringify(await signEnvelope(GWR_SECRET, action, payload, user));
  return JSON.parse(gas.ctx.doPost({ postData: { contents: body } }).getContent());
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
let seq = 0;
const rid = () => 'req-' + Date.now() + '-' + (++seq);

const PROJECT = { tarikh: today(), po_number: 'PO-2026-001', quotation_number: 'QT-9', mos_number: 'MOS-3', client_company: 'TNB Solar', project_title: 'PM inverter LSS4', location: 'LSS4 Bukit Kayu Hitam, Kedah', pic_name: 'En Rahman', pic_phone: '0123456789' };
const FIELD = {
  time_in: today() + 'T08:30', time_out: today() + 'T17:00', ptw: true,
  job_items: [{ desc: 'Tukar fius inverter 3', remark: 'Siap', shutdown: true, voltage: 'LV' }, { desc: 'Cuci panel', remark: '', shutdown: false, voltage: 'MV' }],
  manpower_items: [{ role: 'Technician', count: '2', names: 'Ali, Abu' }], unresolved_issue: 'Kabel MV perlu ganti', sign_client_name: 'En Rahman', sign_client_position: 'Site Manager', sign_client_phone: '0123456789',
};

async function prepared(gas, user = U.mgr) {
  return ok(await call(gas, user, 'saveReport', { client_req_id: rid(), ...PROJECT })).report_id;
}
async function submitted(gas, user = U.tech) {
  const id = await prepared(gas);
  ok(await call(gas, user, 'saveReport', { report_id: id, ...FIELD }));
  ok(await call(gas, user, 'addImages', { report_id: id, batch_id: rid(), images: [{ data: PNG_B64, desc: 'Sebelum' }, { data: PNG_B64, desc: 'Selepas' }] }));
  const r = ok(await call(gas, user, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 }, staff_position: 'Technician' }));
  return { id, token: r.pautan.split('?t=')[1], res: r };
}
const pdfText = (gas, fileId) => Buffer.from(gas.drive.files.get(fileId).blob.bytes.map((b) => (b + 256) % 256)).toString('utf8');

test('setupSystem: tab, folder GWR/OMP & PSS, trigger pautan luput', () => {
  const gas = setupGwrGas();
  assert.deepEqual([...gas.spreadsheet.sheets.keys()].sort(), ['AuditLog', 'Reports', 'Settings', '_Counters']);
  gas.ctx.setupSystem();
  assert.deepEqual(gas.triggers.map((t) => t.handler), ['dailyExpire']);
  const g = gas.ctx.DriveApp.getFolderById('gwr-root').folders.find((f) => f.name === 'GWR');
  assert.deepEqual(g.folders.map((f) => [f.name, f.folders.length]).sort(), [['OMP', 0], ['PSS', 0]], 'folder report dicipta bila perlu');
  const h = gas.spreadsheet.getSheetByName('Reports').header();
  assert.ok(!h.includes('StaffToken') && !h.includes('ApprovalToken') && h.includes('approval_token_hash'));
});

test('Role & department: technician boleh cipta report sendiri; tak boleh ubah projek draf orang lain; staf bukan OMP/PSS ditolak', async () => {
  const gas = setupGwrGas();
  const own = ok(await call(gas, U.tech, 'saveReport', { client_req_id: rid(), ...PROJECT, po_number: 'PO-TECH-1' }));
  assert.match(own.report_id, /^GWR-PSS-\d{4}-00001$/);
  ok(await call(gas, U.tech, 'saveReport', { report_id: own.report_id, client_company: 'Klien Tech' }));
  assert.equal(ok(await call(gas, U.tech, 'getReport', { report_id: own.report_id })).client_company, 'Klien Tech', 'pencipta boleh ubah projek');
  assert.equal((await call(gas, U.tech, 'saveReport', { client_req_id: rid(), client_company: 'X' })).status, 400, 'PO wajib untuk draf baru');
  assert.equal((await call(gas, U.hr, 'listReports', {})).status, 403, 'department HR');
  const id = await prepared(gas);
  assert.match(id, /^GWR-PSS-\d{4}-00002$/);
  const r = ok(await call(gas, U.tech, 'saveReport', { report_id: id, po_number: 'PO-PALSU', client_company: 'Lain', ...FIELD }));
  const d = ok(await call(gas, U.tech, 'getReport', { report_id: id }));
  assert.deepEqual([d.po_number, d.client_company], ['PO-2026-001', 'TNB Solar'], 'medan projek technician diabaikan');
  assert.equal(d.boleh_ubah_projek, false);
  assert.equal(r.report.job_shutdown, 'YES - LV', 'job shutdown dikira server');
  assert.equal(d.ptw, 'YES');
  assert.equal((await call(gas, U.omp, 'getReport', { report_id: id })).status, 404, 'OMP tak nampak PSS');
  assert.equal((await call(gas, U.both, 'saveReport', { client_req_id: rid(), dept: 'OMP', ...PROJECT })).ok, true, 'skop dept=OMP,PSS');
  assert.equal((await call(gas, U.mgr, 'saveReport', { client_req_id: rid(), dept: 'OMP', ...PROJECT })).status, 403, 'dept di luar skop');
});

test('Offline: client_req_id sama = report sama (tiada pendua); batch gambar diulang tak digandakan', async () => {
  const gas = setupGwrGas();
  const req = rid();
  const a = ok(await call(gas, U.eng, 'saveReport', { client_req_id: req, ...PROJECT }));
  const b = ok(await call(gas, U.eng, 'saveReport', { client_req_id: req, ...PROJECT }));
  assert.equal(a.report_id, b.report_id);
  assert.equal(b.duplicate, true);
  assert.equal(gas.spreadsheet.getSheetByName('Reports').rows().length, 1);
  const batch = rid();
  const imgs = { report_id: a.report_id, batch_id: batch, images: [{ data: PNG_B64, desc: 'A' }, { data: PNG_B64, desc: 'B' }, { data: PNG_B64, desc: 'C' }] };
  assert.equal(ok(await call(gas, U.eng, 'addImages', imgs)).bil_gambar, 3);
  const again = ok(await call(gas, U.eng, 'addImages', imgs));
  assert.equal(again.bil_gambar, 3);
  assert.equal(again.duplicate, true);
  assert.equal((await call(gas, U.eng, 'addImages', { ...imgs, batch_id: rid(), images: [...imgs.images, imgs.images[0]] })).status, 400, 'maksimum 3 sekali');
  assert.equal((await call(gas, U.eng, 'addImages', { ...imgs, batch_id: rid(), images: [{ data: Buffer.from('%PDF-1.4 bukan gambar').toString('base64') }] })).status, 400);
  // susun semula & buang
  const files = JSON.parse(gas.spreadsheet.getSheetByName('Reports').rows()[0].image_ids_json).map((x) => x.id);
  ok(await call(gas, U.eng, 'saveReport', { report_id: a.report_id, gambar_susunan: [{ index: 2, desc: 'C baharu' }, { index: 0, desc: 'A' }] }));
  const d = ok(await call(gas, U.eng, 'getReport', { report_id: a.report_id }));
  assert.deepEqual(d.gambar.map((g) => g.desc), ['C baharu', 'A']);
  assert.equal(gas.drive.files.get(files[1]).trashed, true, 'gambar yang dibuang ke tong sampah');
});

test('Hantar (F-30): wajib lengkap; staf dari sesi; PDF draf dijana server; token 32 bait, hanya hash disimpan, luput 7 hari', async () => {
  const gas = setupGwrGas();
  const id = await prepared(gas);
  const bad = await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 } });
  assert.equal(bad.status, 400);
  assert.match(bad.error, /Time in.*Job description.*Manpower.*Gambar \(minimum 1\)/);
  ok(await call(gas, U.tech, 'saveReport', { report_id: id, ...FIELD }));
  assert.match((await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 } })).error, /^Lengkapkan dahulu: Gambar \(minimum 1\)$/, 'gambar wajib');
  ok(await call(gas, U.tech, 'addImages', { report_id: id, batch_id: rid(), images: [{ data: PNG_B64, desc: 'Site' }] }));
  assert.equal((await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid() })).status, 400, 'tandatangan wajib');
  assert.equal((await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 }, staff_email: 'bukan-emel' })).status, 400, 'emel staf tak sah');
  const r = ok(await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 } }));
  assert.match(r.pautan, /^https:\/\/cc\.example\.test\/public\/gwr-sign\/\?t=[a-f0-9]{64}$/);
  const token = r.pautan.split('?t=')[1];
  const row = gas.spreadsheet.getSheetByName('Reports').rows()[0];
  assert.equal(row.status, 'Menunggu klien');
  assert.deepEqual([row.staff_email, row.staff_name, row.submitted_by], ['ali@gmail.com', 'Ali Technician', 'ali@gmail.com']);
  assert.equal(row.approval_nonce.length, 40);
  assert.ok(!JSON.stringify(row).includes(token), 'token mentah tidak disimpan');
  assert.equal(row.approval_token_hash.length, 64);
  const days = (Date.parse(row.approval_token_expires) - Date.now()) / 864e5;
  assert.ok(days > 6.9 && days <= 7.01, String(days));
  const html = pdfText(gas, row.draft_pdf_file_id);
  assert.ok(html.startsWith('%PDF'));
  // Susun atur sistem lama (#export-container): kepala logo + syarikat (DEPT), grid Project Information, jadual kerja, manpower
  for (const s of ['GROUND WORK REPORT FORM', 'VOLTAKE ENERGY (PSS)', 'PROJECT INFORMATION', 'PO-2026-001', 'TNB Solar', 'SHUTDOWN LV</span>', 'Tukar fius inverter 3',
    'UNRESOLVED ISSUE &amp; ACTION TO BE TAKEN', 'Kabel MV perlu ganti', 'MANPOWER / PAX', '<td class="mr">Technician</td><td class="mx">2</td><td>Ali, Abu</td>', 'Total: 2 pax',
    'Menunggu Tandatangan Klien', 'Ali Technician', 'VERIFICATIONS / PENGESAHAN', 'SITE PHOTOS / LAMPIRAN GAMBAR', 'Page 1 of 3', 'Page 3 of 3', 'All Right Reserved by',
    ' ; 08:30 AM', 'data:image/png;base64,']) assert.ok(html.includes(s), s);
  assert.ok(html.includes('Page 1 of 3'));
  const base = `LSS4_Bukit_Kayu_Hitam_TNB_Solar_${today().slice(8, 10)}${today().slice(5, 7)}${today().slice(0, 4)}`;
  assert.equal(gas.drive.files.get(row.draft_pdf_file_id).getName(), base + '_Draft.pdf', 'nama fail ikut sistem lama');
  // Struktur Drive: VP-Files/GWR/PSS/<YYYY-MM>/<Lokasi>_<Klien>_<DDMMYYYY>/ (satu folder setiap report)
  const rf = gas.ctx.DriveApp.getFolderById('gwr-root').folders.find((f) => f.name === 'GWR').folders.find((f) => f.name === 'PSS').folders.find((f) => f.name === today().slice(0, 7)).folders.find((f) => f.name === base);
  const names = rf.files.map((f) => f.getName());
  assert.ok(names.includes(base + '_Draft.pdf') && names.includes(base + '_StaffSign.png'), names.join());
  assert.ok(names.some((n) => new RegExp('^' + base + '_Image_\\d+_1\\.png$').test(n)), names.join());
  assert.equal(ok(await call(gas, U.mgr, 'listReports', {})).laporan[0].status, 'Menunggu klien');
});

test('Tandatangan klien (F-32): medan terhad, sekali guna, luput = 410, PDF final dijana server & dihantar sebagai lampiran (F-34)', async () => {
  const gas = setupGwrGas();
  const { id, token } = await submitted(gas);
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: 'x'.repeat(64) })).status, 404);
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')) })).status, 404);
  const req = ok(await call(gas, U.pub, 'getSignRequest', { token }));
  assert.equal(req.report_id, id);
  assert.equal(req.bil_gambar, 2);
  assert.ok(!JSON.stringify(req).includes('ali@gmail.com'), 'tiada emel staf');
  assert.ok(!JSON.stringify(req).includes('file-'), 'tiada ID fail');
  assert.equal(ok(await call(gas, U.pub, 'getSignPdf', { token })).mime, 'application/pdf');
  const A = { token, nama: 'En Rahman', jawatan: 'Site Manager', telefon: '0123456789', emel: 'rahman@tnb.example', tandatangan: { data: PNG_B64 }, setuju: true };
  assert.equal((await call(gas, U.pub, 'clientApprove', { ...A, setuju: false })).status, 400);
  assert.equal((await call(gas, U.pub, 'clientApprove', { ...A, emel: 'x' })).status, 400);
  gas.mails.length = 0;
  const done = ok(await call(gas, U.pub, 'clientApprove', A));
  assert.equal(done.emel_klien, true);
  const row = gas.spreadsheet.getSheetByName('Reports').rows()[0];
  assert.deepEqual([row.status, row.approval_token_hash, row.client_sign_name, row.client_ip_hash], ['Disahkan', '', 'En Rahman', 'ip-klien']);
  const fin = pdfText(gas, row.final_pdf_file_id);
  assert.ok(fin.includes('En Rahman') && fin.includes('Site Manager') && !fin.includes('Menunggu Tandatangan Klien'), 'final: tandatangan & butiran klien');
  assert.deepEqual(gas.mails.map((m) => m.to).sort(), ['ali@gmail.com', 'pss-mgr@example.test', 'rahman@tnb.example']);
  assert.ok(gas.mails.every((m) => m.attachments && m.attachments.length === 1 && /_Final\.pdf$/.test(m.attachments[0].getName())), 'PDF final dilampirkan');
  assert.ok(!gas.mails.some((m) => /drive\.google\.com/.test(m.body)), 'tiada pautan Drive');
  assert.equal(row.emel_dihantar, 'klien,staf,cc');
  assert.equal((await call(gas, U.pub, 'clientApprove', A)).status, 404, 'sekali guna');
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token })).status, 404);
  assert.equal((await call(gas, U.tech, 'saveReport', { report_id: id, unresolved_issue: 'ubah' })).status, 409, 'Disahkan dikunci');
  // luput
  const s2 = await submitted(gas);
  const sh = gas.spreadsheet.getSheetByName('Reports');
  const h = sh.header();
  sh.data.find((x) => x[h.indexOf('report_id')] === s2.id)[h.indexOf('approval_token_expires')] = new Date(Date.now() - 1000).toISOString();
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: s2.token })).status, 410);
  assert.equal(gas.ctx.dailyExpire(), 1);
  assert.equal(sh.rows().find((x) => x.report_id === s2.id).status, 'Luput');
  // jana pautan baharu
  assert.equal((await call(gas, U.tech2, 'regenerateLink', { report_id: s2.id })).status, 403, 'technician lain');
  const nr = ok(await call(gas, U.tech, 'regenerateLink', { report_id: s2.id }));
  const t2 = nr.pautan.split('?t=')[1];
  assert.notEqual(t2, s2.token);
  assert.equal(ok(await call(gas, U.pub, 'getSignRequest', { token: t2 })).report_id, s2.id);
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: s2.token })).status, 404, 'pautan lama mati');
});

test('Hantar semula submit_id sama (jawapan hilang): report sama, pautan baharu, token lama mati', async () => {
  const gas = setupGwrGas();
  const id = await prepared(gas);
  ok(await call(gas, U.tech, 'saveReport', { report_id: id, ...FIELD }));
  ok(await call(gas, U.tech, 'addImages', { report_id: id, batch_id: rid(), images: [{ data: PNG_B64, desc: 'Site' }] }));
  const sid = rid();
  const a = ok(await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: sid, tandatangan: { data: PNG_B64 } }));
  const b = ok(await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: sid, tandatangan: { data: PNG_B64 } }));
  assert.equal(a.report_id, b.report_id);
  assert.notEqual(a.pautan, b.pautan);
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: a.pautan.split('?t=')[1] })).status, 404);
  assert.equal(gas.spreadsheet.getSheetByName('Reports').rows().length, 1);
  // ubah selepas hantar -> kembali Draf, pautan mati
  ok(await call(gas, U.tech, 'saveReport', { report_id: id, unresolved_issue: 'Tambah nota' }));
  assert.equal(gas.spreadsheet.getSheetByName('Reports').rows()[0].status, 'Draf');
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: b.pautan.split('?t=')[1] })).status, 404);
});

test('Dashboard (F-33): manager penuh; yang lain report sendiri; cari draf & pending department; batal = manager', async () => {
  const gas = setupGwrGas();
  const mine = await submitted(gas, U.tech);
  const other = await submitted(gas, U.tech2);
  const tok = other.token;
  ok(await call(gas, U.pub, 'clientApprove', { token: tok, nama: 'Klien', jawatan: 'PM', telefon: '0123456789', emel: 'k@x.example', tandatangan: { data: PNG_B64 }, setuju: true }));
  const draft = await prepared(gas);
  const asTech = ok(await call(gas, U.tech, 'listReports', {}));
  assert.deepEqual(asTech.laporan.map((r) => r.report_id), [mine.id], 'technician: report sendiri sahaja');
  assert.equal(asTech.penuh, false);
  assert.deepEqual(ok(await call(gas, U.eng, 'listReports', {})).laporan.map((r) => r.report_id), [], 'engineer: report sendiri sahaja');
  const asMgr = ok(await call(gas, U.mgr, 'listReports', {}));
  assert.equal(asMgr.laporan.length, 3);
  assert.equal(asMgr.penuh, true);
  assert.equal(ok(await call(gas, U.omp, 'listReports', {})).laporan.length, 0);
  // Cari Maklumat Draf & Pending: semua report terbuka department (bukan Disahkan)
  const found = ok(await call(gas, U.tech2, 'searchDrafts', {})).hasil.map((r) => r.report_id).sort();
  assert.deepEqual(found, [mine.id, draft].sort());
  assert.deepEqual(ok(await call(gas, U.tech2, 'searchDrafts', { po: 'tiada-po' })).hasil, []);
  assert.equal(ok(await call(gas, U.tech2, 'searchDrafts', { po: 'po-2026' })).hasil.length, 2);
  assert.equal(ok(await call(gas, U.tech2, 'getReport', { report_id: draft })).status, 'Draf', 'boleh buka draf untuk sambung');
  assert.equal((await call(gas, U.tech, 'getReport', { report_id: other.id })).status, 404, 'Disahkan orang lain tak boleh dibuka');
  assert.equal(ok(await call(gas, U.tech, 'getFile', { report_id: mine.id, jenis: 'draf' })).mime, 'application/pdf');
  assert.equal(ok(await call(gas, U.tech, 'getFile', { report_id: mine.id, jenis: 'gambar', index: 1 })).mime, 'image/png');
  assert.equal((await call(gas, U.eng, 'cancelReport', { report_id: draft, sebab: 'salah PO' })).status, 403);
  assert.equal((await call(gas, U.mgr, 'cancelReport', { report_id: draft })).status, 400, 'sebab wajib');
  ok(await call(gas, U.mgr, 'cancelReport', { report_id: draft, sebab: 'PO salah, buat semula' }));
  assert.equal((await call(gas, U.mgr, 'cancelReport', { report_id: other.id, sebab: 'cuba' })).status, 409, 'Disahkan tak boleh dibatal');
  const st = ok(await call(gas, U.mgr, 'listReports', {})).laporan.find((r) => r.report_id === draft).status;
  assert.equal(st, 'Dibatalkan');
});

test('Salin Link (getLink): token HMAC dibina semula tanpa matikan pautan; mati bila report diubah / pautan baharu', async () => {
  const gas = setupGwrGas();
  const { id, token } = await submitted(gas);
  const a = ok(await call(gas, U.tech2, 'getLink', { report_id: id }));
  assert.equal(a.pautan.split('?t=')[1], token, 'pautan sama');
  assert.equal(a.telefon, '0123456789');
  assert.equal(ok(await call(gas, U.pub, 'getSignRequest', { token })).report_id, id, 'masih hidup');
  assert.equal(ok(await call(gas, U.mgr, 'searchDrafts', {})).hasil[0].ada_pautan, true);
  const n = ok(await call(gas, U.tech, 'regenerateLink', { report_id: id }));
  assert.notEqual(n.pautan, a.pautan);
  assert.equal(ok(await call(gas, U.tech, 'getLink', { report_id: id })).pautan, n.pautan);
  // pautan lama (tanpa nonce, sistem sebelum ini)
  const sh = gas.spreadsheet.getSheetByName('Reports');
  const h = sh.header();
  sh.data.find((x) => x[h.indexOf('report_id')] === id)[h.indexOf('approval_nonce')] = '';
  assert.equal((await call(gas, U.tech, 'getLink', { report_id: id })).status, 409);
  ok(await call(gas, U.tech, 'saveReport', { report_id: id, unresolved_issue: 'ubah' }));
  assert.equal((await call(gas, U.tech, 'getLink', { report_id: id })).status, 409, 'Draf: tiada pautan');
});

test('Padam (soft delete): pemilik draf sendiri; manager apa-apa status dengan sebab; rekod & fail disimpan', async () => {
  const gas = setupGwrGas();
  const techDraft = ok(await call(gas, U.tech, 'saveReport', { client_req_id: rid(), ...PROJECT, po_number: 'PO-SILAP' })).report_id;
  const mgrDraft = await prepared(gas);
  const sent = await submitted(gas, U.tech);
  assert.equal((await call(gas, U.tech2, 'deleteReport', { report_id: techDraft })).status, 403, 'bukan pemilik');
  assert.equal((await call(gas, U.tech, 'deleteReport', { report_id: mgrDraft })).status, 403, 'draf orang lain');
  const no = await call(gas, U.tech, 'deleteReport', { report_id: sent.id });
  assert.equal(no.status, 403, 'pending sendiri: minta manager');
  assert.match(no.error, /manager \/ superadmin/);
  ok(await call(gas, U.tech, 'deleteReport', { report_id: techDraft }));
  assert.equal((await call(gas, U.mgr, 'deleteReport', { report_id: sent.id })).status, 400, 'sebab wajib bila sudah dihantar');
  ok(await call(gas, U.mgr, 'deleteReport', { report_id: sent.id, sebab: 'PO salah, buat semula' }));
  assert.equal((await call(gas, U.pub, 'getSignRequest', { token: sent.token })).status, 404, 'pautan mati');
  const rows = gas.spreadsheet.getSheetByName('Reports').rows();
  assert.equal(rows.length, 3, 'rekod disimpan');
  assert.deepEqual(rows.filter((r) => r.deleted === 'TRUE').map((r) => r.report_id).sort(), [techDraft, sent.id].sort());
  assert.match(rows.find((r) => r.report_id === sent.id).deleted_reason, /PO salah.*Menunggu klien/);
  assert.deepEqual(ok(await call(gas, U.mgr, 'listReports', {})).laporan.map((r) => r.report_id), [mgrDraft]);
  assert.equal((await call(gas, U.mgr, 'getReport', { report_id: sent.id })).status, 404);
});

test('PIC staf dari borang: PDF final ke emel staf yang diisi; hantar semula emel (resendEmail)', async () => {
  const gas = setupGwrGas();
  const id = ok(await call(gas, U.tech, 'saveReport', { client_req_id: rid(), ...PROJECT, ...FIELD, staff_name: 'Ali bin Abu', staff_position: 'Senior Technician', staff_email: 'Ali.Peribadi@Gmail.com' })).report_id;
  ok(await call(gas, U.tech, 'addImages', { report_id: id, batch_id: rid(), images: [{ data: PNG_B64, desc: 'Site' }] }));
  const s = ok(await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 }, staff_name: 'Ali bin Abu', staff_position: 'Senior Technician', staff_email: 'ali.peribadi@gmail.com' }));
  const row = gas.spreadsheet.getSheetByName('Reports').rows()[0];
  assert.deepEqual([row.staff_name, row.staff_position, row.staff_email, row.submitted_by], ['Ali bin Abu', 'Senior Technician', 'ali.peribadi@gmail.com', 'ali@gmail.com']);
  assert.ok(pdfText(gas, row.draft_pdf_file_id).includes('Ali bin Abu'));
  assert.equal((await call(gas, U.tech, 'resendEmail', { report_id: id })).status, 409, 'belum Disahkan');
  gas.mails.length = 0;
  ok(await call(gas, U.pub, 'clientApprove', { token: s.pautan.split('?t=')[1], nama: 'Klien', jawatan: 'PM', telefon: '0123456789', emel: 'k@x.example', tandatangan: { data: PNG_B64 }, setuju: true }));
  assert.ok(gas.mails.some((m) => m.to === 'ali.peribadi@gmail.com' && m.attachments.length === 1), 'staf terima PDF final');
  assert.equal(ok(await call(gas, U.tech, 'listReports', {})).laporan.length, 1, 'penghantar masih nampak report');
  gas.mails.length = 0;
  assert.equal(ok(await call(gas, U.tech, 'resendEmail', { report_id: id, emel: 'boss@voltake.com' })).dihantar, 'boss@voltake.com');
  assert.deepEqual(gas.mails.map((m) => m.to), ['boss@voltake.com']);
  assert.equal((await call(gas, U.tech2, 'resendEmail', { report_id: id })).status, 404, 'orang lain tak nampak');
  assert.equal(ok(await call(gas, U.mgr, 'resendEmail', { report_id: id })).dihantar, 'klien,staf,cc');
});

test('Nombor sebagai teks: sel telefon & PO diformat Plain text sebelum ditulis; setupSystem baiki sel lama (nombor / teks tanpa 0 / ada \')', async () => {
  const gas = setupGwrGas();
  const id = ok(await call(gas, U.eng, 'saveReport', { client_req_id: rid(), ...PROJECT, po_number: '4500012345', pic_phone: '0134874206', sign_client_phone: '0174046483' })).report_id;
  const sh = gas.spreadsheet.getSheetByName('Reports');
  const h = sh.header();
  const ri = sh.data.findIndex((x) => x[h.indexOf('report_id')] === id);
  const line = sh.data[ri];
  assert.deepEqual([line[h.indexOf('pic_phone')], line[h.indexOf('sign_client_phone')], line[h.indexOf('po_number')]], ['0134874206', '0174046483', '4500012345'], 'teks biasa, tiada \'');
  const fmt = (k) => sh.formats.some((f) => f.f === '@' && f.row === ri + 1 && f.col === h.indexOf(k) + 1);
  assert.ok(['pic_phone', 'sign_client_phone', 'po_number', 'client_sign_phone'].every(fmt), 'sel baris baharu diformat @ sebelum ditulis');
  const d = ok(await call(gas, U.eng, 'getReport', { report_id: id }));
  assert.deepEqual([d.pic_phone, d.sign_client_phone, d.po_number, d.telefon_klien], ['0134874206', '0174046483', '4500012345', '0174046483']);
  // data lama yang Sheets sudah rosakkan
  line[h.indexOf('pic_phone')] = 134874206;            // nombor
  line[h.indexOf('sign_client_phone')] = '174046483';  // teks tanpa 0 (sel @ selepas rosak)
  line[h.indexOf('client_sign_phone')] = "'0123456789"; // ' tertinggal
  line[h.indexOf('mos_number')] = 77;
  line[h.indexOf('quotation_number')] = 'QT-9';
  assert.equal(ok(await call(gas, U.eng, 'getReport', { report_id: id })).pic_phone, '0134874206', 'paparan pulihkan 0');
  const rep = gas.ctx.setupSystem();
  assert.ok(rep.includes('Nombor dibaiki sebagai teks: 4'), rep.join(' | '));
  assert.deepEqual(['pic_phone', 'sign_client_phone', 'client_sign_phone', 'mos_number', 'quotation_number', 'po_number'].map((k) => line[h.indexOf(k)]),
    ['0134874206', '0174046483', '0123456789', '77', 'QT-9', '4500012345']);
  ok(await call(gas, U.eng, 'saveReport', { report_id: id, pic_phone: '60123456789' }));
  assert.equal(ok(await call(gas, U.eng, 'getReport', { report_id: id })).pic_phone, '60123456789', '60... tidak ditambah 0');
});

test('Peringatan klien (remindClient): emel / WhatsApp, pautan sama tidak dimatikan, dikira & dilog; hanya pautan aktif', async () => {
  const gas = setupGwrGas();
  const id = await prepared(gas);
  assert.equal((await call(gas, U.tech, 'saveReport', { report_id: id, sign_client_email: 'bukan' })).status, 400, 'emel PIC tak sah');
  assert.equal((await call(gas, U.tech, 'remindClient', { report_id: id, cara: 'emel' })).status, 409, 'Draf: tiada pautan');
  ok(await call(gas, U.tech, 'saveReport', { report_id: id, ...FIELD, sign_client_email: 'Rahman@TNB.example' }));
  ok(await call(gas, U.tech, 'addImages', { report_id: id, batch_id: rid(), images: [{ data: PNG_B64, desc: 'Site' }] }));
  const sub = ok(await call(gas, U.tech, 'submitReport', { report_id: id, submit_id: rid(), tandatangan: { data: PNG_B64 } }));
  const token = sub.pautan.split('?t=')[1];
  assert.equal(ok(await call(gas, U.pub, 'getSignRequest', { token })).cadangan.emel, 'rahman@tnb.example', 'emel dicadang di halaman klien');
  assert.equal((await call(gas, U.tech, 'remindClient', { report_id: id, cara: 'sms' })).status, 400);
  gas.mails.length = 0;
  const e1 = ok(await call(gas, U.tech, 'remindClient', { report_id: id, cara: 'emel' }));
  assert.deepEqual([e1.emel, e1.bil, e1.hari, e1.pautan], ['rahman@tnb.example', 1, 1, sub.pautan]);
  assert.equal(gas.mails.length, 1);
  assert.equal(gas.mails[0].to, 'rahman@tnb.example');
  assert.match(gas.mails[0].subject, /^Peringatan: Pengesahan Laporan Kerja PO-2026-001/);
  assert.ok(gas.mails[0].body.includes(sub.pautan) && gas.mails[0].body.includes('Pautan sah sehingga'), gas.mails[0].body);
  const w = ok(await call(gas, U.mgr, 'remindClient', { report_id: id, cara: 'whatsapp' }));
  assert.deepEqual([w.bil, w.telefon, w.pautan], [2, '0123456789', sub.pautan]);
  const e3 = ok(await call(gas, U.tech, 'remindClient', { report_id: id, cara: 'emel', emel: 'pm@tnb.example' }));
  assert.equal(e3.emel, 'pm@tnb.example');
  assert.equal(gas.mails.at(-1).to, 'pm@tnb.example');
  const sum = ok(await call(gas, U.tech, 'listReports', {})).laporan[0];
  assert.deepEqual([sum.bil_peringatan, sum.emel_pic_klien, typeof sum.peringatan_at], [3, 'pm@tnb.example', 'string']);
  assert.equal(ok(await call(gas, U.pub, 'getSignRequest', { token })).report_id, id, 'pautan masih hidup');
  assert.equal((await call(gas, U.omp, 'remindClient', { report_id: id, cara: 'emel' })).status, 404, 'department lain');
  gas.mails.length = 0;
  assert.equal(ok(await call(gas, U.tech2, 'remindClient', { report_id: id, cara: 'emel' })).bil, 4, 'rakan department boleh ingatkan report terbuka');
  assert.equal(gas.spreadsheet.getSheetByName('AuditLog').rows().filter((a) => a.tindakan === 'REMIND_CLIENT').length, 4);
  // pautan baharu -> kiraan bermula semula
  const nr = ok(await call(gas, U.tech, 'regenerateLink', { report_id: id }));
  assert.equal(ok(await call(gas, U.tech, 'getReport', { report_id: id })).bil_peringatan, 0);
  const sh = gas.spreadsheet.getSheetByName('Reports');
  const h = sh.header();
  sh.data.find((x) => x[h.indexOf('report_id')] === id)[h.indexOf('approval_token_expires')] = new Date(Date.now() - 1000).toISOString();
  assert.equal((await call(gas, U.tech, 'remindClient', { report_id: id, cara: 'whatsapp' })).status, 409, 'luput');
  assert.ok(nr.pautan);
});

test('Import sistem lama: Draft -> Draf, Pending -> Luput (token lama terdedah), Approved dilangkau; ulang = dilangkau', () => {
  const gas = setupGwrGas();
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  const H = ['ReportID', 'Timestamp', 'Date', 'PONumber', 'QuotationNumber', 'MOSNumber', 'ClientCompany', 'ProjectTitle', 'Location', 'TimeIn', 'TimeOut', 'PICName', 'PICPhone', 'JobDesc', 'UnresolvedIssue', 'Manpower', 'StaffName', 'StaffPosition', 'StaffSignatureId', 'DraftPdfId', 'StaffToken', 'ApprovalToken', 'Status', 'ClientSignName', 'ClientSignPosition', 'ClientSignPhone', 'ClientSignatureId', 'FinalPdfId', 'ClientEmail', 'ClientPhone', 'DraftImageData', 'ClientReqId', 'StaffEmail', 'JobShutdown', 'PTW'];
  const row = (rep, st) => H.map((h) => ({ ReportID: rep, Date: '2026-11-15', PONumber: 'PO-L-' + rep, ClientCompany: 'Klien Lama', Status: st, JobDesc: '[SHUTDOWN MV] Kerja lama', Manpower: 'Technician | 2 | Ali, Abu', DraftPdfId: id, DraftImageData: JSON.stringify([{ id, desc: 'g1' }]), ApprovalToken: 'token-lama-terdedah', StaffToken: 'st', JobShutdown: 'YES - MV', PTW: 'YES' }[h] ?? ''));
  gas.spreadsheet.insertSheet('IMPORT_PSS').data = [H, row('REP-1', 'Draft'), row('REP-2', 'Pending'), row('REP-3', 'Approved')];
  const r = gas.ctx.importOldData();
  assert.deepEqual([...r.ditambah], ['PSS: 2 (dilangkau Approved: 1)']);
  const rows = gas.spreadsheet.getSheetByName('Reports').rows();
  assert.deepEqual(rows.map((x) => [x.status, x.po_number, x.dept, x.draft_pdf_file_id, x.approval_token_hash]), [['Draf', 'PO-L-REP-1', 'PSS', id, ''], ['Luput', 'PO-L-REP-2', 'PSS', id, '']]);
  assert.ok(!JSON.stringify(rows).includes('token-lama-terdedah'), 'token lama tidak dibawa');
  assert.deepEqual(JSON.parse(rows[0].manpower_json), [{ role: 'Technician', count: '2', names: 'Ali, Abu' }]);
  assert.deepEqual([...gas.ctx.importOldData().ditambah], ['PSS: 0 (dilangkau Approved: 1)']);
});

// ---------------------------------------------------------------- gateway /public/api (gwr)
test('/public/api gwr: getSignRequest tanpa Turnstile; clientApprove wajib Turnstile; action staf disekat', async () => {
  installCaches();
  const gas = setupGwrGas();
  const { token } = await submitted(gas);
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://gas.test/gwr') return new Response(gas.ctx.doPost({ postData: { contents: init.body } }).getContent());
    if (u.startsWith('https://challenges.cloudflare.com/')) return new Response(JSON.stringify({ success: init.body.get('response') === 'TS-OK-xyz' }));
    return orig(url, init);
  };
  const e = env({ GAS_URL_GWR: 'https://gas.test/gwr', MODULE_SECRET_GWR: GWR_SECRET, TURNSTILE_SECRET: 'ts' });
  const req = (p, body) => new Request(`${ORIGIN}/public/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-VP': '1', 'CF-Connecting-IP': '5.5.5.5' }, body: JSON.stringify(body) });
  const run = (p, body) => pub.onRequest(ctx(req(p, body), e, { path: p.split('/') }));
  try {
    let res = await run('gwr/getSignRequest', { token });
    assert.equal(res.status, 200);
    for (const a of ['listReports', 'saveReport', 'submitReport', 'regenerateLink', 'getFile']) assert.equal((await run('gwr/' + a, {})).status, 404, a);
    const A = { token, nama: 'Klien', jawatan: 'PM', telefon: '0123456789', emel: 'k@x.example', tandatangan: { data: PNG_B64 }, setuju: true };
    assert.equal((await run('gwr/clientApprove', A)).status, 400, 'tiada Turnstile');
    res = await run('gwr/clientApprove', { ...A, turnstile: 'TS-OK-xyz' });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(gas.spreadsheet.getSheetByName('Reports').rows()[0].client_ip_hash.length, 32, 'ip_hash dari gateway');
  } finally {
    globalThis.fetch = orig;
  }
});
