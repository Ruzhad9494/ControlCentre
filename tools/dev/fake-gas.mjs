// tools/dev/fake-gas.mjs - pelayan Apps Script palsu untuk dev/ujian tempatan SAHAJA.
// Jalankan kod .gs sebenar (apps/access/gas) atas Sheet dalam memori.
//
//   node tools/dev/fake-gas.mjs [port]
//
// Kemudian dalam .dev.vars (jangan commit): ACCESS_GAS_URL=http://127.0.0.1:<port>/access,
// GAS_URL_COSTCALC=http://127.0.0.1:<port>/costcalc, secret ujian dari tools/test/helpers.mjs
// Seed: superadmin + beberapa staf ujian (lihat bawah). Data hilang bila pelayan berhenti.
import http from 'node:http';
import { setupAccessGas, addStaff, addAccess, ACCESS_SECRET, setupCostCalcGas, setRates, setupClaimProGas, setupAmsGas, setupComplianceGas, setupHrGas, setupGwrGas, setupCrGas, setupVtGas } from '../test/helpers.mjs';

const port = Number(process.argv[2] || 9100);
const gas = setupAccessGas();
addStaff(gas, { staff_id: 'VE0200', email: 'hr.ujian@voltake.com', nama: 'Siti HR', department: 'HR', designation: 'HR Executive' });
addAccess(gas, 'hr.ujian@voltake.com', 'hr', 'hr_admin');
addAccess(gas, 'hr.ujian@voltake.com', 'compliance', 'hr_admin');
addAccess(gas, 'hr.ujian@voltake.com', 'claimpro', 'staff,admin');
// Role Portal `admin` (Pilihan 3, 09/12/2026): urus staf & akses, bukan superadmin
addStaff(gas, { staff_id: 'VE0210', email: 'hradmin.ujian@voltake.com', nama: 'Nora HR Manager', department: 'HR', designation: 'HR Manager' });
addAccess(gas, 'hradmin.ujian@voltake.com', '*', 'admin');
addAccess(gas, 'hradmin.ujian@voltake.com', 'claimpro', 'staff');
addStaff(gas, { staff_id: 'VE0300', email: 'tech.ujian@gmail.com', nama: 'Ali Technician', department: 'OMP', designation: 'Technician' });
addAccess(gas, 'tech.ujian@gmail.com', 'claimpro', 'staff');
addAccess(gas, 'tech.ujian@gmail.com', 'gwr', 'technician', { skop: 'dept=OMP' });
// Cost Calculator (Fasa 2A): Commercial, PSS, OMP -> user; ketua Commercial -> admin
addStaff(gas, { staff_id: 'VE0400', email: 'com.ujian@voltake.com', nama: 'Aina Commercial', department: 'COMMERCIAL', designation: 'Executive' });
addAccess(gas, 'com.ujian@voltake.com', 'costcalc', 'user');
addStaff(gas, { staff_id: 'VE0401', email: 'ketua.com@voltake.com', nama: 'Ketua Commercial', department: 'COMMERCIAL', designation: 'Head of Commercial' });
addAccess(gas, 'ketua.com@voltake.com', 'costcalc', 'admin');
addStaff(gas, { staff_id: 'VE0402', email: 'pss.ujian@gmail.com', nama: 'Chong PSS', department: 'PSS', designation: 'Engineer' });
addAccess(gas, 'pss.ujian@gmail.com', 'costcalc', 'user');
// Modul ClaimPro + Cost Calculator "aktif" supaya kad boleh ditekan dalam ujian
const mods = gas.spreadsheet.getSheetByName('Modules');
const h = mods.header();
mods.data.forEach((r, i) => { if (i > 0 && ['claimpro', 'costcalc', 'ams', 'compliance', 'hr', 'gwr', 'claimreport', 'voltrack'].includes(r[h.indexOf('module_id')])) r[h.indexOf('status')] = 'aktif'; });

// ClaimPro (Fasa 2B, peraturan 20/11/2026): Siti = Admin HR (`admin`), Head HR = `ketua`; Ali/PSS staf biasa
addStaff(gas, { staff_id: 'VE0500', email: 'head.ujian@voltake.com', nama: 'Head HR', department: 'HR', designation: 'Manager HR' });
addAccess(gas, 'head.ujian@voltake.com', 'claimpro', 'staff,ketua');
addAccess(gas, 'ketua.com@voltake.com', 'claimpro', 'staff');
addAccess(gas, 'com.ujian@voltake.com', 'claimpro', 'staff');
addAccess(gas, 'pss.ujian@gmail.com', 'claimpro', 'staff');

// AMS (Fasa 2C): role ikut sistem lama (Admin / Auditor / staf peminjam)
addStaff(gas, { staff_id: 'VE0600', email: 'aset.ujian@voltake.com', nama: 'Admin Aset', department: 'OMP', designation: 'Admin' });
addAccess(gas, 'aset.ujian@voltake.com', 'ams', 'admin');
addAccess(gas, 'pss.ujian@gmail.com', 'ams', 'auditor');
addAccess(gas, 'tech.ujian@gmail.com', 'ams', 'staff');
// AMS kenderaan (21/12/2026): HR urus roadtax sahaja
addAccess(gas, 'hr.ujian@voltake.com', 'ams', 'roadtax');

// Compliance (Fasa 2D): HR = hr_admin (di atas), PSS = pss + staff_self, staf lain = staff_self
addAccess(gas, 'pss.ujian@gmail.com', 'compliance', 'pss,staff_self');
addAccess(gas, 'tech.ujian@gmail.com', 'compliance', 'staff_self');

// Mohon Kerja (Fasa 2E): HR = hr_admin (di atas); PSS = interviewer (skop = department staf PSS)
addAccess(gas, 'pss.ujian@gmail.com', 'hr', 'interviewer');

// GWR (Fasa 2F): Ali = technician OMP (di atas); Chong = engineer PSS; Head HR = manager OMP & PSS
addAccess(gas, 'pss.ujian@gmail.com', 'gwr', 'engineer', { skop: 'dept=PSS' });
addAccess(gas, 'head.ujian@voltake.com', 'gwr', 'manager', { skop: 'dept=OMP,PSS' });

// ClaimReport (Fasa 2G): Strategic Planning = user; Head of Strategic Planner = admin
addStaff(gas, { staff_id: 'VE0700', email: 'sp.ujian@voltake.com', nama: 'Aina Strategic', department: 'STRATEGIC', designation: 'Strategic Planner' });
addAccess(gas, 'sp.ujian@voltake.com', 'claimreport', 'user');
addStaff(gas, { staff_id: 'VE0701', email: 'head.sp@voltake.com', nama: 'Head Strategic', department: 'STRATEGIC', designation: 'Head of Strategic Planner' });
addAccess(gas, 'head.sp@voltake.com', 'claimreport', 'admin');

// Voltrack (Fasa 2H): Commercial = commercial; manager PSS = operation; HR = claim,lod; Head Strategic = admin
addAccess(gas, 'com.ujian@voltake.com', 'voltrack', 'commercial');
addAccess(gas, 'pss.ujian@gmail.com', 'voltrack', 'operation');
addAccess(gas, 'hr.ujian@voltake.com', 'voltrack', 'claim,lod');
addAccess(gas, 'head.sp@voltake.com', 'voltrack', 'admin');

const cc = setupCostCalcGas();
if (!process.argv.includes('--tanpa-kadar')) {
  // Kadar UJIAN rekaan, bukan kadar syarikat
  setRates(cc, { ot_per_hour: 10, transport_per_km: 1, makan_per_day_pax: 20, homestay_per_night: 100, overnight_per_pax: 30 });
}
const cp = setupClaimProGas();
const am = setupAmsGas();
const ct = setupComplianceGas();
const hrg = setupHrGas();
const gw = setupGwrGas();
const cr = setupCrGas();
const vt = setupVtGas();
const projects = { '/access': gas, '/costcalc': cc, '/claimpro': cp, '/ams': am, '/compliance': ct, '/hr': hrg, '/gwr': gw, '/claimreport': cr, '/voltrack': vt };

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    // Ujian e2e sahaja: emel yang "dihantar" oleh GAS GWR (MailApp palsu)
    if (req.method === 'GET' && req.url === '/_mails') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(gw.mails.map((m) => ({ to: m.to, subject: m.subject, body: m.body }))));
      return;
    }
    const target = projects[req.url];
    if (req.method !== 'POST' || !target) { res.writeHead(404).end(); return; }
    const out = target.ctx.doPost({ postData: { contents: body } });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(out.getContent());
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`fake-gas: http://127.0.0.1:${port}/access, /costcalc, /claimpro, /ams, /compliance, /hr, /gwr, /claimreport, /voltrack (secret ujian: ${ACCESS_SECRET.slice(0, 4)}...)`);
});
