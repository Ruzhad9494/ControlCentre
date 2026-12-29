// outbox.js - barisan hantar (F-91; TRD modul 6). Satu kerja = satu draf: data > foto (3 sekali) > selesai.
// Setiap langkah boleh diulang: server kenal client_req_id dan client_photo_id, jadi tiada pendua.
// Rangkaian / 429 / 5xx: cuba semula. 4xx lain: "Perlu tindakan", draf dibuka semula dengan sebab.
import { drafts, photos, jobs, fotoDraf, buangDraf, uid } from './store.js';
import { bufKeB64 } from './foto.js';

import { buatKatalog } from './fields.js';
import { tandaMedan } from './rules.js';

/** Buang catatan tertinggal pada medan yang tak lagi bertanda (contoh nilai salah taip sudah dibetulkan). */
export function dataBersih(d) {
  const lepas = (d.lepas || []).find((l) => l.tarikh <= d.tarikh);
  const o = { ...d.data };
  for (const f of buatKatalog(d.config)) {
    const x = o[f.key];
    if (!x || !x.c || f.komen || x.x || tandaMedan(d.config, f, d.data, lepas && lepas.data)) continue;
    const { c, ...baki } = x;
    if (Object.keys(baki).length) o[f.key] = baki; else delete o[f.key];
  }
  return o;
}

const KUMPULAN = 3;
const bolehCuba = (e) => !e.status || e.status === 401 || e.status === 429 || e.status >= 500;

export async function senaraiKerja(userKey) {
  return (await jobs.all()).filter((j) => j.user_key === userKey).sort((a, b) => a.dicipta - b.dicipta);
}

export async function masukBarisan(draf, langkah = 'data', lebih = {}) {
  const j = { id: draf.id, user_key: draf.user_key, label: `${draf.plant_nama} ${draf.tarikh}`, langkah, status: 'menunggu', ralat: '', cubaan: 0, dicipta: Date.now(), ...lebih };
  await jobs.put(j);
  await drafts.put({ ...draf, status: 'hantar' });
  return j;
}

/** Keluarkan dari barisan dan buka semula draf (selepas "Perlu tindakan"). Hanya sebelum data diterima server. */
export async function bukaSemula(job) {
  const d = await drafts.get(job.id);
  if (!d) { await jobs.del(job.id); return null; }
  const kini = { ...d, status: 'draf', ralat: job.ralat };
  await drafts.put(kini);
  await jobs.del(job.id);
  return kini;
}

async function jalan(job, call, kemajuan) {
  const d = await drafts.get(job.id);
  if (!d) { await jobs.del(job.id); throw Object.assign(new Error('Draf tiada dalam peranti'), { status: 410 }); }
  if (job.langkah === 'data') {
    kemajuan('Menghantar bacaan');
    const r = await call('submitChecklist', {
      client_req_id: d.client_req_id, plant_code: d.plant_code, config_id: d.config_id, tarikh: d.tarikh, saksi: d.saksi, diisi_pada: new Date(d.diisi_pada || Date.now()).toISOString(),
      data: dataBersih(d), isu_baharu: d.isu_baharu.map(({ client_req_id, butiran, criticality, key }) => ({ client_req_id, butiran, criticality, key })),
      isu_log: Object.entries(d.isu_log || {}).filter(([, c]) => c).map(([issue_id, catatan]) => ({ issue_id, catatan })),
    });
    Object.assign(job, { checklist_id: r.checklist_id, isu: r.isu, pendua: r.pendua, langkah: 'foto' });
    await jobs.put(job);
  }
  const semua = await fotoDraf(job.id);
  if (job.langkah === 'foto') {
    const baki = semua.filter((f) => !f.siap);
    for (let i = 0; i < baki.length; i += KUMPULAN) {
      const k = baki.slice(i, i + KUMPULAN);
      kemajuan(`Menghantar gambar ${semua.length - baki.length + i + k.length}/${semua.length}`);
      await call('addPhotos', {
        checklist_id: job.checklist_id, batch_id: uid(),
        foto: k.map((f) => ({ client_photo_id: f.id, jenis: f.jenis, slot: f.slot, issue_id: f.isu_id ? job.isu[f.isu_id] : undefined, kapsyen: f.kapsyen, data: bufKeB64(f.buf) })),
      });
      for (const f of k) { f.siap = true; await photos.put(f); }
    }
    job.langkah = 'selesai';
    await jobs.put(job);
  }
  kemajuan('Menyemak penghantaran');
  try {
    const r = await call('finishChecklist', { checklist_id: job.checklist_id, foto_ids: semua.map((f) => f.id) });
    await buangDraf(job.id);
    return r;
  } catch (e) {
    // Gambar yang disangka sampai tiada di server: hantar semula semuanya (server langkau yang sudah ada)
    if (/belum sampai/.test(e.message)) {
      for (const f of semua) { f.siap = false; await photos.put(f); }
      job.langkah = 'foto';
    }
    throw e;
  }
}

let sedang = false;
/**
 * Hantar kerja milik akaun ini sahaja. onSelesai(job, hasil), onGagal(job), onUbah(), onKemajuan(teks).
 * manual = pengguna tekan butang: kerja "Perlu tindakan" turut dicuba.
 */
export async function hantarSemua({ call, userKey, manual = false, onSelesai = () => {}, onGagal = () => {}, onUbah = () => {}, onKemajuan = () => {} }) {
  if (sedang) return;
  sedang = true;
  const kerja = async () => {
    for (const j of await senaraiKerja(userKey)) {
      if (j.status === 'tindakan' && !manual) continue;
      j.status = 'menghantar';
      await jobs.put(j);
      onUbah();
      try {
        const r = await jalan(j, call, (t) => onKemajuan(t, j));
        onSelesai(j, r);
      } catch (e) {
        if (e.status === 410 && !(await drafts.get(j.id))) continue;
        Object.assign(j, { status: bolehCuba(e) ? 'menunggu' : 'tindakan', ralat: e.message || String(e), cubaan: j.cubaan + 1, cuba_pada: Date.now() });
        await jobs.put(j);
        if (bolehCuba(e)) { onUbah(); break; }
        onGagal(j);
      }
      onUbah();
    }
  };
  try {
    // Dua tab terbuka: hanya satu yang menghantar
    if (navigator.locks) await navigator.locks.request('voltake-checklist-hantar', { ifAvailable: true }, (l) => (l ? kerja() : null));
    else await kerja();
  } finally {
    sedang = false;
    onKemajuan('');
    onUbah();
  }
}
