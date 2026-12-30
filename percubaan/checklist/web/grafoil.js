// grafoil.js - graf conservator (oil temperature lawan oil level) ikut plat pada borang, dengan bacaan ditanda terus.
// Garis putus dari suhu naik ke titik, kemudian ke skala oil level. Dipakai dalam borang (langsung semasa menaip) dan butiran rekod.
import { el } from '/shared/lib/escape.js';
import { jalurOil } from './rules.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, a, ...anak) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); n.append(...anak); return n; };
export const T_MIN = -40, T_MAX = 100, L_MAX = 10;
const nom = (v) => typeof v === 'number' && Number.isFinite(v);
/** Titik hanya ditanda jika muat pada skala plat, supaya tanda tak pernah menipu. */
export const dalamGraf = (T, L) => nom(T) && nom(L) && T >= T_MIN && T <= T_MAX && L >= 0 && L <= L_MAX;

/** titik: [{ label, suhu, level }], maksimum dua (biru bulat, jingga petak). */
export function grafOil(cfg, titik) {
  const W = 340, H = 250, px = 28, py = 20, pw = W - px - 14, ph = H - py - 38;
  const X = (t) => px + ((t - T_MIN) / (T_MAX - T_MIN)) * pw, Y = (v) => py + ph - (v / L_MAX) * ph;
  const had = (v) => Math.min(L_MAX, Math.max(0, v));
  const ada = titik.filter((t) => dalamGraf(t.suhu, t.level));
  const g = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ck-oil', role: 'img', 'aria-label': 'Graf oil temperature dan oil level. ' + (ada.length ? ada.map((t) => `${t.label}: ${t.suhu} °C, oil level ${t.level}`).join('; ') : 'Belum ada titik') });
  const suhu = []; for (let t = T_MIN; t <= T_MAX; t += 1) suhu.push(t);
  if (jalurOil(cfg, 0)) {
    const o = cfg.had.oil_level, pada = (c, t) => c + o.kecerunan * t;
    const garis = (c) => suhu.filter((t) => pada(c, t) >= 0 && pada(c, t) <= L_MAX).map((t) => `${X(t)},${Y(pada(c, t))}`).join(' ');
    g.append(s('polygon', { class: 'jalur', points: [...suhu.map((t) => `${X(t)},${Y(had(pada(o.atas_pada_0C, t)))}`), ...[...suhu].reverse().map((t) => `${X(t)},${Y(had(pada(o.bawah_pada_0C, t)))}`)].join(' ') }));
    for (const c of [o.bawah_pada_0C, o.atas_pada_0C]) g.append(s('polyline', { class: 'tepi', points: garis(c) }));
    g.append(s('polyline', { class: 'tengah', points: garis((o.bawah_pada_0C + o.atas_pada_0C) / 2) }));
  }
  for (let v = 0; v <= L_MAX; v++) g.append(s('line', { class: 'grid', x1: px, x2: px + pw, y1: Y(v), y2: Y(v) }), ...(v ? [s('text', { x: px - 6, y: Y(v) + 3.5, 'text-anchor': 'end' }, String(v))] : []));
  for (let t = T_MIN; t <= T_MAX; t += 10) g.append(s('line', { class: 'grid', x1: X(t), x2: X(t), y1: py, y2: py + ph }), ...(t % 20 === 0 && t > T_MIN ? [s('text', { x: X(t), y: py + ph + 14, 'text-anchor': 'middle' }, String(t))] : []));
  g.append(s('text', { x: px - 6, y: 11 }, 'Oil level'), s('text', { x: px + pw, y: H - 6, 'text-anchor': 'end' }, 'Temperature (°C)'));
  titik.slice(0, 2).forEach((t, i) => {
    const kelas = i ? 'b' : 'a';
    if (dalamGraf(t.suhu, t.level)) {
      const x = X(t.suhu), y = Y(t.level);
      g.append(s('polyline', { class: 'pandu ' + kelas, points: `${x},${py + ph} ${x},${y} ${px},${y}` }), i ? s('rect', { class: 'titik b', x: x - 5, y: y - 5, width: 10, height: 10 }) : s('circle', { class: 'titik a', cx: x, cy: y, r: 5.5 }));
    } else if (nom(t.suhu) && !nom(t.level) && t.suhu >= T_MIN && t.suhu <= T_MAX) g.append(s('line', { class: 'pandu ' + kelas, x1: X(t.suhu), x2: X(t.suhu), y1: py + ph, y2: py }));
  });
  return g;
}

/** Kad untuk butiran rekod: satu graf bagi setiap dua station, sama seperti PDF. */
export function grafRekod(cfg, data) {
  const semua = cfg.station.map((st) => ({ label: st.label, suhu: data[`stn.${st.id}.tx.temp`]?.v, level: data[`stn.${st.id}.tx.level`]?.v }));
  const out = [];
  for (let i = 0; i < semua.length; i += 2) {
    const dua = semua.slice(i, i + 2);
    out.push(el('figure', { class: 'ck-oilkad' }, grafOil(cfg, dua), el('figcaption', { class: 'caption' }, dua.map((t, n) => el('span', null, el('i', { class: 'ck-kunci ' + (n ? 'b' : 'a') }), `${t.label}: ${nom(t.suhu) ? t.suhu + ' °C' : '-'}, oil level ${nom(t.level) ? t.level : '-'}`)))));
  }
  return out;
}
