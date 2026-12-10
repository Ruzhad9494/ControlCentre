// util.js - bantuan dikongsi borang & dashboard GWR.
import { api } from '/shared/lib/api.js';
import { el, clear } from '/shared/lib/escape.js';
import { formatDateTime } from '/shared/lib/format.js';
import { toast, openModal, badge, busy } from '/shared/ui/components.js';
import { viewRemoteFile } from '/shared/ui/fileviewer.js';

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

/**
 * Papar PDF dalam popup (pdf.js) terus dari sistem, dengan butang Muat turun di dalamnya.
 * Tidak muat turun automatik: ringan untuk telefon yang cuma nak tengok.
 */
export function openPdf(payload, title) {
  return viewRemoteFile(callQuiet, payload, title || (payload.jenis === 'final' ? 'PDF final' : 'PDF draf'));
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

// ---------------------------------------------------------------- peringatan klien

/** Hari ke-N sejak pautan dihantar (hari hantar = hari ke-1). 0 jika tiada tarikh. */
export function hariKe(iso) {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? Math.max(1, Math.floor((Date.now() - t) / 864e5) + 1) : 0;
}
const dmy = (iso) => { const t = Date.parse(iso || ''); if (!Number.isFinite(t)) return ''; const x = new Date(t + 8 * 3600e3).toISOString(); return `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)}`; };

/** "Hari ke-5 · Diingatkan 2x (terakhir 08/12/2026)" untuk report Menunggu klien. */
export function pendingInfo(r) {
  const n = hariKe(r.submitted_at);
  const bil = Number(r.bil_peringatan) || 0;
  return el('div', { class: 'caption gw-pend' + (n >= 3 ? ' lama' : '') },
    n ? `Hari ke-${n}` : '', bil ? ` · Diingatkan ${bil}x (terakhir ${dmy(r.peringatan_at)})` : (n >= 3 ? ' · belum diingatkan' : ''));
}

export const reminderText = (label, res) => `Peringatan: Ground Work Report Form | ${label}\nMasih menunggu pengesahan tuan/puan (dihantar ${res.hari} hari lalu).\nSila tekan link di bawah untuk semak & tandatangan:\n\n${res.pautan}\n\nLink sah sehingga ${dmy(res.luput)}.\n\nTerima kasih,\nVoltake TEAM`;

/**
 * Popup "Ingatkan klien": satu klik emel (ke emel PIC klien) atau WhatsApp (teks peringatan + pautan sama).
 * after(res) dipanggil selepas berjaya (muat semula senarai).
 */
export function remindModal(r, after) {
  const label = `${r.po_number || r.report_id} | ${dmy(r.tarikh)}`;
  const emel = inp({ type: 'email', maxlength: 120, value: r.emel_pic_klien || '', placeholder: 'emel@klien.com' });
  const err = errBox();
  const n = hariKe(r.submitted_at);
  const bil = Number(r.bil_peringatan) || 0;
  const done = (res, how) => { toast(`Peringatan ${how} dihantar (${res.bil}x).`, 'success'); if (after) after(res); };
  openModal({
    title: 'Ingatkan klien',
    body: el('div', { class: 'stack' }, err,
      el('p', { style: 'margin:0' }, el('strong', null, r.po_number || r.report_id), ` · ${r.client_company || '-'}`),
      el('p', { style: 'margin:0' }, n ? `Hari ke-${n} menunggu tandatangan ` : 'Menunggu tandatangan ', el('strong', null, r.client_sign_name || r.pic_name || 'klien'), '.',
        bil ? ` Sudah diingatkan ${bil}x, terakhir ${dmy(r.peringatan_at)}.` : ' Belum pernah diingatkan.'),
      field('Emel PIC klien', emel, { hint: 'Emel peringatan + pautan tandatangan dihantar ke sini. Disimpan untuk peringatan seterusnya.' }),
      el('p', { class: 'caption', style: 'margin:0' }, 'WhatsApp ke ', el('strong', { class: 'num' }, r.telefon_klien || '(tiada nombor, pilih kenalan)'), '. Pautan sama, tidak dimatikan.')),
    actions: [
      { label: 'Tutup', class: 'btn-ghost' },
      { label: 'Ingatkan (WhatsApp)', class: 'btn-secondary', onClick: ({ close, button }) => busy(button, async () => {
        try { const res = await call('remindClient', { report_id: r.report_id, cara: 'whatsapp' }); openWhatsApp(res.telefon || r.telefon_klien, reminderText(label, res)); close(); done(res, 'WhatsApp'); } catch (e) { showErr(err, e); }
      }) },
      { label: 'Ingatkan (Emel)', onClick: ({ close, button }) => busy(button, async () => {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emel.value.trim())) { showErr(err, new Error('Isi emel PIC klien yang sah.')); emel.focus(); return; }
        try { const res = await call('remindClient', { report_id: r.report_id, cara: 'emel', emel: emel.value.trim() }); close(); done(res, 'emel ke ' + res.emel); } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}
