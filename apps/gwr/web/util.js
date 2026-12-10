// util.js - bantuan dikongsi borang & dashboard GWR.
import { api } from '/shared/lib/api.js';
import { el, clear } from '/shared/lib/escape.js';
import { formatDateTime } from '/shared/lib/format.js';
import { toast, openModal, badge } from '/shared/ui/components.js';

export const MODULE = 'gwr';
export const STATUS_KIND = { Draf: '', 'Menunggu klien': 'warning', Disahkan: 'success', Luput: 'danger', Dibatalkan: '' };
// Label paparan ikut sistem lama (Draft / Pending / Approved) supaya staf kenal
export const STATUS_EN = { Draf: 'Draft', 'Menunggu klien': 'Pending Sign', Disahkan: 'Client Signed', Luput: 'Expired', Dibatalkan: 'Cancelled' };
export const statusBadge = (s) => badge(s, STATUS_KIND[s]);

export const call = (action, payload) => api(MODULE, action, payload || {}, { onSlow: () => toast('Masih memproses...', 'info', 2500) });
export const callQuiet = (action, payload) => api(MODULE, action, payload || {});

export function field(label, input, { hint, required, cls } = {}) {
  const id = 'f' + Math.random().toString(36).slice(2);
  input.id = id;
  return el('div', { class: 'field' + (cls ? ' ' + cls : '') }, el('label', { for: id }, label, required ? el('span', { class: 'req' }, ' *') : null), input, hint ? el('span', { class: 'hint' }, hint) : null);
}
export const inp = (a) => el('input', { class: 'input', autocomplete: 'off', ...a });
export function sel(opts, value = '') { const s = el('select', { class: 'input' }, opts.map(([v, t]) => el('option', { value: v }, t))); if (opts.some(([v]) => v === value)) s.value = value; return s; }
export const errBox = () => el('div', { class: 'alert alert-danger', role: 'alert', hidden: true });
export const showErr = (b, e) => { clear(b).append(e.message || String(e)); b.hidden = false; b.scrollIntoView({ block: 'nearest' }); };
export const hasIssue = (v) => { const x = String(v || '').trim().toLowerCase(); return x !== '' && !['-', 'none', 'n/a', 'nil', 'tiada', 'no', 'tiada isu'].includes(x); };

export async function blobUrl(payload) {
  const f = await callQuiet('getFile', payload);
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  return { url: URL.createObjectURL(new Blob([bytes], { type: f.mime })), mime: f.mime, nama: f.nama };
}

/** Buka PDF (tab baharu bila boleh, jika tidak muat turun). */
export async function openPdf(payload) {
  try {
    const f = await blobUrl(payload);
    const a = el('a', { href: f.url, download: f.nama, target: '_blank', rel: 'noopener' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(f.url), 60000);
  } catch (e) { if (e.status !== 401) toast(e.message, 'danger'); }
}

export async function copyText(text, okMsg = 'Disalin.') {
  try { await navigator.clipboard.writeText(text); toast(okMsg, 'success'); return true; } catch {
    const t = el('textarea', { style: 'position:fixed;opacity:0' }); t.value = text; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    toast(ok ? okMsg : 'Salin manual pautan di bawah.', ok ? 'success' : 'warning');
    return ok;
  }
}

export function waNumber(phone) {
  let wa = String(phone || '').replace(/\D/g, '');
  if (wa.startsWith('0')) wa = '6' + wa;
  return wa;
}
export const linkText = (label, pautan) => `Berikut merupakan Ground Work Report Form | ${label}\nSila tekan link di bawah untuk approve kerja hari ini\n\n${pautan}\n\nVoltake TEAM`;
export function openWhatsApp(phone, text) {
  const wa = waNumber(phone);
  window.open((wa ? `https://wa.me/${wa}?text=` : 'https://api.whatsapp.com/send?text=') + encodeURIComponent(text), '_blank', 'noopener');
}

/** Modal pautan klien (sistem lama showApprovalResult): salin teks / WhatsApp. */
export function linkModal(res, label, phone) {
  const text = linkText(label, res.pautan);
  openModal({
    title: 'Pautan tandatangan klien',
    body: el('div', { class: 'stack' },
      el('p', { style: 'margin:0' }, 'Hantar pautan ini kepada klien. Luput ', el('strong', null, formatDateTime(res.luput)), '.'),
      el('div', { class: 'gw-link' }, res.pautan),
      el('p', { class: 'caption', style: 'margin:0' }, 'Pautan boleh disalin semula dari "Cari Maklumat Draf & Pending" atau tab Document selagi report belum diubah.')),
    actions: [
      { label: 'Salin link', class: 'btn-secondary', onClick: () => { copyText(res.pautan, 'Link kelulusan disalin.'); return false; } },
      { label: 'Salin teks penuh', class: 'btn-secondary', onClick: () => { copyText(text, 'Teks disalin.'); return false; } },
      { label: 'WhatsApp', onClick: () => { openWhatsApp(phone || res.telefon, text); return false; } },
      { label: 'Tutup', class: 'btn-ghost' },
    ],
  });
}
