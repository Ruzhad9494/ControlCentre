// seed.js - data REKAAN untuk percubaan: dua plant, enam minggu checklist (satu terlepas), beberapa tanda dan isu.
import { CONFIG_CONTOH, dataContoh } from './contoh.js';
import { mingguIso, slotFoto, tambahHari } from '../web/fields.js';
import { todayIso } from '/shared/lib/format.js';

export const PENGGUNA = {
  pic: { nama: 'PIC Contoh', email: 'pic@contoh.test', roles: ['pic'], label: 'PIC' },
  pengurus: { nama: 'Pengurus Contoh', email: 'pengurus@contoh.test', roles: ['manager'], label: 'Pengurus' },
  admin: { nama: 'Admin Contoh', email: 'admin@contoh.test', roles: ['admin'], label: 'Admin' },
};
export const penggunaGas = (k) => { const { nama, email, roles } = PENGGUNA[k]; return { nama, email, roles, staff_id: 'CUBA-' + k }; };

/** Gambar contoh dilukis dalam canvas, bertanda "GAMBAR CONTOH". */
async function gambar(teks, hue) {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 600;
  const x = c.getContext('2d');
  x.fillStyle = `hsl(${hue} 30% 82%)`; x.fillRect(0, 0, 800, 600);
  x.fillStyle = `hsl(${hue} 25% 55%)`;
  for (let i = 0; i < 4; i++) x.fillRect(90 + i * 160, 150, 130, 300);
  x.fillStyle = `hsl(${hue} 20% 35%)`;
  for (let i = 0; i < 4; i++) x.fillRect(110 + i * 160, 180, 90, 60);
  x.fillStyle = '#0B1734'; x.textAlign = 'center';
  x.font = '700 38px sans-serif'; x.fillText('GAMBAR CONTOH', 400, 90);
  x.font = '600 26px sans-serif'; x.fillText(teks, 400, 530);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7));
  const u = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Config plant kedua: satu station, satu gambar wajib yang bukan ikut station. Tunjuk borang ikut config, bukan ikut kod. */
function configKecil() {
  const c = structuredClone(CONFIG_CONTOH);
  c.station = [c.station[0]];
  c.station[0].panel[1].mccb.bilangan = 12;
  c.switchgear.feeder[1].label = 'Incoming dari Station 1';
  c.laluan_kabel.label = 'Loji Contoh Selatan - PPU Contoh';
  c.foto_wajib.push({ id: 'W8', label: 'Contoh: bilik switchgear', min: 1 });
  return c;
}

export async function isiContoh(B) {
  const adm = penggunaGas('admin'), pic = penggunaGas('pic');
  const minggu0 = mingguIso(todayIso()).mula, mg = (n) => tambahHari(minggu0, -7 * n);
  let seq = 0;
  const rid = () => 'contoh-' + String(++seq).padStart(6, '0');
  B.pada(mg(6) + 'T01:00:00Z');
  B.setup();
  await B.panggil('saveSettings', { portal_url: 'https://portal.contoh.test', emel_peringatan: 'pengurus@contoh.test', hari_peringatan: '5', jam_betulkan: '48' }, adm);
  const cfg = {};
  for (const [kod, nama, kap, c, mula] of [['UTARA', 'Loji Contoh Utara', '8 MWac', CONFIG_CONTOH, mg(6)], ['SELATAN', 'Loji Contoh Selatan', '5 MWac', configKecil(), mg(1)]]) {
    const p = { plant_code: kod, nama, kapasiti: kap, status: 'draf', emel_alert: 'pengurus@contoh.test, engineer@contoh.test', tarikh_mula: mula };
    await B.panggil('savePlant', { ...p, baharu: true }, adm);
    cfg[kod] = { id: (await B.panggil('savePlantConfig', { plant_code: kod, config: c }, adm)).config_id, c };
    await B.panggil('savePlant', { ...p, status: 'aktif' }, adm);
  }
  const foto = await Promise.all([['Tx Oil Temperature', 210], ['Oil Level', 28], ['Silica gel', 40], ['SF6 Pressure', 130], ['33 kV Power Cable', 95], ['Fiber Optic', 180], ['Laluan kabel', 60], ['Bilik switchgear', 260], ['Label MCCB', 350]].map(([t, h]) => gambar(t, h)));

  async function hantar(kod, minggu, n, lebih, isu = [], log = []) {
    const tarikh = tambahHari(mg(minggu), 1);
    B.pada(tarikh + 'T03:30:00Z');
    const r = await B.panggil('submitChecklist', { client_req_id: rid(), plant_code: kod, config_id: cfg[kod].id, tarikh, saksi: n % 2 ? 'Saksi Contoh' : '', diisi_pada: tarikh + 'T03:10:00Z', data: dataContoh(cfg[kod].c, n, lebih), isu_baharu: isu, isu_log: log }, pic);
    const g = slotFoto(cfg[kod].c).map((w) => ({ client_photo_id: rid(), jenis: 'wajib', slot: w.id, data: foto[Number(w.id[1]) - 1] }));
    isu.forEach((i) => g.push({ client_photo_id: rid(), jenis: 'isu', issue_id: r.isu[i.client_req_id], data: foto[8] }));
    for (let i = 0; i < g.length; i += 3) await B.panggil('addPhotos', { checklist_id: r.checklist_id, batch_id: rid(), foto: g.slice(i, i + 3) }, pic);
    await B.panggil('finishChecklist', { checklist_id: r.checklist_id, foto_ids: g.map((x) => x.client_photo_id) }, pic);
    return r;
  }
  const kaunter = (v) => ({ 'swg.export.counter': { v }, 'swg.incoming.counter': { v } });
  await hantar('UTARA', 6, 1, kaunter(120));
  await hantar('UTARA', 5, 2, { ...kaunter(120), 'stn.1.lv.A.amp': { x: 'Tiada meter' } });
  const i1 = rid();
  const r1 = await hantar('UTARA', 4, 3, { ...kaunter(120), 'stn.1.lv.A.mccb.1QA5': { v: 'Off', c: 'Inverter sedang diselenggara' }, 'stn.1.lv.A.mccb.1QA7': { v: 'Trip', c: 'Trip semasa hujan lebat, vendor dimaklumkan' } },
    [{ client_req_id: i1, butiran: 'MCCB 1QA7 trip berulang selepas hujan. Perlu semakan vendor.', criticality: 'High', key: 'stn.1.lv.A.mccb.1QA7' }]);
  // Minggu -3 sengaja terlepas
  await hantar('UTARA', 2, 5, { 'swg.export.counter': { v: 121, c: 'Shutdown TNB' }, 'swg.incoming.counter': { v: 121, c: 'Shutdown TNB' }, 'swg.export.v_ry': { v: 34.8, c: 'Grid voltage tinggi waktu tengah hari' } }, [], [{ issue_id: r1.isu[i1], catatan: 'Vendor sudah periksa, menunggu alat ganti' }]);
  const i2 = rid();
  await hantar('UTARA', 1, 6, { ...kaunter(121), 'am.aircond': { v: 'Not OK', c: 'Unit 2 tak sejuk' } }, [{ client_req_id: i2, butiran: 'Aircond unit 2 bilik switchgear tak sejuk.', criticality: 'Medium', key: 'am.aircond' }]);
  await hantar('SELATAN', 1, 4, {});
  B.pada(null);
  await B.simpan();
}
