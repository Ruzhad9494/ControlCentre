// functions/_lib/modules.js - daftar modul gateway (TRD 5.2, 9).
// Mesti sepadan dengan config/modules.json (diuji oleh tools/test).
// Hanya NAMA env variable di sini; nilai dalam Cloudflare env.

export const MODULES = {
  hr:          { url: 'GAS_URL_HR',          secret: 'MODULE_SECRET_HR' },
  costcalc:    { url: 'GAS_URL_COSTCALC',    secret: 'MODULE_SECRET_COSTCALC' },
  gwr:         { url: 'GAS_URL_GWR',         secret: 'MODULE_SECRET_GWR' },
  ams:         { url: 'GAS_URL_AMS',         secret: 'MODULE_SECRET_AMS' },
  claimpro:    { url: 'GAS_URL_CLAIMPRO',    secret: 'MODULE_SECRET_CLAIMPRO' },
  compliance:  { url: 'GAS_URL_COMPLIANCE',  secret: 'MODULE_SECRET_COMPLIANCE' },
  claimreport: { url: 'GAS_URL_CLAIMREPORT', secret: 'MODULE_SECRET_CLAIMREPORT' },
  voltrack:    { url: 'GAS_URL_VOLTRACK',    secret: 'MODULE_SECRET_VOLTRACK' },
  // Portal admin (S-04 hingga S-06): Apps Script `access`
  access:      { url: 'ACCESS_GAS_URL',      secret: 'ACCESS_SECRET' },
};

/**
 * Modul yang menerima role Portal `viewer` (baca sahaja) dalam ACTION_ROLES Apps Script.
 * Modul lain (ClaimPro, AMS, Compliance, HR, GWR) mengandungi data peribadi / ikut pemilik: viewer tiada akses.
 * Semakan 11/12/2026 (M6): dahulu viewer nampak 8 kad tetapi 5 modul pulang 403. Diuji sepadan dengan ACTION_ROLES.
 */
export const VIEWER_MODULES = ['costcalc', 'claimreport', 'voltrack'];

/**
 * Role yang dihantar ke Apps Script untuk modul ni (semakan kasar + halus).
 * '*' superadmin sentiasa dibawa ke modul; '*' viewer ke VIEWER_MODULES sahaja.
 * Modul `access` terima superadmin + admin (Portal) + hr_admin (dari modul hr).
 * Role Portal `admin` (09/12/2026) HANYA untuk modul `access`: tiada kuasa tambahan dalam modul lain.
 */
export function rolesForModule(moduleId, roles) {
  const portal = (roles && roles['*']) || [];
  if (moduleId === 'access') {
    const out = portal.filter((r) => r === 'superadmin' || r === 'admin');
    if (((roles && roles.hr) || []).includes('hr_admin')) out.push('hr_admin');
    return out;
  }
  const own = (roles && roles[moduleId]) || [];
  const carried = portal.filter((r) => r === 'superadmin' || (r === 'viewer' && VIEWER_MODULES.includes(moduleId)));
  return [...new Set([...own, ...carried])];
}

/** Nama env yang kosong / tiada dalam deployment semasa (nama sahaja, bukan nilai). */
export function missingEnv(env, mod) {
  return [mod.url, mod.secret].filter((k) => !env || typeof env[k] !== 'string' || !env[k].trim());
}

export function isSuperadmin(roles) {
  return ((roles && roles['*']) || []).includes('superadmin');
}
