// Ujian semakan sistem 11/12/2026 (gateway + client):
// M2/H3  callGas: halaman ralat Google (had serentak) -> 503, tamat masa -> 504 dengan mesej "semak dahulu"
// M2     api.js: action baca dicuba semula bila 502/503/rangkaian; action tulis tidak
// M5     pages.dev production -> domain rasmi (middleware + shared/lib/host.js), preview branch kekal,
//        barisan offline GWR tertunda = jangan alih; login di pages.dev kekal (untuk hantar barisan) dengan
//        had kadar lapisan memori kerana Cache API tiada kesan di pages.dev
// M6     viewer hanya ke modul yang terima viewer (sepadan ACTION_ROLES), kad lain disembunyikan
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { callGas } from '../../functions/_lib/sign.js';
import { rolesForModule, VIEWER_MODULES } from '../../functions/_lib/modules.js';
import { buildMe } from '../../functions/auth/me.js';
import * as mw from '../../functions/_middleware.js';
import * as authGoogle from '../../functions/auth/google.js';
import * as apiFn from '../../functions/api/[module]/[[path]].js';
import { rateLimit, resetMemoryRateLimit } from '../../functions/_lib/cache.js';
import { _resetJwksCache } from '../../functions/_lib/google.js';
import { SESSION_COOKIE } from '../../functions/_lib/session.js';
import { PAGES_DEV_HOST as FN_HOST, DEFAULT_PORTAL_ORIGIN, portalOrigin } from '../../functions/_lib/host.js';
import { PAGES_DEV_HOST, PORTAL_ORIGIN, officialUrl, pendingOutbox, moveToOfficial } from '../../shared/lib/host.js';
import { api, READ_ACTION } from '../../shared/lib/api.js';
import * as H from './helpers.mjs';

const ROOT = H.ROOT;

// ------------------------------------------------------------------ callGas
test('callGas: HTML 5xx / 429 / teks had serentak -> 503; HTML 200 lain kekal 502; tamat masa -> 504', async () => {
  const html = (body, status = 200) => async () => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
  for (const f of [html('<html>Ralat</html>', 500), html('<html>x</html>', 429), html('<html>Too many simultaneous invocations: Spreadsheets</html>'), html('<p>Service invoked too many times in a short time. Try again later.</p>')]) {
    await assert.rejects(callGas('https://x', 's', 'a', {}, {}, { fetchImpl: f }), (e) => e.status === 503 && /sibuk/.test(e.message));
  }
  await assert.rejects(callGas('https://x', 's', 'a', {}, {}, { fetchImpl: html('<html><title>Sign in</title></html>') }), (e) => e.status === 502 && e.message === 'Respons modul tidak sah');
  const hang = (url, opt) => new Promise((_, reject) => opt.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(callGas('https://x', 's', 'a', {}, {}, { fetchImpl: hang, timeoutMs: 20 }), (e) => e.status === 504 && /semak senarai dahulu/.test(e.message));
  // JSON 503 dari Apps Script (kunci tamat masa) dibawa terus
  await assert.rejects(callGas('https://x', 's', 'a', {}, {}, { fetchImpl: async () => new Response(JSON.stringify({ ok: false, status: 503, error: 'Sistem sedang sibuk. Cuba lagi sebentar.' })) }), (e) => e.status === 503);
});

// ------------------------------------------------------------------ api.js retry
function mockFetch(statuses) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    const s = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    if (s === 'net') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(s === 200 ? { data: { ok: 1 } } : { error: 'Sistem sedang sibuk. Cuba lagi sebentar.' }), { status: s });
  };
  return calls;
}

test('api.js: baca dicuba semula (503 -> 502 -> 200), tulis tidak, 504 tidak, had 2 kali', async () => {
  const saved = globalThis.fetch;
  try {
    let calls = mockFetch([503, 502, 200]);
    assert.deepEqual(await api('claimpro', 'listMyClaims', {}, { delays: [1, 1] }), { ok: 1 });
    assert.equal(calls.length, 3);

    calls = mockFetch(['net', 200]);
    assert.deepEqual(await api('ams', 'getAsset', { asset_no: 'A1' }, { delays: [1, 1] }), { ok: 1 });
    assert.equal(calls.length, 2, 'sambungan putus: cuba semula');

    calls = mockFetch([503, 200]);
    await assert.rejects(api('claimpro', 'saveClaim', {}, { delays: [1, 1] }), (e) => e.status === 503 && /sibuk/.test(e.message));
    assert.equal(calls.length, 1, 'tulis: tiada cuba semula (elak simpan dua kali)');

    calls = mockFetch([504, 200]);
    await assert.rejects(api('claimpro', 'claimReport', {}, { delays: [1, 1] }), (e) => e.status === 504);
    assert.equal(calls.length, 1, '504: tiada cuba semula');

    calls = mockFetch([503, 503, 503, 200]);
    await assert.rejects(api('gwr', 'listReports', {}, { delays: [1, 1] }), (e) => e.status === 503);
    assert.equal(calls.length, 3, '1 cubaan + 2 ulangan');

    calls = mockFetch([403, 200]);
    await assert.rejects(api('ams', 'listAssets', {}, { delays: [1, 1] }), (e) => e.status === 403);
    assert.equal(calls.length, 1, '4xx tak dicuba semula');

    calls = mockFetch([503, 200]);
    assert.deepEqual(await api('gwr', 'remindClient', {}, { delays: [1], retry: true }), { ok: 1 }, 'retry boleh dipaksa');
  } finally {
    globalThis.fetch = saved;
  }
});

test('api.js: senarai action baca vs tulis (semua ACTION_ROLES modul)', async () => {
  const mods = [H.setupCostCalcGas, H.setupClaimProGas, H.setupAmsGas, H.setupComplianceGas, H.setupHrGas, H.setupGwrGas, H.setupCrGas, H.setupVtGas];
  const reads = new Set();
  const writes = new Set();
  for (const f of mods) for (const a of Object.keys(f().ctx.ACTION_ROLES)) (READ_ACTION.test(a) ? reads : writes).add(a);
  for (const a of Object.keys(H.setupAccessGas().ctx.ACCESS_ACTION_ROLES)) (READ_ACTION.test(a) ? reads : writes).add(a);
  // Semua yang dikira "baca" mesti memang tiada kesan sampingan (disemak manual 11/12/2026)
  const okReads = ['getRates', 'listEstimates', 'getEstimate', 'listClaimTypes', 'listMyClaims', 'getClaim', 'getFile', 'listPending', 'listToPay',
    'claimReport', 'listMealSessions', 'listAssets', 'getAsset', 'listMovements', 'listExtensions', 'listReservations', 'dashboard', 'getStaff',
    'senaraiData', 'listJobs', 'mySummary', 'listOpenPositions', 'listApplicants', 'getApplicant', 'listPositions', 'listReports', 'getReport',
    'getLink', 'searchDrafts', 'getSignRequest', 'getSignPdf', 'listDOs', 'getDO', 'listParties', 'listProjects', 'getProject',
    'listStaff', 'listAccess', 'listLoginLog', 'listAccessChangeLog', 'listMaintenance'];
  assert.deepEqual([...reads].sort(), okReads.sort());
  for (const w of ['saveClaim', 'decideClaim', 'checkout', 'submitReport', 'clientApprove', 'submitApplication', 'zipPdfs', 'setAccess', 'regenerateLink']) assert.ok(writes.has(w), w);
});

// ------------------------------------------------------------------ pages.dev
const next = () => new Response('NEXT');
const mwCall = (url, method = 'GET', env = {}) => mw.onRequest({ request: new Request(url, { method }), env, next });

test('middleware: pages.dev production -> /public/api 421; login, /api, /auth kekal; preview & domain rasmi tak terjejas', async () => {
  let r = await mwCall('https://VOLTAKE-PORTAL.pages.dev/public/api/hr/submitApplication', 'POST');
  assert.equal(r.status, 421);
  assert.match((await r.json()).error, /portal\.voltake\.com/);
  for (const u of ['https://voltake-portal.pages.dev/auth/google', 'https://voltake-portal.pages.dev/api/gwr/saveReport',
    'https://voltake-portal.pages.dev/auth/me', 'https://staging.voltake-portal.pages.dev/auth/google',
    'https://abc123.voltake-portal.pages.dev/public/api/hr/x', 'https://portal.voltake.com/auth/google',
    'http://127.0.0.1:8788/public/api/config']) {
    assert.equal(await (await mwCall(u, 'POST')).text(), 'NEXT', u);
  }
  r = await mwCall('https://voltake-portal.pages.dev/public/api/config', 'GET', { PORTAL_ORIGIN: 'https://cc.voltake.com/' });
  assert.match((await r.json()).error, /https:\/\/cc\.voltake\.com$/, 'env PORTAL_ORIGIN');
  assert.equal(portalOrigin({ PORTAL_ORIGIN: 'javascript:alert(1)' }), DEFAULT_PORTAL_ORIGIN, 'nilai env pelik diabaikan');
});

// Cache API di *.pages.dev: put tiada kesan, match sentiasa kosong
function installNoopCaches() {
  globalThis.caches = { default: { async match() { return undefined; }, async put() {}, async delete() { return false; } } };
}

test('rateLimit: lapisan memori hanya bila diminta; tetingkap baharu bermula semula', async () => {
  installNoopCaches();
  resetMemoryRateLimit();
  try {
    const t0 = 1_000_000_000_000;
    for (let i = 0; i < 5; i++) assert.equal((await rateLimit('k', 3, 60, t0)).count, 1, 'tanpa memori: cache kosong = sentiasa 1');
    let last;
    for (let i = 0; i < 4; i++) last = await rateLimit('k', 3, 60, t0, { memory: true });
    assert.deepEqual(last, { ok: false, count: 4 });
    assert.equal((await rateLimit('k', 3, 60, t0 + 60_000, { memory: true })).count, 1, 'minit baharu');
    assert.equal((await rateLimit('lain', 3, 60, t0, { memory: true })).count, 1, 'kunci lain berasingan');
  } finally {
    resetMemoryRateLimit();
    H.removeCaches();
  }
});

test('pages.dev: staf dengan barisan GWR tertunda boleh log masuk semula; banjir login & /api disekat lapisan memori', async () => {
  const LEGACY = 'https://voltake-portal.pages.dev';
  _resetJwksCache();
  installNoopCaches();
  resetMemoryRateLimit();
  const gas = H.setupAccessGas();
  const f = H.installFetch(gas, { moduleHandler: async () => new Response(JSON.stringify({ ok: true, data: {} })) });
  const loginReq = (credential, ip) => new Request(LEGACY + '/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: 'g_csrf_token=c1', 'CF-Connecting-IP': ip, Origin: 'https://accounts.google.com' },
    body: new URLSearchParams({ credential, g_csrf_token: 'c1' }),
  });
  try {
    H.addStaff(gas, { staff_id: 'VE0700', email: 'tech.gwr@gmail.com' });
    H.addAccess(gas, 'tech.gwr@gmail.com', 'claimpro', 'staff');
    // 1. Login sah di pages.dev -> sesi pages.dev (barisan IndexedDB ikut alamat boleh dihantar)
    let res = await authGoogle.onRequestPost(H.ctx(loginReq(await H.mintIdToken({ email: 'tech.gwr@gmail.com' }), '5.5.5.5')));
    assert.equal(res.headers.get('Location'), '/');
    const cookie = new RegExp(SESSION_COOKIE + '=([^;]*)').exec(res.headers.get('Set-Cookie') || '')[1];
    assert.ok(cookie, 'cookie sesi diberi di pages.dev');

    // 2. Banjir token palsu dari satu IP: selepas 10, disekat tanpa panggil Apps Script lagi
    const before = f.calls.filter((c) => c.url === H.ACCESS_URL).length;
    for (let i = 0; i < 15; i++) res = await authGoogle.onRequestPost(H.ctx(loginReq('token-rosak', '6.6.6.6')));
    assert.equal(res.headers.get('Location'), '/login/?e=rate');
    const gasCalls = f.calls.filter((c) => c.url === H.ACCESS_URL).length - before;
    assert.ok(gasCalls <= 11, 'panggilan Apps Script terhad (10 log gagal + 1 log rate_limit), dapat ' + gasCalls);

    // 3. /api di pages.dev: had 120 / minit / staf masih berkuat kuasa
    const realNow = Date.now;
    const frozen = realNow();
    Date.now = () => frozen;
    try {
      const call = () => apiFn.onRequest(H.ctx(new Request(LEGACY + '/api/claimpro/senarai', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: LEGACY, 'X-VP': '1', Cookie: `${SESSION_COOKIE}=${cookie}` }, body: '{}',
      }), H.env(), { module: 'claimpro', path: ['senarai'] }));
      for (let i = 0; i < 120; i++) assert.notEqual((await call()).status, 429, 'permintaan ke-' + (i + 1));
      assert.equal((await call()).status, 429, 'permintaan ke-121');
    } finally {
      Date.now = realNow;
    }
  } finally {
    f.restore();
    resetMemoryRateLimit();
    H.removeCaches();
  }
});

test('host.js: pemalar sepadan dengan functions, URL rasmi kekalkan laluan/query/hash', () => {
  assert.equal(PAGES_DEV_HOST, FN_HOST);
  assert.equal(PORTAL_ORIGIN, DEFAULT_PORTAL_ORIGIN);
  const loc = (hostname, pathname = '/', search = '', hash = '') => ({ hostname, pathname, search, hash });
  assert.equal(officialUrl(loc('voltake-portal.pages.dev', '/public/gwr-sign/', '?t=abc', '#x')), 'https://portal.voltake.com/public/gwr-sign/?t=abc#x');
  assert.equal(officialUrl(loc('voltake-portal.pages.dev', '/claimpro/', '', '#/tuntutan/CLM-1')), 'https://portal.voltake.com/claimpro/#/tuntutan/CLM-1');
  for (const h of ['portal.voltake.com', 'staging.voltake-portal.pages.dev', 'localhost', '127.0.0.1']) assert.equal(officialUrl(loc(h)), null, h);
});

/** IndexedDB palsu minimum: databases(), open(), transaction().objectStore().count(). */
function fakeIdb({ exists = true, jobs = 0, hasDatabases = true, fail = false } = {}) {
  const req = (result) => { const r = { result }; setTimeout(() => (fail ? r.onerror && r.onerror() : r.onsuccess && r.onsuccess()), 0); return r; };
  const db = { transaction: () => ({ objectStore: () => ({ count: () => req(jobs) }) }), close() {}, createObjectStore() {} };
  const idb = { open: () => req(db) };
  if (hasDatabases) idb.databases = async () => (exists ? [{ name: 'voltake-gwr', version: 1 }] : [{ name: 'lain' }]);
  return idb;
}

test('host.js: barisan GWR tertunda / offline = jangan alih; kosong = alih ke domain rasmi', async () => {
  assert.equal(await pendingOutbox(fakeIdb({ exists: false })), 0);
  assert.equal(await pendingOutbox(fakeIdb({ jobs: 2 })), 2);
  assert.equal(await pendingOutbox(fakeIdb({ jobs: 0, hasDatabases: false })), 0);
  assert.equal(await pendingOutbox(fakeIdb({ fail: true })), 1, 'ragu-ragu: anggap ada');
  assert.equal(await pendingOutbox(undefined), 0);

  const saved = globalThis.indexedDB;
  try {
    const mk = () => { const l = { hostname: 'voltake-portal.pages.dev', pathname: '/gwr/', search: '', hash: '#/borang', to: null }; l.replace = (u) => { l.to = u; }; return l; };
    globalThis.indexedDB = fakeIdb({ jobs: 1 });
    let l = mk();
    assert.equal(await moveToOfficial(l, { onLine: true }), false);
    assert.equal(l.to, null, 'ada draf tertunda: kekal');
    globalThis.indexedDB = fakeIdb({ jobs: 0 });
    l = mk();
    assert.equal(await moveToOfficial(l, { onLine: false }), false, 'offline: kekal');
    l = mk();
    assert.equal(await moveToOfficial(l, { onLine: true }), true);
    assert.equal(l.to, 'https://portal.voltake.com/gwr/#/borang');
    const off = { hostname: 'portal.voltake.com', replace() { throw new Error('tak sepatutnya'); } };
    assert.equal(await moveToOfficial(off, { onLine: true }), false);
  } finally {
    globalThis.indexedDB = saved;
  }
});

test('host.js diimport PERTAMA oleh setiap halaman, dan dalam cache shell sw.js', () => {
  const entries = ['apps/portal/assets/%s.js'].flatMap((p) => ['dashboard', 'admin', 'login', 'about', 'install', 'no-access', 'privasi'].map((n) => p.replace('%s', n)))
    .concat(['ams', 'claimpro', 'claimreport', 'compliance-track', 'costcalculator', 'draftmohonkerja', 'gwr', 'voltrack'].map((m) => `apps/${m}/web/app.js`))
    .concat(['public-pages/gwr-sign/sign.js', 'public-pages/mohon/mohon.js']);
  for (const f of entries) {
    const first = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').find((l) => l.startsWith('import '));
    assert.match(first, /^import '\/shared\/lib\/host\.js';/, f);
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), /'\/shared\/lib\/host\.js'/);
});

// ------------------------------------------------------------------ viewer
test('viewer: role dibawa ke modul baca sahaja sahaja; VIEWER_MODULES sepadan ACTION_ROLES Apps Script', () => {
  const mods = { costcalc: H.setupCostCalcGas, claimpro: H.setupClaimProGas, ams: H.setupAmsGas, compliance: H.setupComplianceGas, hr: H.setupHrGas, gwr: H.setupGwrGas, claimreport: H.setupCrGas, voltrack: H.setupVtGas };
  const accepts = Object.entries(mods).filter(([, f]) => Object.values(f().ctx.ACTION_ROLES).some((roles) => [...roles].includes('viewer'))).map(([m]) => m);
  assert.deepEqual(accepts.sort(), [...VIEWER_MODULES].sort());
  for (const m of Object.keys(mods)) {
    assert.deepEqual(rolesForModule(m, { '*': ['viewer'] }), VIEWER_MODULES.includes(m) ? ['viewer'] : [], m);
  }
  assert.deepEqual(rolesForModule('claimpro', { '*': ['viewer'], claimpro: ['staff'] }), ['staff'], 'role sendiri kekal');
  assert.deepEqual(rolesForModule('ams', { '*': ['superadmin'] }), ['superadmin']);
});

test('buildMe: viewer nampak 3 kad baca sahaja + modul role sendiri; superadmin semua', () => {
  const modules = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'modules.json'), 'utf8')).modules;
  const ids = (roles) => buildMe({ staff: {}, roles, modules, settings: {} }).modules.map((m) => m.module_id).sort();
  assert.deepEqual(ids({ '*': ['viewer'] }), ['claimreport', 'costcalc', 'voltrack']);
  assert.deepEqual(ids({ '*': ['viewer'], claimpro: ['staff'] }), ['claimpro', 'claimreport', 'costcalc', 'voltrack']);
  assert.equal(ids({ '*': ['superadmin'] }).length, 8);
  assert.deepEqual(ids({ ams: ['staff'] }), ['ams']);
});
