// main.js - pintu masuk modul dalam portal sebenar (login Google + /api). Tak digunakan dalam percubaan.
import '/shared/lib/host.js';   // mesti pertama
import { bootModule } from '/shared/lib/page.js';
import { api } from '/shared/lib/api.js';
import { renderHeader, registerSW, toast } from '/shared/ui/components.js';
import { mula } from './app.js';

const CTX = 'vp-checklist-ctx';
const call = (action, payload) => api('checklist', action, payload);
(async () => {
  let c;
  try {
    const b = await bootModule('checklist', 'Checklist Chargeman');
    c = { me: b.me, roles: b.roles, superadmin: b.superadmin };
    try { localStorage.setItem(CTX, JSON.stringify(c)); } catch { /* abaikan */ }
  } catch (e) {
    // Tiada line: guna identiti terakhir supaya borang masih boleh diisi. Server tetap semak semasa menghantar.
    try { c = e.status === 0 ? JSON.parse(localStorage.getItem(CTX)) : null; } catch { c = null; }
    if (!c) { if (e.status !== 401) toast(e.status === 0 ? 'Buka modul ini sekali semasa ada internet.' : e.message, 'danger', 9000); return; }
    renderHeader(c.me, 'Checklist Chargeman');
    registerSW();
  }
  await mula({ ...c, call });
})();
