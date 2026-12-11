// Halaman awam Notis Privasi (tanpa login). Diperlukan juga oleh skrin persetujuan Google OAuth.
import '/shared/lib/host.js';   // alamat pages.dev -> portal.voltake.com (mesti pertama)
import { renderPrivacy } from '/shared/lib/privacy.js';

document.getElementById('notis').append(renderPrivacy({ heading: false }));
