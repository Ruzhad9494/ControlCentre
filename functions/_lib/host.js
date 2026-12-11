// functions/_lib/host.js - alamat rasmi portal (semakan sistem 11/12/2026, M5).
// Di *.pages.dev, Cache API Cloudflare tiada kesan: setiap /api jadi 2 execution Apps Script
// (getAccess tak di-cache), rate limit dan revoke logout tak berfungsi.
// Hanya alamat production pages.dev dialih; URL preview branch (<branch>.voltake-portal.pages.dev) kekal untuk ujian.
// Mesti sepadan dengan shared/lib/host.js (diuji oleh tools/test/functions.test.mjs).

export const PAGES_DEV_HOST = 'voltake-portal.pages.dev';
export const DEFAULT_PORTAL_ORIGIN = 'https://portal.voltake.com';

export function isLegacyHost(url) {
  return new URL(url).hostname.toLowerCase() === PAGES_DEV_HOST;
}

/** Origin rasmi; env PORTAL_ORIGIN (pilihan) boleh ganti, contoh bila domain bertukar. */
export function portalOrigin(env) {
  const v = env && typeof env.PORTAL_ORIGIN === 'string' ? env.PORTAL_ORIGIN.trim().replace(/\/+$/, '') : '';
  return /^https:\/\/[a-z0-9.-]+$/i.test(v) ? v : DEFAULT_PORTAL_ORIGIN;
}
