// borang.js - borang kemas kini profil staf, sijil dan lesen chargeman. Dikongsi oleh app.js (Sijil staf) dan
// senarai.js ("Semak sebelum jana": setiap masalah boleh dibetulkan terus; sistem lama: editModal + fixModal).
import { el } from '/shared/lib/escape.js';
import { formatDate } from '/shared/lib/format.js';
import { icon, toast, openModal, busy } from '/shared/ui/components.js';
import { call, field, inp, errBox, showErr, filePicker, upload, viewFile } from '/compliance-track/common.js';

const DIGIT_IC = /^\d{12}$/;
/** 12 digit -> 000000-00-0000. Pasport / nombor belum lengkap dibiarkan. */
export const formatIc = (v) => { const d = String(v).replace(/[\s-]/g, ''); return DIGIT_IC.test(d) ? `${d.slice(0, 6)}-${d.slice(6, 8)}-${d.slice(8)}` : String(v); };

/** Nombor sahaja 10-14 digit tetapi bukan 12 = IC salah taip (sistem lama: mesti 12 digit). Pasport dibenarkan. */
export const icSalah = (v) => { const d = String(v).replace(/[\s-]/g, ''); return /^\d{10,14}$/.test(d) && d.length !== 12; };

const seeFile = (payload, title, text) => el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => viewFile(payload, title) }, icon('eye'), text);

/** s: hasil getStaff (dengan ic_no penuh), atau null untuk staf baharu. onSaved(rekod). */
export function staffModal(s, onSaved) {
  const id = inp({ value: s?.staff_id || '', maxlength: 20, disabled: Boolean(s), placeholder: 'Contoh: VES007', style: 'text-transform:uppercase' });
  const nama = inp({ value: s?.nama || '', maxlength: 100 });
  const des = inp({ value: s?.designation || '', maxlength: 80, placeholder: 'Contoh: Electrical Chargeman' });
  const ic = inp({ value: formatIc(s?.ic_no || ''), maxlength: 20, placeholder: '000000-00-0000' });
  ic.addEventListener('input', () => { const f = formatIc(ic.value); if (f !== ic.value) ic.value = f; });
  const pick = (label, ada) => filePicker({ label, kad: true, pdf: false, hint: ada ? 'Sedia ada (pilih untuk ganti).' : 'Belum ada.' });
  const front = pick('IC depan', s?.ic_depan);
  const back = pick('IC belakang', s?.ic_belakang);
  const err = errBox();
  const side = (label, p, ada, jenis) => el('div', null, el('div', { class: 'row-between' }, el('span', { class: 'label' }, label), ada ? seeFile({ jenis, staff_id: s.staff_id }, `${label} ${s.nama}`, 'Lihat') : null), p.node);
  openModal({
    title: s ? 'Ubah profil ' + s.nama : 'Tambah staf',
    wide: true,
    body: el('div', { class: 'stack' }, err,
      el('div', { class: 'ct-grid' }, field('Staff ID', id, { required: true, hint: s ? '' : 'Mesti sama dengan Staff ID dalam portal (Admin > Staf).' }), field('Nama', nama, { required: true }),
        field('Designation', des, { hint: 'Dipapar dalam Senarai Kerja.' }), field('No. IC / pasport', ic, { hint: 'Taip 12 digit, sengkang ditambah sendiri. Sulit: hanya HR & PSS.' })),
      el('div', { class: 'ct-grid ct-fail' }, side('Salinan IC depan', front, s?.ic_depan, 'ic_depan'), side('Salinan IC belakang', back, s?.ic_belakang, 'ic_belakang'))),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        const same = s && !front.get() && !back.get() && nama.value.trim() === s.nama && des.value.trim() === (s.designation || '') && ic.value.trim() === formatIc(s.ic_no || '');
        if (same) { close(); toast('Tiada perubahan.', 'info'); return; }
        if (icSalah(ic.value)) { showErr(err, new Error('No. IC mesti 12 digit. Semak semula nombor yang ditaip.')); ic.focus(); return; }
        try {
          const r = await call('saveStaff', { staff_id: id.value, nama: nama.value, designation: des.value, ic_no: ic.value, ic_depan: upload(front), ic_belakang: upload(back), baru: !s });
          close(); toast('Profil staf disimpan.', 'success');
          await onSaved(r);
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/**
 * Fail satu sijil: [{ medan, sisi, ada, view, pilih }]. Kad dua muka (t.dua, contoh NIOSH): gambar depan dan belakang berasingan;
 * sijil lain: satu fail, PDF boleh dikekalkan.
 */
export function failSijil(t, c, staff_id) {
  const view = { jenis: 'sijil', sijil: t.key, staff_id };
  if (!t.dua) return [{ medan: 'fail', sisi: '', ada: c.ada_fail, view }];
  const pilih = { kad: true, pdf: false };
  return [{ medan: 'fail', sisi: 'depan', ada: c.ada_fail, view, pilih }, { medan: 'fail_belakang', sisi: 'belakang', ada: c.ada_fail_belakang, view: { ...view, belakang: true }, pilih }];
}

/** Borang ringkas tarikh + dokumen. Medan yang dibiar kosong tidak mengubah data sedia ada (sistem lama: fixModal). */
function fixModal({ title, who, expiry, fail, save, wajibTarikh }, onSaved) {
  const date = inp({ type: 'date', value: expiry || '' });
  const docs = fail.map((f) => ({ ...f, p: filePicker({ label: `${title} ${f.sisi || 'dokumen'}`, hint: f.ada ? 'Sedia ada (pilih untuk ganti).' : 'Belum ada.', ...f.pilih }) }));
  const ada = docs.map((f) => `${f.sisi ? f.sisi + ' ' : ''}${f.ada ? 'ada' : 'tiada'}`).join(', ');
  const err = errBox();
  openModal({
    title: 'Kemas kini ' + title,
    wide: docs.length > 1,
    body: el('div', { class: 'stack' }, err,
      el('p', { class: 'caption', style: 'margin:0' }, who),
      el('div', { class: 'alert alert-info row-between' }, el('span', null, `Sekarang: tarikh ${expiry ? formatDate(expiry) : 'tiada'} · fail ${ada}`), docs.filter((f) => f.ada).map((f) => seeFile(f.view, `${title} ${f.sisi || ''} ${who}`, 'Lihat' + (f.sisi ? ' ' + f.sisi : '')))),
      field('Tarikh tamat baharu', date, { required: wajibTarikh }),
      el('div', docs.length > 1 ? { class: 'ct-grid ct-fail' } : null, docs.map((f) => el('div', null, el('span', { class: 'label' }, f.sisi ? 'Gambar ' + f.sisi : 'Dokumen (PDF / gambar, pilihan)'), f.p.node))),
      el('p', { class: 'caption', style: 'margin:0' }, 'Isi yang ada sahaja. Medan yang dibiar kosong tidak mengubah data sedia ada.')),
    actions: [
      { label: 'Batal', class: 'btn-secondary' },
      { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
        err.hidden = true;
        if (!docs.some((f) => f.p.get()) && (!date.value || date.value === (expiry || ''))) { close(); toast('Tiada perubahan.', 'info'); return; }
        try {
          await save(date.value || expiry || '', Object.fromEntries(docs.map((f) => [f.medan, upload(f.p)])));
          close(); toast(`${title} dikemas kini.`, 'success');
          await onSaved();
        } catch (e) { showErr(err, e); }
      }) },
    ],
  });
}

/** s: staf (dashboard), t: jenis sijil { key, label }. */
export function certFixModal(s, t, onSaved) {
  const c = s.sijil[t.key];
  fixModal({
    title: t.label, who: `${s.staff_id} · ${s.nama}`, expiry: c.expiry, fail: failSijil(t, c, s.staff_id),
    save: (expiry_date, fail) => call('saveStaffCert', { staff_id: s.staff_id, jenis: t.key, expiry_date, ...fail }),
  }, onSaved);
}

/** c: rekod chargeman (dashboard). Medan lain dihantar semula seperti sedia ada. */
export function chargemanFixModal(c, onSaved) {
  fixModal({
    title: `Lesen Chargeman (${c.solar_farm})${c.competency_no ? ' ' + c.competency_no : ''}`, who: `${c.staff_id} · ${c.nama}`, expiry: c.expiry, wajibTarikh: !c.expiry,
    fail: [{ medan: 'dokumen', ada: c.ada_fail, view: { jenis: 'chargeman', id: c.chargeman_id } }],
    save: (expiry_date, fail) => call('saveChargeman', { chargeman_id: c.chargeman_id, staff_id: c.staff_id, nama: c.nama, solar_farm: c.solar_farm, competency_no: c.competency_no, catatan: c.catatan, expiry_date, ...fail }),
  }, onSaved);
}
