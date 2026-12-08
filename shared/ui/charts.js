// shared/ui/charts.js - carta SVG kecil untuk papan pemuka semua modul (AMS, ClaimPro, ...), satu rupa.
// Tiada pustaka luar (patuh CSP). Setiap carta: tajuk, aria-label ringkasan, tooltip <title> pada setiap tanda,
// dan nilai ditulis sebagai teks (bukan bergantung pada warna sahaja).
// Warna status ikut panduan dataviz: baik / amaran / serius / kritikal / neutral; satu hue untuk bar disusun.
import { el } from '/shared/lib/escape.js';

export const C = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d', neutral: '#94a3b8', blue: '#0B4FE6', blueSoft: '#9DB9F5' };

const SVG_NS = 'http://www.w3.org/2000/svg';
export const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  kids.forEach((k) => { if (k !== null && k !== undefined) n.append(k); });
  return n;
};

const plain = (n) => String(n);

/** Kad KPI. tone: '' | good | warn | bad | info. href pilihan (kad jadi pautan). */
export function kpi(label, value, { tone = '', href, sub } = {}) {
  const inner = [el('div', { class: 'label' }, label), el('div', { class: 'v num' }, String(value)), sub ? el('div', { class: 'sub' }, sub) : null].filter(Boolean);
  return href ? el('a', { class: 'vc-kpi ' + tone, href }, inner) : el('div', { class: 'vc-kpi ' + tone }, inner);
}
export const kpiRow = (...cards) => el('div', { class: 'vc-kpis' }, cards.filter(Boolean));

/**
 * Donut: segmen dengan jarak 2px, jumlah di tengah, legenda (label + nilai + %), hover menyerlah segmen.
 * segs: [{ label, n, color, href? }]. fmt: format nilai (contoh RM). centreValue: teks tengah (lalai jumlah).
 */
export function donut({ title, segs, centre, fmt = plain, centreValue, action }) {
  const total = segs.reduce((n, s) => n + s.n, 0);
  const R = 74, W = 22, CIRC = 2 * Math.PI * R;
  const g = svg('g', { transform: 'rotate(-90 100 100)' });
  g.append(svg('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#E6EDF7', 'stroke-width': W }));
  const live = segs.filter((s) => s.n > 0);
  const gap = live.length > 1 ? 2 : 0;
  let off = 0;
  const arcs = new Map();
  for (const s of live) {
    const len = (s.n / total) * CIRC;
    const c = svg('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: s.color, 'stroke-width': W, 'stroke-dasharray': `${Math.max(len - gap, 0.5)} ${CIRC}`, 'stroke-dashoffset': String(-off), class: 'vc-arc' });
    c.append(svg('title', {}, `${s.label}: ${fmt(s.n)} (${Math.round((s.n / total) * 100)}%)`));
    g.append(c);
    arcs.set(s.label, c);
    off += len;
  }
  const big = centreValue !== undefined ? String(centreValue) : fmt(total);
  const chart = svg('svg', { viewBox: '0 0 200 200', class: 'vc-donut', role: 'img', 'aria-label': `${title}: ` + segs.map((s) => `${s.label} ${fmt(s.n)}`).join(', ') },
    g, svg('text', { x: 100, y: 98, 'text-anchor': 'middle', class: 'vc-donut-v' + (big.length > 7 ? ' sm' : '') }, big),
    svg('text', { x: 100, y: 120, 'text-anchor': 'middle', class: 'vc-donut-l' }, centre || ''));
  const legend = el('ul', { class: 'vc-legend' }, segs.map((s) => {
    const pct = total ? Math.round((s.n / total) * 100) : 0;
    const inner = [el('span', { class: 'sw', style: `background:${s.color}` }), el('span', { class: 'lbl' }, s.label), el('span', { class: 'n num' }, fmt(s.n)), el('span', { class: 'p num' }, pct + '%')];
    const item = s.href ? el('a', { href: s.href }, inner) : el('span', null, inner);
    const li = el('li', null, item);
    const arc = arcs.get(s.label);
    if (arc) {
      li.addEventListener('mouseenter', () => arc.classList.add('hl'));
      li.addEventListener('mouseleave', () => arc.classList.remove('hl'));
    }
    return li;
  }));
  return card(title, el('div', { class: 'vc-donut-wrap' }, chart, legend), action);
}

/** Bar mendatar disusun (satu hue). rows: [{ label, n, href?, sub? }]. */
export function rankBars({ title, rows, fmt = plain, max = 10, empty = 'Tiada data.', action, more }) {
  const list = rows.slice(0, max);
  const top = list.reduce((m, r) => Math.max(m, r.n), 0) || 1;
  const body = list.length
    ? el('ul', { class: 'vc-bars' }, list.map((r, i) => {
      const inner = [
        el('span', { class: 'lbl', title: r.label }, el('span', { class: 'rk num' }, String(i + 1)), r.label, r.sub ? el('span', { class: 'caption' }, ' · ' + r.sub) : null),
        el('span', { class: 'bar', title: `${r.label}: ${fmt(r.n)}` }, el('span', { style: `width:${Math.max(2, Math.round((r.n / top) * 100))}%` })),
        el('span', { class: 'n num' }, fmt(r.n))];
      return el('li', null, r.href ? el('a', { href: r.href }, inner) : el('div', null, inner));
    }))
    : el('p', { class: 'muted', style: 'margin:0' }, empty);
  return card(title, body, action, more);
}

/** Lajur menegak (kategori). rows: [{ label, n }]. Nilai ditulis atas setiap lajur; label penuh dalam tooltip. */
export function columns({ title, rows, fmt = plain, short = fmt, empty = 'Tiada data.', action }) {
  if (!rows.length) return card(title, el('p', { class: 'muted', style: 'margin:0' }, empty), action);
  return card(title, fit((W) => columnsSvg(W, { title, rows, fmt, short })), action);
}

function columnsSvg(W, { title, rows, fmt, short }) {
  const H = 240, padL = 8, padR = 8, padT = 22, padB = 46;
  const top = rows.reduce((m, r) => Math.max(m, r.n), 0) || 1;
  const slot = (W - padL - padR) / rows.length;
  const bw = Math.min(56, slot * 0.62);
  const ph = H - padT - padB;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'vc-svg', role: 'img', 'aria-label': `${title}: ` + rows.map((r) => `${r.label} ${fmt(r.n)}`).join(', ') });
  const maxChars = Math.max(6, Math.floor(slot / 6.2));
  s.append(svg('line', { x1: padL, x2: W - padR, y1: padT + ph, y2: padT + ph, class: 'vc-axis' }));
  rows.forEach((r, i) => {
    const h = Math.max(2, (r.n / top) * ph);
    const x = padL + i * slot + (slot - bw) / 2;
    const y = padT + ph - h;
    const g = svg('g', { class: 'vc-col' });
    g.append(svg('title', {}, `${r.label}: ${fmt(r.n)}`));
    g.append(svg('path', { d: roundTop(x, y, bw, h, 6), fill: C.blue }));
    g.append(svg('text', { x: x + bw / 2, y: y - 6, 'text-anchor': 'middle', class: 'vc-val' }, short(r.n)));
    const lbl = r.label.length > maxChars ? r.label.slice(0, maxChars - 1) + '…' : r.label;
    g.append(svg('text', { x: x + bw / 2, y: padT + ph + 18, 'text-anchor': 'middle', class: 'vc-tick' }, lbl));
    s.append(g);
  });
  return s;
}

/**
 * Lukis SVG ikut lebar sebenar bekas (teks kekal saiz piksel sebenar, tak diregang), dan lukis semula bila
 * lebar berubah (putar telefon / ubah saiz tetingkap). build(W) -> <svg>.
 */
function fit(build) {
  const box = el('div', { class: 'vc-fit' });
  let lastW = 0;
  const draw = () => {
    const W = Math.max(280, Math.floor(box.clientWidth || 0));
    if (!box.clientWidth || Math.abs(W - lastW) < 8) return;
    lastW = W;
    while (box.firstChild) box.removeChild(box.firstChild);
    box.append(build(W));
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(draw).observe(box);
  else requestAnimationFrame(draw);
  return box;
}

function roundTop(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/**
 * Garis masa (kawasan + garis). labels: ['Jan 26', ...]; series: [{ name, values: [], color, area? }].
 * Gridline mendatar halus, titik pada setiap nilai dengan tooltip, legenda bila > 1 siri.
 */
export function timeline({ title, labels, series, fmt = plain, short = fmt, empty = 'Tiada data dalam julat ini.', action }) {
  const all = series.flatMap((s) => s.values);
  if (!labels.length || !all.some((v) => v > 0)) return card(title, el('p', { class: 'muted', style: 'margin:0' }, empty), action);
  const legend = series.length > 1
    ? el('div', { class: 'vc-key' }, series.map((se) => el('span', null, el('span', { class: 'sw', style: `background:${se.color}` }), se.name)))
    : null;
  return card(title, fit((W) => timelineSvg(W, { title, labels, series, fmt, short, all })), action, legend);
}

function timelineSvg(W, { title, labels, series, fmt, short, all }) {
  const H = W < 520 ? 210 : 260, padL = 58, padR = 16, padT = 14, padB = 30;
  const top = niceMax(Math.max(...all));
  const pw = W - padL - padR, ph = H - padT - padB;
  const X = (i) => padL + (labels.length === 1 ? pw / 2 : (i / (labels.length - 1)) * pw);
  const Y = (v) => padT + ph - (v / top) * ph;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'vc-svg', role: 'img', 'aria-label': `${title}: ` + series.map((se) => se.name + ' ' + labels.map((l, i) => `${l} ${fmt(se.values[i] || 0)}`).join(', ')).join('; ') });
  for (let k = 0; k <= 4; k++) {
    const v = (top / 4) * k;
    s.append(svg('line', { x1: padL, x2: W - padR, y1: Y(v), y2: Y(v), class: k ? 'vc-grid' : 'vc-axis' }));
    s.append(svg('text', { x: padL - 8, y: Y(v) + 4, 'text-anchor': 'end', class: 'vc-tick' }, short(v)));
  }
  const step = Math.ceil(labels.length / Math.max(2, Math.floor(pw / 56)));
  labels.forEach((l, i) => { if (i % step === 0 || i === labels.length - 1) s.append(svg('text', { x: X(i), y: H - 8, 'text-anchor': 'middle', class: 'vc-tick' }, l)); });
  series.forEach((se) => {
    const pts = se.values.map((v, i) => [X(i), Y(v || 0)]);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    if (se.area) s.append(svg('path', { d: `${line} L${pts.at(-1)[0].toFixed(1)},${Y(0)} L${pts[0][0].toFixed(1)},${Y(0)} Z`, fill: se.color, 'fill-opacity': '0.12' }));
    s.append(svg('path', { d: line, fill: 'none', stroke: se.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    pts.forEach((p, i) => {
      const dot = svg('circle', { cx: p[0], cy: p[1], r: 4, fill: '#fff', stroke: se.color, 'stroke-width': 2, class: 'vc-dot' });
      dot.append(svg('title', {}, `${se.name}, ${labels[i]}: ${fmt(se.values[i] || 0)}`));
      s.append(dot);
    });
  });
  return s;
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v);
  return m * p;
}

function card(title, body, action, extra) {
  return el('section', { class: 'card stack vc-card' },
    action ? el('div', { class: 'row-between' }, el('h3', null, title), action) : el('h3', null, title),
    body, extra || null);
}

/** RM ringkas untuk paksi/label: RM 1.2k, RM 15k, RM 1.3j. */
export function rmShort(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return 'RM ' + (n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'j';
  if (a >= 1e3) return 'RM ' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return 'RM ' + Math.round(n);
}
