// trend.js - S-96 Trend (F-98). Titik sebenar sahaja: bacaan yang tak diambil jadi ruang kosong, bukan sifar.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, todayIso } from '/shared/lib/format.js';
import { emptyState } from '/shared/ui/components.js';
import { svg } from '/shared/ui/charts.js';
import { buatKatalog, tambahHari } from './fields.js';
import { pilihPlant } from './list.js';

// Disahkan dengan validator dataviz (CVD, kontras) atas latar putih. Warna ikut siri, bukan kedudukan.
const WARNA = ['#0B4FE6', '#D97706', '#0A9B72'];
const JENIS = [['volt', 'Voltage 33 kV'], ['arus', 'Current 33 kV'], ['mw', 'Power (MW)'], ['counter', 'CB counter'], ['kw', 'Power SCADA (kW)'], ['acb_a', 'ACB current'], ['rmu_a', 'RMU current'], ['suhu', 'Suhu minyak transformer'], ['oil', 'Oil level'],
  ['chg_ac', 'Charger AC supply'], ['chg_v', 'Charger voltage'], ['chg_a', 'Charger current'], ['fap_ac', 'Fire alarm AC supply'], ['fap_v', 'Fire alarm battery voltage'], ['fap_a', 'Fire alarm battery amp']];

/** Pilihan graf: medan sejenis dikumpul ikut peralatan, maksimum 3 siri setiap graf. */
export function pilihanTrend(config) {
  const kat = buatKatalog(config);
  const out = [];
  for (const [siri, nama] of JENIS) {
    const fs = kat.filter((f) => f.siri === siri);
    if (!fs.length) continue;
    const ikutStation = ['kw', 'acb_a', 'suhu', 'rmu_a'].includes(siri), ikutUnit = ['volt', 'arus'].includes(siri);
    const kump = new Map();
    fs.forEach((f) => { const k = ikutUnit ? f.konteks : ikutStation ? config.station.find((s) => f.langkah === 'stn:' + s.id).label : ''; kump.set(k, [...(kump.get(k) || []), f]); });
    for (const [k, list] of kump) {
      for (let i = 0; i < list.length; i += 3) {
        const l = list.slice(i, i + 3);
        const label = (f) => (ikutUnit ? f.fasa : siri === 'suhu' ? (f.key.endsWith('_max') ? 'Maksimum' : 'Semasa') : siri === 'kw' || siri === 'acb_a' ? f.konteks.replace(k + ' ', '') : ['mw', 'counter', 'oil'].includes(siri) ? f.konteks : f.label);
        out.push({ id: `${siri}:${k}:${i}`, nama: nama + (k ? `, ${k}` : '') + (list.length > 3 ? ` (${i / 3 + 1})` : ''), unit: l[0].oil ? '' : l[0].unit || '', had: l[0].had || null, siri: l.map((f) => ({ key: f.key, nama: label(f) })) });
      }
    }
  }
  return out;
}

export async function renderTrend(view, app, params) {
  const plants = (await app.call('getHome')).plants.filter((p) => p.status !== 'draf');
  append(view, el('h1', null, 'Trend'));
  if (!plants.length) { append(view, emptyState('trending-up', 'Belum ada plant aktif.')); return; }
  const f = { plant: params.get('plant') || plants[0].plant_code, bulan: '6', graf: '' };
  const badan = el('div', { class: 'stack' });
  const sGraf = el('select', { class: 'input', id: 'ck-graf' }), sBulan = el('select', { class: 'input', id: 'ck-bulan' }, [['3', '3 bulan'], ['6', '6 bulan'], ['12', '12 bulan'], ['24', '24 bulan']].map(([v, t]) => el('option', { value: v }, t)));
  sBulan.value = f.bulan;
  const sPlant = pilihPlant(plants, f.plant, (v) => { f.plant = v; muat(); }, false);
  append(view, el('div', { class: 'card card-tight ck-tapis' }, el('div', { class: 'field' }, el('span', { class: 'label' }, 'Plant'), sPlant), el('div', { class: 'field' }, el('label', { for: 'ck-graf' }, 'Bacaan'), sGraf), el('div', { class: 'field' }, el('label', { for: 'ck-bulan' }, 'Tempoh'), sBulan)), badan);
  let data, pil;
  const lukis = () => {
    const p = pil.find((x) => x.id === f.graf) || pil[0];
    clear(badan);
    if (!p) return;
    const titik = data.titik.filter((t) => p.siri.some((s) => s.key in t.nilai));
    if (titik.length < 2) { badan.append(emptyState('trending-up', 'Perlu sekurang-kurangnya 2 checklist untuk trend.')); return; }
    append(badan, el('section', { class: 'card stack vc-card' }, el('h3', null, p.nama + (p.unit ? ` (${p.unit})` : '')), graf(p, data.titik),
      p.siri.length > 1 ? el('div', { class: 'vc-key' }, p.siri.map((s, i) => el('span', null, el('span', { class: 'sw', style: 'background:' + WARNA[i] }), s.nama))) : null,
      p.had ? el('p', { class: 'caption' }, `Garis putus-putus: had ${p.had.min} hingga ${p.had.max} ${p.unit}.`) : null,
      el('p', { class: 'caption' }, 'Tekan titik untuk buka rekod. Garisan terputus bila bacaan tak diambil.')),
    el('details', { class: 'card ck-buka' }, el('summary', null, el('span', { class: 'grow' }, 'Jadual nilai')), el('div', { class: 'table-wrap' }, el('table', { class: 'table' }, el('thead', null, el('tr', null, el('th', null, 'Tarikh'), p.siri.map((s) => el('th', null, s.nama)))),
      el('tbody', null, [...data.titik].reverse().map((t) => el('tr', null, el('td', null, el('a', { href: '#/rekod/' + t.checklist_id }, formatDate(t.tarikh))), p.siri.map((s) => el('td', { class: 'num' }, t.nilai[s.key] ?? '-')))))))));
  };
  const muat = async () => {
    clear(badan).append(el('div', { class: 'skeleton', style: 'height:240px' }));
    data = await app.call('getTrend', { plant_code: f.plant, dari: tambahHari(todayIso(), -Math.round(Number(f.bulan) * 30.5)) });
    pil = data.config ? pilihanTrend(data.config) : [];
    clear(sGraf).append(...pil.map((p) => el('option', { value: p.id }, p.nama)));
    if (!pil.some((p) => p.id === f.graf)) f.graf = pil[0]?.id || '';
    sGraf.value = f.graf;
    lukis();
  };
  const cuba = () => muat().catch((e) => clear(badan).append(el('div', { class: 'alert alert-danger' }, e.message)));
  sGraf.addEventListener('change', () => { f.graf = sGraf.value; lukis(); });
  sBulan.addEventListener('change', () => { f.bulan = sBulan.value; cuba(); });
  await cuba();
}

/** Skala paksi "bulat" yang merangkumi semua nilai (tak bermula dari sifar: perubahan kecil mesti nampak). */
export function skala(min, max) {
  if (min === max) { min -= Math.abs(min) * 0.02 || 1; max += Math.abs(max) * 0.02 || 1; }
  const kasar = (max - min) / 4, p = 10 ** Math.floor(Math.log10(kasar)), langkah = [1, 2, 2.5, 5, 10].find((x) => x * p >= kasar) * p;
  const a = Math.floor(min / langkah + 1e-9) * langkah, b = Math.ceil(max / langkah - 1e-9) * langkah, t = [];
  for (let i = 0; a + i * langkah <= b + langkah / 1e6; i++) t.push(Number((a + i * langkah).toPrecision(10)));
  return t;
}

function graf(p, titik) {
  const bekas = el('div', { class: 'vc-fit ck-graf' });
  const petua = el('div', { class: 'ck-petua', hidden: true });
  const lukis = (W) => {
    const H = W < 520 ? 230 : 300, L = 56, R = 16, T = 14, B = 30, pw = W - L - R, ph = H - T - B;
    const nilai = titik.flatMap((t) => p.siri.map((s) => t.nilai[s.key]).filter((v) => v !== undefined));
    if (p.had) nilai.push(p.had.min, p.had.max);
    const ts = skala(Math.min(...nilai), Math.max(...nilai)), y0 = ts[0], y1 = ts[ts.length - 1];
    const ms = titik.map((t) => Date.parse(t.tarikh)), x0 = ms[0], x1 = ms[ms.length - 1];
    const X = (i) => L + (x1 === x0 ? pw / 2 : ((ms[i] - x0) / (x1 - x0)) * pw), Y = (v) => T + ph - ((v - y0) / (y1 - y0)) * ph;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'vc-svg', role: 'img', 'aria-label': `${p.nama}: ${titik.length} checklist dari ${formatDate(titik[0].tarikh)} hingga ${formatDate(titik.at(-1).tarikh)}. Nilai penuh dalam jadual di bawah.` });
    ts.forEach((v, i) => { s.append(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: i ? 'vc-grid' : 'vc-axis' }), svg('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'vc-tick' }, String(v))); });
    if (p.had) [p.had.min, p.had.max].forEach((v) => s.append(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), class: 'ck-had' })));
    let akhir = -99;
    titik.forEach((t, i) => { if (X(i) - akhir >= 62 && (i === titik.length - 1 || X(titik.length - 1) - X(i) >= 62 || i === 0)) { akhir = X(i); s.append(svg('text', { x: Math.min(Math.max(X(i), L + 14), W - R - 14), y: H - 8, 'text-anchor': 'middle', class: 'vc-tick' }, formatDate(t.tarikh).slice(0, 5))); } });
    const sorot = svg('line', { y1: T, y2: T + ph, class: 'vc-axis', visibility: 'hidden' });
    s.append(sorot);
    p.siri.forEach((si, n) => {
      let path = '', sambung = false;
      titik.forEach((t, i) => { const v = t.nilai[si.key]; if (v === undefined) { sambung = false; return; } path += `${sambung ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)} `; sambung = true; });
      s.append(svg('path', { d: path, fill: 'none', stroke: WARNA[n], 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      titik.forEach((t, i) => { const v = t.nilai[si.key]; if (v !== undefined) s.append(svg('circle', { cx: X(i), cy: Y(v), r: 4, fill: WARNA[n], stroke: '#fff', 'stroke-width': 2, class: 'vc-dot', 'data-siri': n })); });
    });
    // Jalur sentuh setiap checklist (lebih besar dari titik): tuding = petua, tekan = buka rekod
    titik.forEach((t, i) => {
      const a = i ? (X(i - 1) + X(i)) / 2 : L - 8, b = i < titik.length - 1 ? (X(i) + X(i + 1)) / 2 : W - R + 8;
      const z = svg('a', { href: '#/rekod/' + t.checklist_id, 'aria-label': 'Buka rekod ' + formatDate(t.tarikh) }, svg('rect', { x: a, y: T, width: Math.max(b - a, 1), height: ph, fill: 'transparent' }));
      const tunjuk = () => {
        sorot.setAttribute('x1', X(i)); sorot.setAttribute('x2', X(i)); sorot.setAttribute('visibility', 'visible');
        clear(petua).append(el('strong', null, formatDate(t.tarikh)), ...p.siri.map((si, n) => el('div', null, el('span', { class: 'sw', style: 'background:' + WARNA[n] }), `${si.nama}: `, el('b', null, t.nilai[si.key] === undefined ? 'tak diambil' : `${t.nilai[si.key]} ${p.unit}`))));
        petua.hidden = false;
        petua.style.left = Math.max(X(i) + 194 < W ? X(i) + 12 : X(i) - 192, 0) + 'px';
      };
      const sorok = () => { petua.hidden = true; sorot.setAttribute('visibility', 'hidden'); };
      z.addEventListener('pointerenter', tunjuk); z.addEventListener('focus', tunjuk); z.addEventListener('pointerleave', sorok); z.addEventListener('blur', sorok);
      s.append(z);
    });
    clear(bekas).append(s, petua);
  };
  let w = 0;
  new ResizeObserver((e) => { const n = Math.floor(e[0].contentRect.width); if (n && n !== w) { w = n; lukis(n); } }).observe(bekas);
  return bekas;
}
