// functions/_middleware.js - alamat production *.pages.dev (semakan sistem 11/12/2026, M5).
// Berjalan untuk laluan Functions sahaja (_routes.json: /auth, /api, /public/api). Halaman statik dialih
// oleh shared/lib/host.js di browser.
// - /public/api (borang awam, tandatangan klien) -> 421: halaman awam tiada barisan offline, jadi ditutup.
// - /api dan /auth (TERMASUK login /auth/google) KEKAL berfungsi. Barisan offline GWR disimpan dalam IndexedDB
//   ikut alamat, jadi staf yang ada report tertunda di pages.dev mesti boleh log masuk semula di situ (sesi tamat
//   atau dipaksa log keluar) untuk hantar. Halaman login pages.dev hanya kekal bila barisan tertunda; selain itu
//   browser dah dialih. Had kadar /auth/google dan /api di pages.dev guna lapisan memori (_lib/cache.js).

import { isLegacyHost, portalOrigin } from './_lib/host.js';
import { json } from './_lib/util.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (!isLegacyHost(request.url)) return context.next();
  const url = new URL(request.url);
  if (url.pathname.startsWith('/public/api/')) {
    return json({ error: 'Alamat ini tidak lagi digunakan. Sila buka ' + portalOrigin(env) }, 421);
  }
  return context.next();
}
