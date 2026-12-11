// Pembantu ujian ESM: Google token palsu (kunci RSA sendiri), Cache API mock,
// dan jambatan fetch -> doPost Apps Script (kod .gs sebenar dalam vm).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createGas, loadGas } = require('./gas-mock.js');

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GAS_DIR = path.join(ROOT, 'apps', 'access', 'gas');
export const ACCESS_SECRET = 'a'.repeat(48);
export const SESSION_SECRET = 's'.repeat(48);
export const CLIENT_ID = 'test-client.apps.googleusercontent.com';
export const ACCESS_URL = 'https://gas.test/access';
export const ORIGIN = 'https://cc.voltake.com';
export const SUPER_EMAIL = 'admin.ujian@voltake.com';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

// ---------------------------------------------------------------- Google token palsu
let keyPair, jwk;
export async function googleKeys() {
  if (!keyPair) {
    keyPair = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true, ['sign', 'verify'],
    );
    jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
  }
  return { keyPair, jwk };
}

export async function mintIdToken(claims = {}, { kid = 'kid-1', alg = 'RS256', tamper = false } = {}) {
  const { keyPair: kp } = await googleKeys();
  const now = Math.floor(Date.now() / 1000);
  const body = {
    iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '109876543210987654321',
    email: 'staf@gmail.com', email_verified: true, iat: now, exp: now + 3600, ...claims,
  };
  const h = b64url(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const p = b64url(JSON.stringify(body));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(`${h}.${p}`)));
  if (tamper) sig[10] ^= 0xff;
  return `${h}.${p}.${b64url(sig)}`;
}

// ---------------------------------------------------------------- Cache API mock
export function installCaches() {
  const map = new Map();
  globalThis.caches = {
    default: {
      async match(req) {
        const e = map.get(req.url);
        if (!e || e.exp < Date.now()) return undefined;
        return new Response(e.body, { headers: e.headers });
      },
      async put(req, res) {
        const m = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '');
        map.set(req.url, { body: await res.text(), headers: Object.fromEntries(res.headers), exp: Date.now() + (m ? Number(m[1]) * 1000 : 0) });
      },
      async delete(req) { return map.delete(req.url); },
    },
  };
  return map;
}

export function removeCaches() {
  delete globalThis.caches;
}

// ---------------------------------------------------------------- Apps Script access sebenar
export function setupAccessGas() {
  const gas = loadGas(createGas({
    props: {
      SPREADSHEET_ID: 'stg-sheet', ROOT_FOLDER_ID: 'stg-folder', ENV: 'staging', ACCESS_SECRET,
      SEED_SUPERADMIN_EMAIL: SUPER_EMAIL, SEED_SUPERADMIN_STAFF_ID: 'VE0001', SEED_SUPERADMIN_NAMA: 'Pentadbir Ujian',
    },
  }), GAS_DIR);
  gas.ctx.setupSystem();
  return gas;
}

/** Tambah staf + akses terus ke Sheet mock. */
export function addStaff(gas, { staff_id, email, nama = 'Staf Ujian', department = 'OMP', status = 'aktif', designation = 'Technician', google_sub = '', token_version = 1 }) {
  const sh = gas.spreadsheet.getSheetByName('Staff');
  const h = sh.header();
  const o = { staff_id, email, nama, department, status, designation, google_sub, token_version, jenis_emel: 'gmail', mfa_disahkan: 'FALSE', deleted: 'FALSE' };
  sh.data.push(h.map((k) => (k in o ? o[k] : '')));
}

/**
 * Akses ke UserAccess format matriks (11/12/2026): satu baris satu staf, lajur = modul ('*' -> `portal`).
 * extra.skop 'dept=OMP,PSS' -> sel skop "gwr=OMP,PSS".
 */
export function addAccess(gas, email, module_id, roles, extra = {}) {
  const sh = gas.spreadsheet.getSheetByName('UserAccess');
  const h = sh.header();
  const col = module_id === '*' ? 'portal' : module_id;
  if (!h.includes(col)) throw new Error('Lajur UserAccess tiada: ' + col);
  let line = sh.data.find((r, i) => i > 0 && r[h.indexOf('email')] === email);
  if (!line) { line = h.map((k) => (k === 'email' ? email : k === 'deleted' ? 'FALSE' : '')); sh.data.push(line); }
  const cur = String(line[h.indexOf(col)] || '').split(',').map((x) => x.trim()).filter(Boolean);
  line[h.indexOf(col)] = [...new Set([...cur, ...String(roles).split(',').map((x) => x.trim()).filter(Boolean)])].join(',');
  if (extra.skop) {
    const sk = h.indexOf('skop');
    const add = `${col}=${extra.skop.replace(/^dept=/, '')}`;
    line[sk] = line[sk] ? line[sk] + '; ' + add : add;
  }
}

export function setStaffField(gas, email, field, value) {
  const sh = gas.spreadsheet.getSheetByName('Staff');
  const h = sh.header();
  const row = sh.data.findIndex((r, i) => i > 0 && r[h.indexOf('email')] === email);
  sh.data[row][h.indexOf(field)] = value;
}

/** fetch palsu: JWKS Google + Apps Script (doPost sebenar) + URL modul lain (rekod sahaja). */
export function installFetch(gas, { moduleHandler } = {}) {
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u === 'https://www.googleapis.com/oauth2/v3/certs') {
      const { jwk: k } = await googleKeys();
      return new Response(JSON.stringify({ keys: [k] }), { headers: { 'Cache-Control': 'public, max-age=3600' } });
    }
    if (u === ACCESS_URL) {
      const out = gas.ctx.doPost({ postData: { contents: init.body } });
      return new Response(out.getContent(), { headers: { 'Content-Type': 'application/json' } });
    }
    if (moduleHandler) return moduleHandler(u, init);
    throw new Error('fetch tidak dijangka: ' + u);
  };
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

export function env(extra = {}) {
  return {
    GOOGLE_CLIENT_ID: CLIENT_ID, SESSION_SECRET, ACCESS_SECRET, ACCESS_GAS_URL: ACCESS_URL,
    GAS_URL_CLAIMPRO: 'https://gas.test/claimpro', MODULE_SECRET_CLAIMPRO: 'c'.repeat(48),
    ...extra,
  };
}

export function ctx(request, e = env(), params = {}) {
  return { request, env: e, params, waitUntil: undefined };
}

// ---------------------------------------------------------------- Apps Script costcalc sebenar
export const COSTCALC_DIR = path.join(ROOT, 'apps', 'costcalculator', 'gas');
export const COSTCALC_SECRET = 'c'.repeat(48);

export function setupCostCalcGas() {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'stg-costcalc', ENV: 'staging', MODULE_SECRET: COSTCALC_SECRET },
    spreadsheetName: 'VP-STG-CostCalc',
  }), COSTCALC_DIR);
  gas.ctx.setupSystem();
  return gas;
}

/** Isi kadar terus dalam Sheet mock (nilai ujian, BUKAN kadar sebenar syarikat). */
export function setRates(gas, values) {
  const sh = gas.spreadsheet.getSheetByName('Rates');
  const h = sh.header();
  sh.data.forEach((r, i) => {
    if (i === 0) return;
    const k = r[h.indexOf('rate_key')];
    if (k in values) r[h.indexOf('nilai_rm')] = values[k];
  });
}

// ---------------------------------------------------------------- Apps Script claimpro sebenar
export const CLAIMPRO_DIR = path.join(ROOT, 'apps', 'claimpro', 'gas');
export const CLAIMPRO_SECRET = 'p'.repeat(48);

export function setupClaimProGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'claimpro-sheet', ROOT_FOLDER_ID: 'claimpro-root', ENV: 'prod', MODULE_SECRET: CLAIMPRO_SECRET },
    spreadsheetName: 'VP-ClaimPro',
  }), CLAIMPRO_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', admin_notify_emails: 'hr-claim@example.test', head_report_email: 'head@example.test', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

// ---------------------------------------------------------------- Apps Script ams sebenar
export const AMS_DIR = path.join(ROOT, 'apps', 'ams', 'gas');
export const AMS_SECRET = 'm'.repeat(48);

export function setupAmsGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'ams-sheet', ROOT_FOLDER_ID: 'ams-root', ENV: 'prod', MODULE_SECRET: AMS_SECRET },
    spreadsheetName: 'VP-AMS',
  }), AMS_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', admin_notify_emails: 'aset@example.test', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

// ---------------------------------------------------------------- Apps Script compliance sebenar
export const COMPLIANCE_DIR = path.join(ROOT, 'apps', 'compliance-track', 'gas');
export const COMPLIANCE_SECRET = 'k'.repeat(48);

export function setupComplianceGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'comp-sheet', ROOT_FOLDER_ID: 'comp-root', ENV: 'prod', MODULE_SECRET: COMPLIANCE_SECRET },
    spreadsheetName: 'VP-Compliance',
  }), COMPLIANCE_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', notify_emails: 'hr-pss@example.test', company_address: 'Alamat Ujian', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

// ---------------------------------------------------------------- Apps Script hr (Draft Mohon Kerja) sebenar
export const HR_DIR = path.join(ROOT, 'apps', 'draftmohonkerja', 'gas');
export const HR_SECRET = 'h'.repeat(48);

export function setupHrGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'hr-sheet', ROOT_FOLDER_ID: 'hr-root', ENV: 'prod', MODULE_SECRET: HR_SECRET },
    spreadsheetName: 'VP-HR',
  }), HR_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', hr_notify_emails: 'hr@example.test', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

// ---------------------------------------------------------------- Apps Script gwr sebenar
export const GWR_DIR = path.join(ROOT, 'apps', 'gwr', 'gas');
export const GWR_SECRET = 'g'.repeat(48);

export function setupGwrGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'gwr-sheet', ROOT_FOLDER_ID: 'gwr-root', ENV: 'prod', MODULE_SECRET: GWR_SECRET },
    spreadsheetName: 'VP-GWR',
  }), GWR_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', emel_cc_PSS: 'pss-mgr@example.test', emel_cc_OMP: 'omp-mgr@example.test', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

export const CR_DIR = path.join(ROOT, 'apps', 'claimreport', 'gas');
export const CR_SECRET = 'r'.repeat(48);

/** Tab Template ujian: token di tempat yang sama seperti DO SUNGROW lama (item mulai baris 17). */
export function addCrTemplate(gas) {
  const sh = gas.spreadsheet.insertSheet('Template');
  const put = (r, c, v) => { sh.data[r - 1] = sh.data[r - 1] || []; sh.data[r - 1][c - 1] = v; };
  put(1, 2, 'DELIVERY ORDER');
  put(3, 2, 'DO NO:'); put(3, 3, '{{DO_NO}}'); put(3, 8, 'DATE:'); put(3, 9, '{{DATE}}');
  put(4, 2, 'APAC:'); put(4, 3, '{{APAC_TICKET}}');
  put(6, 2, '{{FROM_NAME}}'); put(7, 2, '{{FROM_ADDRESS}}'); put(8, 2, '{{FROM_ATTN}}'); put(9, 2, '{{FROM_TEL}}');
  put(6, 6, '{{TO_NAME}}'); put(7, 6, '{{TO_ADDRESS}}'); put(8, 6, '{{TO_ATTN}}'); put(9, 6, '{{TO_TEL}}');
  put(16, 2, 'ITEM'); put(16, 3, 'PRODUCT CODE'); put(16, 4, 'DESCRIPTION'); put(16, 8, 'QTY'); put(16, 9, 'UNIT');
  put(17, 1, ''); put(17, 10, '=H17');
  put(19, 2, 'TOTAL:'); put(19, 3, '{{TOTAL_CARTON}}'); put(20, 2, 'TRUCK:'); put(20, 3, '{{TRUCK}}');
  put(21, 2, 'NOTE:'); put(21, 3, '{{NOTE}}'); put(23, 2, '{{SIGNER}}');
  return sh;
}

export function setupCrGas({ template = true } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'cr-sheet', ROOT_FOLDER_ID: 'cr-root', ENV: 'prod', MODULE_SECRET: CR_SECRET },
    spreadsheetName: 'VP-ClaimReport',
  }), CR_DIR);
  gas.ctx.setupSystem();
  if (template) addCrTemplate(gas);
  return gas;
}

export const VT_DIR = path.join(ROOT, 'apps', 'voltrack', 'gas');
export const VT_SECRET = 'v'.repeat(48);

export function setupVtGas({ settings = {} } = {}) {
  const gas = loadGas(createGas({
    props: { SPREADSHEET_ID: 'vt-sheet', ROOT_FOLDER_ID: 'vt-root', ENV: 'prod', MODULE_SECRET: VT_SECRET },
    spreadsheetName: 'VP-Voltrack',
  }), VT_DIR);
  gas.ctx.setupSystem();
  const sh = gas.spreadsheet.getSheetByName('Settings');
  const h = sh.header();
  const want = { portal_url: 'https://cc.example.test', emel_peringatan: 'lod@example.test', ...settings };
  sh.data.forEach((r, i) => { if (i > 0 && r[0] in want) r[h.indexOf('value')] = want[r[0]]; });
  return gas;
}

// PNG 1x1 sah (isi sebenar, supaya semakan magic bytes lulus)
export const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';
export const PDF_B64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString('base64');
