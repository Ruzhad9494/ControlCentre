// contoh.js - plant dan bacaan REKAAN untuk percubaan dan ujian. Tiada nama tapak atau bacaan sebenar.
import { buatKatalog } from '../web/fields.js';

const panel = (id, awalan, spare) => ({ id, label: 'LV Panel ' + id, mccb: { awalan, bilangan: 17, spare } });
const station = (id, spareB) => ({
  id, label: 'Station ' + id, model: 'MODEL-CONTOH',
  rmu: [
    { id: 'G1', label: 'G1', ukur: ['vind'] },
    { id: 'G2', label: 'G2 (TX Feeder)', ukur: ['cb', 'ds', 'es', 'vind', 'amp'] },
    { id: 'G3', label: 'G3', ukur: ['ds', 'es', 'vind'] },
  ],
  panel: [panel('A', '1QA', [6]), panel('B', '2QA', spareB)],
  tx: { kva: 6600 },
  inverter_vac: 800,
});

/** Bentuk sama dengan borang asal: 212 medan, 5 MCCB spare. */
export const CONFIG_CONTOH = {
  switchgear: {
    tajuk: 'Solar 33 kV Switchgear',
    feeder: [
      { id: 'export', label: 'Export Feeder ke PPU Contoh', relay: ['RELAY1', 'RELAY2'] },
      { id: 'incoming', label: 'Incoming dari Transformer Station 1', relay: ['RELAY1'] },
    ],
  },
  charger: { tajuk: 'DC110V Dual Parallel Battery Charger', bilangan: 2, float_vdc: 121.5, boost_vdc: 123.2 },
  am: [['lvdb', 'LV DB'], ['lights', 'Lights/Socket'], ['sld', 'Single Line Diagram'], ['ppe', 'PPE & Rubber Mat'], ['fire', 'Fire Extinguisher'], ['door', 'Door & Lock'],
    ['aircond', 'Air Conditioner'], ['clean', 'Cleanliness'], ['sign', 'Danger Signage'], ['trench', 'Cable Trench'], ['earth', 'Earthing Connection'], ['log', 'Log Book']],
  station: [station('1', [1, 6]), station('2', [1])],
  laluan_kabel: { label: 'Loji Contoh - PPU Contoh', item: [['kabel', '33 kV Power Cable'], ['fiber', 'Fiber Optic'], ['aktiviti', 'Potential Activities Along Route']] },
  fap: { lamp_test: ['Lamp Test 1', 'Lamp Test 2'] },
  had: { volt_kv: { min: 31.35, max: 34.65 }, sf6_bar: { min: 1.2, max: 1.6 }, oil_level: { kecerunan: 0.064, bawah_pada_0C: 1.4, atas_pada_0C: 3.6, aktif: false } },
  foto_wajib: [
    { id: 'W1', label: 'Tx Oil Temperature', min: 1, medan: 'tx.temp' }, { id: 'W2', label: 'Oil Level', min: 1, medan: 'tx.level' },
    { id: 'W3', label: 'Silica gel decolorization', min: 1, medan: 'tx.silica' }, { id: 'W4', label: 'SF6 Pressure', min: 1, medan: 'sf6' },
    { id: 'W5', label: '33 kV Power Cable', min: 1, medan: 'kabel.kabel' }, { id: 'W6', label: 'Fiber Optic', min: 1, medan: 'kabel.fiber' },
    { id: 'W7', label: 'Potential Activities Along Route', min: 1, medan: 'kabel.aktiviti' },
  ],
};

/** Isian lengkap tanpa masalah. n = nombor minggu (nilai berubah sedikit), lebih = { key: {v,c,x} } menindih. */
export function dataContoh(cfg = CONFIG_CONTOH, n = 0, lebih = {}) {
  const g = Math.sin(n * 1.7);
  const nilai = (f) => {
    if (f.key.endsWith('.es')) return 'Open'; // earthing switch biasanya Open semasa feeder hidup
    if (f.jenis === 'pilih') return f.pilihan.find((p) => !f.tak_ok.includes(p));
    if (f.jenis === 'masa') return '10:' + String((n * 7) % 60).padStart(2, '0');
    if (f.menaik) return 120;
    if (f.berubah) return 3;
    const asas = { volt: 33.1 + g * 0.5, arus: 92 + g * 18, mw: 5.2 + g, chg_ac: 238 + g, chg_v: 121.4 + g * 0.2, chg_a: 2.1 + g * 0.2, rmu_a: 48 + g * 9, acb_a: 1900 + g * 300,
      kw: 2450 + g * 380, suhu: f.key.endsWith('max') ? 66 + g * 3 : 45 + g * 4, oil: 5.2, fap_ac: 239, fap_v: 27.1, fap_a: 0.2 }[f.siri];
    if (asas === undefined) return f.key.endsWith('irr') ? Math.round(640 + g * 180) : 1.4;
    const v = asas * (1 + (f.key.charCodeAt(f.key.length - 1) % 5) * 0.003);
    return v > 1000 ? Math.round(v) : Math.round(v * 100) / 100;
  };
  const o = {};
  for (const f of buatKatalog(cfg)) if (!f.spare) o[f.key] = { v: nilai(f) };
  return { ...o, ...lebih };
}
