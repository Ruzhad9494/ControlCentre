// Kesan bucu kad, luruskan dan buang latar (kad.js). Gambar dijana di sini; tiada kad sebenar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KAD, PENUH, detectCard, dragQuad, isFull, outSize, turnOf, turnPoint, turnQuad, validQuad, warp } from '../../apps/compliance-track/web/kad.js';

const W = 320;
const H = 240;
const inside = (q, x, y) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });
/** Meja kayu berjalur + kad biru muda dengan kotak gambar gelap di dalam. */
function scene(q) {
  const P = q.map(([x, y]) => [x * W, y * H]);
  const foto = [[0.62, 0.3], [0.9, 0.3], [0.9, 0.85], [0.62, 0.85]].map(([u, v]) => [0, 1].map((k) => (1 - v) * ((1 - u) * P[0][k] + u * P[1][k]) + v * ((1 - u) * P[3][k] + u * P[2][k])));
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = Math.sin(y / 3 + 2 * Math.sin(x / 60)) * 10 + ((x * 7919 + y * 104729) % 13);
    const c = inside(foto, x, y) ? [60, 55, 62] : inside(P, x, y) ? [178, 214, 236] : [150 + g, 72 + g, 30];
    px.set([...c, 255], (y * W + x) * 4);
  }
  return px;
}
const jauh = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));

test('Kad atas meja dikesan pada bucu luar (bukan kotak gambar di dalam), termasuk senget dan hampir penuh', () => {
  for (const q of [
    [[0.1, 0.15], [0.8, 0.15], [0.8, 0.74], [0.1, 0.74]],
    [[0.2, 0.12], [0.86, 0.25], [0.79, 0.85], [0.13, 0.7]],
    [[0.02, 0.06], [0.98, 0.07], [0.97, 0.9], [0.03, 0.91]],
  ]) {
    const r = detectCard(scene(q), W, H);
    assert.ok(r, 'tidak dikesan');
    assert.ok(jauh(r.q, q) < 0.025, JSON.stringify(r.q));
  }
});

test('Gambar kosong: tiada kad diteka', () => {
  assert.equal(detectCard(new Uint8ClampedArray(W * H * 4).fill(200), W, H), null);
});

test('Luruskan: latar hilang, bucu bulat jadi putih, nisbah kad tepat', () => {
  const q = [[0.2, 0.12], [0.86, 0.25], [0.79, 0.85], [0.13, 0.7]];
  const o = outSize(q, W, H, { max: 200, kad: true });
  assert.equal(o.bulat, true);
  assert.ok(Math.abs(o.w / o.h - KAD) < 0.02);
  const d = warp(scene(q), W, H, q, new Uint8ClampedArray(o.w * o.h * 4), o.w, o.h, true);
  const at = (x, y) => [...d.slice((y * o.w + x) * 4, (y * o.w + x) * 4 + 3)];
  assert.deepEqual(at(0, 0), [255, 255, 255]);
  assert.deepEqual(at(o.w - 1, o.h - 1), [255, 255, 255]);
  let kayu = 0;
  for (let y = 3; y < o.h - 3; y++) for (let x = 3; x < o.w - 3; x++) { const [r, , b] = at(x, y); if (r > b + 60) kayu++; }
  assert.equal(kayu, 0, 'masih ada latar meja');
});

test('Saiz hasil: sijil A4 kekal nisbah sendiri tanpa bucu bulat; gambar penuh tak dibulatkan', () => {
  const a4 = outSize([[0.1, 0.1], [0.8, 0.1], [0.8, 0.8], [0.1, 0.8]], 1414, 1000, { max: 5000 });
  assert.deepEqual([a4.w, a4.h, a4.bulat], [990, 700, false]);
  assert.equal(outSize(PENUH, 1586, 1000, { kad: true }).bulat, false);
  assert.deepEqual([outSize(PENUH, 4000, 2000).w, outSize(PENUH, 4000, 2000).h], [1600, 800]);
});

test('Putaran: pergi balik sama, dan turnOf menegakkan semula potongan', () => {
  const q = [[0.1, 0.2], [0.7, 0.2], [0.7, 0.6], [0.1, 0.6]];
  for (let t = 0; t < 4; t++) {
    assert.ok(turnPoint(turnPoint([0.1, 0.2], t), 4 - t).every((v, i) => Math.abs(v - [0.1, 0.2][i]) < 1e-12));
    const sumber = turnQuad(q, 4 - t);        // q pada paparan yang dipusing t -> koordinat sumber
    assert.equal(turnOf(sumber, 1000, 1000), t);
    assert.ok(validQuad(sumber));
  }
});

test('Seret: bucu, sisi dan semua kekal dalam gambar; bentuk bersilang ditolak', () => {
  const q = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]];
  assert.deepEqual(dragQuad(q, 0, -9, -9)[0], [0, 0]);
  assert.deepEqual(dragQuad(q, 'n', 0.3, -0.1).slice(0, 2), [[0.2, 0.1], [0.8, 0.1]]);
  assert.equal(dragQuad(q, 0, 0.7, 0.7), q);
  assert.ok(jauh(dragQuad(q, 'all', 5, -5), [[0.4, 0], [1, 0], [1, 0.6], [0.4, 0.6]]) < 1e-9);
  assert.equal(isFull(PENUH), true);
  assert.equal(isFull(q), false);
  assert.equal(validQuad([[0, 0], [1, 0], [0, 1], [1, 1]]), false);
  assert.equal(validQuad([[0, 0], [2, 0], [1, 1], [0, 1]]), false);
});
