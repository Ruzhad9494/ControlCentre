// Halaman awam Notis Privasi (tanpa login). Diperlukan juga oleh skrin persetujuan Google OAuth.
import { renderPrivacy } from '/shared/lib/privacy.js';

document.getElementById('notis').append(renderPrivacy({ heading: false }));
