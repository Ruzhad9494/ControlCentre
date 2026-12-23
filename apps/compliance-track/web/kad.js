// kad.js - kesan bucu kad / dokumen dalam gambar dan luruskan (buang latar belakang). Tiada DOM, tiada import: diuji dalam Node.
// Kad pengenalan dan sijil ialah segi empat, jadi latar (meja, tangan, lantai) dibuang dengan memotong tepat pada 4 bucu dan
// meluruskan perspektif. Semua dikira dalam pelayar: gambar IC tak dihantar ke mana-mana servis luar.
// Bucu q = [[x, y] x 4] pecahan gambar (0-1), ikut susunan hasil: kiri atas, kanan atas, kanan bawah, kiri bawah.
// Susunan itu juga menyimpan putaran: q yang bermula di kanan atas = gambar dipusing.

export const KAD = 85.6 / 53.98;     // nisbah kad ID-1 (MyKad, kad CIDB)
export const PENUH = [[0, 0], [1, 0], [1, 1], [0, 1]];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const isFull = (q) => q.every((p, i) => Math.abs(p[0] - PENUH[i][0]) < 0.004 && Math.abs(p[1] - PENUH[i][1]) < 0.004);

/** Cembung, ikut arah jam, tak terlalu kecil. */
export function validQuad(q) {
  if (!Array.isArray(q) || q.length !== 4 || !q.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))) return false;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 1e-5) return false;
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area / 2 > 0.002;
}

// ------------------------------------------------------------------ putaran 90 darjah (t = bilangan pusingan ikut jam)
export function turnPoint([x, y], t) {
  let p = [x, y];
  for (let i = 0; i < ((t % 4) + 4) % 4; i++) p = [1 - p[1], p[0]];
  return p;
}
export const turnQuad = (q, t) => q.map((p) => turnPoint(p, t));
/** Pusingan yang menegakkan q (sisi atas mendatar, kiri ke kanan). */
export function turnOf(q, w, h) {
  const dx = (q[1][0] - q[0][0]) * w;
  const dy = (q[1][1] - q[0][1]) * h;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : (dy >= 0 ? 3 : 1);
}

/** Bucu baharu selepas pemegang digerak. h: 0-3 bucu, 'n' 'e' 's' 'w' sisi, 'all' semua. Gerakan yang merosakkan bentuk diabaikan. */
export function dragQuad(q, h, dx, dy) {
  const sisi = { n: [0, 1], e: [1, 2], s: [2, 3], w: [3, 0] }[h];
  let out;
  if (h === 'all') {
    const xs = q.map((p) => p[0]);
    const ys = q.map((p) => p[1]);
    const mx = clamp(dx, -Math.min(...xs), 1 - Math.max(...xs));
    const my = clamp(dy, -Math.min(...ys), 1 - Math.max(...ys));
    out = q.map((p) => [p[0] + mx, p[1] + my]);
  } else {
    const kena = sisi || [h];
    const kx = h === 'n' || h === 's' ? 0 : dx;
    const ky = h === 'e' || h === 'w' ? 0 : dy;
    out = q.map((p, i) => (kena.includes(i) ? [clamp(p[0] + kx, 0, 1), clamp(p[1] + ky, 0, 1)] : p));
  }
  return validQuad(out) ? out : q;
}

// ------------------------------------------------------------------ luruskan
/** Saiz hasil. kad: gambar kad pengenalan (toleransi nisbah lebih besar). bulat = bucu kad dibulatkan (putih). */
export function outSize(q, w, h, { max = 1600, kad = false } = {}) {
  const P = q.map(([x, y]) => [x * w, y * h]);
  let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2]));
  let H = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const r = W / H;
  const tol = kad ? 0.2 : 0.07;
  let bulat = false;
  if (!isFull(q)) {
    if (Math.abs(r / KAD - 1) < tol) { H = W / KAD; bulat = true; } else if (Math.abs(r * KAD - 1) < tol) { W = H / KAD; bulat = true; }
  }
  const k = Math.min(1, max / Math.max(W, H));
  return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)), bulat };
}

/** Homografi: petak unit -> empat titik. */
function homography(P) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = P;
  const dx1 = x1 - x2; const dx2 = x3 - x2; const sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2; const dy2 = y3 - y2; const sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}

/** Lukis kawasan q dari src (RGBA sw x sh) ke dst (RGBA dw x dh), perspektif diluruskan. bulat: bucu kad jadi putih. */
export function warp(src, sw, sh, q, dst, dw, dh, bulat = false) {
  const m = homography(q.map(([x, y]) => [x * (sw - 1), y * (sh - 1)]));
  const R = bulat ? 0.0372 * Math.max(dw, dh) : 0;       // jejari bucu ID-1: 3.18 mm / 85.6 mm
  for (let j = 0, o = 0; j < dh; j++) {
    const v = (j + 0.5) / dh;
    const ey = R ? Math.max(R - j - 0.5, j + 0.5 - (dh - R), 0) : 0;
    for (let i = 0; i < dw; i++, o += 4) {
      const u = (i + 0.5) / dw;
      const z = m[6] * u + m[7] * v + 1;
      const x = clamp((m[0] * u + m[1] * v + m[2]) / z, 0, sw - 1);
      const y = clamp((m[3] * u + m[4] * v + m[5]) / z, 0, sh - 1);
      const x0 = Math.floor(x); const y0 = Math.floor(y);
      const fx = x - x0; const fy = y - y0;
      const a = (y0 * sw + x0) * 4;
      const b = x0 + 1 < sw ? a + 4 : a;
      const down = y0 + 1 < sh ? sw * 4 : 0;
      let putih = 0;
      if (ey > 0) {
        const ex = Math.max(R - i - 0.5, i + 0.5 - (dw - R), 0);
        if (ex > 0) putih = clamp(Math.hypot(ex, ey) - R + 0.5, 0, 1);
      }
      for (let c = 0; c < 3; c++) {
        const t = src[a + c] * (1 - fx) + src[b + c] * fx;
        const d = src[a + down + c] * (1 - fx) + src[b + down + c] * fx;
        const s = t * (1 - fy) + d * fy;
        dst[o + c] = s + (255 - s) * putih;
      }
      dst[o + 3] = 255;
    }
  }
  return dst;
}

// ------------------------------------------------------------------ kesan bucu
const N_GARIS = 26;
const RAD = Math.PI / 180;
const beza = (a, b) => { const d = Math.abs(a - b) % 180; return d > 90 ? 180 - d : d; };

function blur(px, w, h, c) {
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + c];
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const l = x ? 1 : 0; const r = x < w - 1 ? 1 : 0;
      const i = y * w + x;
      b[i] = (a[i - l] + 2 * a[i] + a[i + r]) / 4;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = y ? w : 0; const d = y < h - 1 ? w : 0;
      const i = y * w + x;
      a[i] = (b[i - u] + 2 * b[i] + b[i + d]) / 4;
    }
  }
  return a;
}

/** Garis x cos + y sin = r melalui dua garis. */
function meet(a, b) {
  const det = a.c * b.s - a.s * b.c;
  return Math.abs(det) < 0.2 ? null : [(a.r * b.s - b.r * a.s) / det, (a.c * b.r - b.c * a.r) / det];
}

/**
 * Cari kad / dokumen dalam gambar RGBA (kecilkan ke ~320 px dahulu). Pulang { q, skor } atau null jika tak yakin.
 * Tepi warna -> garis lurus (Hough) -> gabungan 4 garis yang paling disokong tepi, berbeza dengan latar, dan nisbahnya munasabah.
 */
export function detectCard(px, w, h) {
  const n = w * h;
  const ch = [0, 1, 2].map((c) => blur(px, w, h, c));
  const mag = new Float32Array(n);
  const ang = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    for (const a of ch) {
      const gx = a[i - w + 1] + 2 * a[i + 1] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - 1] - a[i + w - 1];
      const gy = a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1];
      const g = Math.hypot(gx, gy);
      if (g > mag[i]) { mag[i] = g; ang[i] = ((Math.atan2(gy, gx) / RAD) + 360) % 180; }
    }
  }
  const sorted = Float32Array.from(mag).sort();
  const T = Math.max(24, sorted[Math.floor(n * 0.8)]);

  // Hough: setiap piksel tepi (nipis) mengundi garis yang serenjang dengan gradiennya
  const D = Math.ceil(Math.hypot(w, h));
  const NR = 2 * D + 1;
  const acc = new Float32Array(180 * NR);
  const cos = Array.from({ length: 180 }, (_, t) => Math.cos(t * RAD));
  const sin = Array.from({ length: 180 }, (_, t) => Math.sin(t * RAD));
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const g = mag[i];
    if (g < T) continue;
    const t0 = Math.round(ang[i]) % 180;
    const ox = Math.round(cos[t0]); const oy = Math.round(sin[t0]);
    if (mag[i + oy * w + ox] > g || mag[i - oy * w - ox] > g) continue;
    const berat = Math.min(g, 3 * T) / T;
    for (let k = -7; k <= 7; k++) {
      const t = (t0 + k + 180) % 180;
      acc[t * NR + Math.round(x * cos[t] + y * sin[t]) + D] += berat;
    }
  }
  const min = Math.min(w, h);
  const cand = [];
  for (let i = 0; i < acc.length; i++) if (acc[i] > min * 0.12) cand.push(i);
  cand.sort((a, b) => acc[b] - acc[a]);
  const lines = [];
  for (const i of cand) {
    const t = Math.floor(i / NR);
    const r = (i % NR) - D;
    const c = cos[t]; const s = sin[t];
    // Garis hampir sama (dibanding di tengah gambar): simpan yang paling kuat sahaja
    const mid = r - (w / 2) * c - (h / 2) * s;
    if (lines.some((l) => beza(l.t, t) < 5 && Math.abs(Math.abs(l.mid) - Math.abs(mid)) < 4 && (l.mid * mid * (l.c * c + l.s * s) >= 0))) continue;
    lines.push({ t, r, c, s, mid });
    if (lines.length >= N_GARIS) break;
  }
  // Kad yang melekat / terpotong di tepi gambar: tepi gambar juga calon sisi
  lines.push({ t: 0, r: 0, c: 1, s: 0, tepi: true }, { t: 0, r: w - 1, c: 1, s: 0, tepi: true }, { t: 90, r: 0, c: 0, s: 1, tepi: true }, { t: 90, r: h - 1, c: 0, s: 1, tepi: true });

  const hit = (x, y, l) => {
    for (let k = -1; k <= 1; k++) {
      const xi = Math.round(x + k * l.c); const yi = Math.round(y + k * l.s);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue;
      const i = yi * w + xi;
      if (mag[i] >= T && beza(ang[i], l.t) < 22) return 1;
    }
    return 0;
  };
  const support = (a, b, l) => {
    if (l.tepi) return 0.5;
    const m = Math.max(12, Math.min(40, Math.round(dist(a, b) / 4)));
    let s = 0;
    for (let k = 0; k < m; k++) { const f = 0.07 + (0.86 * (k + 0.5)) / m; s += hit(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, l); }
    return s / m;
  };
  const pairs = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i]; const b = lines[j];
    if (beza(a.t, b.t) > 25) continue;
    let mean = (a.t + b.t) / 2;
    if (Math.abs(a.t - b.t) > 90) mean = (mean + 90) % 180;
    pairs.push({ a, b, mean });
  }
  const out = [];
  const tol = 0.03 * Math.max(w, h);
  for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
    const A = pairs[i]; const B = pairs[j];
    if (beza(A.mean, B.mean) < 62) continue;
    if ([A.a, A.b, B.a, B.b].filter((l) => l.tepi).length > 2) continue;
    const c = [[A.a, B.a], [A.a, B.b], [A.b, B.b], [A.b, B.a]].map(([l, m]) => meet(l, m));
    if (c.some((p) => !p || p[0] < -tol || p[1] < -tol || p[0] > w + tol || p[1] > h + tol)) continue;
    const sides = [A.a, B.b, A.b, B.a];
    const len = [0, 1, 2, 3].map((k) => dist(c[k], c[(k + 1) % 4]));
    if (Math.min(...len) < min * 0.18) continue;
    let area = 0;
    for (let k = 0; k < 4; k++) { const p = c[k]; const r = c[(k + 1) % 4]; area += p[0] * r[1] - r[0] * p[1]; }
    area = Math.abs(area) / 2 / n;
    if (area < 0.08 || area > 0.97) continue;
    if (Math.max(len[0] / len[2], len[2] / len[0], len[1] / len[3], len[3] / len[1]) > 1.5) continue;
    const sup = sides.map((l, k) => support(c[k], c[(k + 1) % 4], l));
    const lo = Math.min(...sup);
    if (lo < 0.35) continue;
    const s4 = (sup[0] + sup[1] + sup[2] + sup[3]) / 4;
    const r = (len[0] + len[2]) / (len[1] + len[3]);
    const nisbah = Math.max(r, 1 / r);
    const dekat = Math.min(Math.abs(nisbah / KAD - 1), Math.abs(nisbah / Math.SQRT2 - 1) + 0.03);
    out.push({ c, sides, s4, skor: s4 * (0.5 + 0.5 * lo) * area ** 0.3 * (dekat < 0.08 ? 1 : dekat < 0.2 ? 0.88 : 0.68) });
  }
  if (!out.length) return null;
  out.sort((a, b) => b.skor - a.skor);

  // Dalam vs luar mesti berbeza warna pada setiap sisi (garis kayu / jubin: warna kiri kanan sama)
  const warna = (x, y) => { const i = clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1); return [ch[0][i], ch[1][i], ch[2][i]]; };
  for (const o of out.slice(0, 160)) {
    const cx = (o.c[0][0] + o.c[1][0] + o.c[2][0] + o.c[3][0]) / 4;
    const cy = (o.c[0][1] + o.c[1][1] + o.c[2][1] + o.c[3][1]) / 4;
    const kon = [];
    o.sides.forEach((l, k) => {
      if (l.tepi) return;
      const a = o.c[k]; const b = o.c[(k + 1) % 4];
      const arah = cx * l.c + cy * l.s > l.r ? 1 : -1;
      let sum = 0;
      for (let m = 0; m < 12; m++) {
        const f = 0.1 + (0.8 * m) / 11;
        const x = a[0] + (b[0] - a[0]) * f; const y = a[1] + (b[1] - a[1]) * f;
        const d = 4 * arah;
        const p = warna(x + l.c * d, y + l.s * d); const q = warna(x - l.c * d, y - l.s * d);
        sum += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      }
      kon.push(sum / 12);
    });
    const lemah = kon.length ? Math.min(...kon) : 0;
    o.akhir = o.skor * (0.35 + 0.65 * clamp(lemah / 45, 0, 1));
  }
  const best = out.slice(0, 160).sort((a, b) => b.akhir - a.akhir)[0];
  if (best.s4 < 0.6 || best.akhir < 0.3) return null;

  // Kemaskan setiap sisi pada piksel tepi berhampiran (kuasa dua terkecil), kemudian kira semula bucu
  const halus = best.sides.map((l, k) => {
    if (l.tepi) return l;
    const a = best.c[k]; const b = best.c[(k + 1) % 4];
    const pts = [];
    const m = Math.round(dist(a, b));
    for (let i = 0; i < m; i++) {
      const f = 0.07 + (0.86 * i) / m;
      const x = a[0] + (b[0] - a[0]) * f; const y = a[1] + (b[1] - a[1]) * f;
      let sw = 0; let sd = 0;
      for (let d = -3; d <= 3; d++) {
        const xi = Math.round(x + d * l.c); const yi = Math.round(y + d * l.s);
        if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue;
        const g = mag[yi * w + xi];
        if (g < T || beza(ang[yi * w + xi], l.t) > 22) continue;
        sw += g; sd += g * ((xi - x) * l.c + (yi - y) * l.s);
      }
      if (sw) pts.push([(f - 0.5) * 2, sd / sw]);
    }
    if (pts.length < 8) return l;
    let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
    pts.forEach(([u, d]) => { sx += u; sy += d; sxx += u * u; sxy += u * d; });
    const det = pts.length * sxx - sx * sx;
    if (Math.abs(det) < 1e-6) return l;
    const k1 = (pts.length * sxy - sx * sy) / det;
    const k0 = (sy - k1 * sx) / pts.length;
    const A = [a[0] + (k0 - k1) * l.c, a[1] + (k0 - k1) * l.s];
    const B = [b[0] + (k0 + k1) * l.c, b[1] + (k0 + k1) * l.s];
    const L = dist(A, B);
    let c = -(B[1] - A[1]) / L; let s = (B[0] - A[0]) / L;
    if (c * l.c + s * l.s < 0) { c = -c; s = -s; }
    return { c, s, r: A[0] * c + A[1] * s };
  });
  let c = [0, 1, 2, 3].map((k) => meet(halus[(k + 3) % 4], halus[k]) || best.c[k]);
  // Ikut arah jam, bermula di bucu paling hampir kiri atas
  if ((c[1][0] - c[0][0]) * (c[2][1] - c[1][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[1][0]) < 0) c = [c[0], c[3], c[2], c[1]];
  const i0 = c.reduce((m, p, i) => (p[0] / w + p[1] / h < c[m][0] / w + c[m][1] / h ? i : m), 0);
  c = [...c.slice(i0), ...c.slice(0, i0)];
  if (Math.abs(c[1][1] - c[0][1]) > Math.abs(c[1][0] - c[0][0])) c = [...c.slice(3), ...c.slice(0, 3)];
  // Sedikit ke dalam supaya tiada garis latar tertinggal di tepi
  const mx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4;
  const my = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
  const q = c.map(([x, y]) => [clamp((x + (mx - x) * 0.008) / (w - 1), 0, 1), clamp((y + (my - y) * 0.008) / (h - 1), 0, 1)]);
  return validQuad(q) ? { q, skor: best.akhir } : null;
}
