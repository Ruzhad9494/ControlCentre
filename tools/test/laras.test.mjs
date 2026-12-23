// Laras gambar Senarai Kerja (gerak, zum, potong, palang IC): kiraan tulen, tiada DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FR_W_MM, WM_MAX, getParams, layoutFrame, defaultBars, duplicateBar, pan, zoomTo, cropResize, applyCrop, remember, inkBox,
} from '../../apps/compliance-track/web/laras.js';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m || ''} ${a} != ${b}`);

test('Lalai: gambar muat penuh (contain) dan di tengah, melintang dan menegak', () => {
  const wide = layoutFrame(getParams(null, [4000, 500]));
  near(wide.w, 1); near(wide.h, 500 / 4000); near(wide.x, 0); near(wide.y + wide.h / 2, wide.frameH / 2);
  const tall = layoutFrame(getParams(null, [1000, 2000]));
  near(tall.h, 64 / FR_W_MM); near(tall.w, tall.h / 2); near(tall.x + tall.w / 2, 0.5);
});

test('Potong: nisbah ikut kotak potongan, zum dan kedudukan kembali ke asal', () => {
  const p = getParams(null, [2000, 1000]);
  zoomTo(p, 3); pan(p, 0.2, -0.1);
  applyCrop(p, { x: 0.25, y: 0.1, w: 0.25, h: 0.5 });
  assert.deepEqual([p.z, p.px, p.py], [1, 0, 0]);
  const L = layoutFrame(p);
  near(L.w / L.h, 1); near(L.h, L.frameH);
});

test('Pemegang potong kekal dalam gambar dan tak boleh jadi terlalu kecil', () => {
  const r0 = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
  assert.deepEqual(cropResize('move', 9, -9, r0), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  const se = cropResize('se', 9, 9, r0); near(se.x + se.w, 1); near(se.y + se.h, 1); near(se.x, 0.2);
  const nw = cropResize('nw', 9, 9, r0); near(nw.w, 0.05); near(nw.h, 0.05); near(nw.x + nw.w, 0.7);
  const n = cropResize('n', 0.3, 0.1, r0); near(n.x, 0.2); near(n.w, 0.5); near(n.y, 0.3);
});

test('Simpanan: nilai rosak dibetulkan; fail diganti (saiz lain) = laras lama dibuang', () => {
  const nat = [800, 600];
  const p = getParams({ n: nat, c: { x: 5, y: 'x', w: 0.5, h: -1 }, z: 99, px: NaN, h: 500 }, nat);
  assert.deepEqual([p.c.x, p.c.y, p.c.w, p.c.h, p.z, p.px, p.h], [0.5, 0, 0.5, 0.05, 8, 0, 130]);
  assert.equal(getParams({ n: [800, 601], z: 2 }, nat).z, 1);
  assert.equal(getParams({ n: nat, z: 2 }, nat).z, 2);
});

test('Palang IC: satu setiap sisi, gaya disamakan dipakai, had bilangan, duplikat kekal dalam bingkai', () => {
  const p = getParams(null, [2060, 600], { ic: true });
  assert.equal(p.wm.on, true);
  assert.equal(p.wm.bars, null);
  const bars = defaultBars(p, [0.25, 0.75]);
  assert.deepEqual(bars.map((b) => [b.y, b.s, b.r, b.o]), [[0.5, 2.2, -12, 0.85], [0.5, 2.2, -12, 0.85]]);
  assert.ok(bars[0].x < 0.5 && bars[1].x > 0.5);
  assert.deepEqual(defaultBars(p, [0.5], { s: 5, r: 0, o: 0.4 }).map((b) => [b.s, b.r, b.o]), [[5, 0, 0.4]]);
  assert.equal(getParams(null, [10, 10], { ic: true, gaya: { on: false } }).wm.on, false);
  assert.equal(getParams({ n: [10, 10], wm: { on: true, bars: Array(20).fill({}) } }, [10, 10], { ic: true }).wm.bars.length, WM_MAX);
  const d = duplicateBar({ x: 0.95, y: 0.9, s: 3, r: 10, o: 1 });
  assert.ok(d.x < 0.95 && d.y < 0.9 && d.r === 10);
});

test('Ingatan pelayar: yang terkini kekal, yang paling lama dibuang selepas 500', () => {
  const m = {};
  for (let i = 0; i < 505; i++) remember(m, 'k' + i, i);
  assert.equal(Object.keys(m).length, 500);
  assert.ok(!('k0' in m) && m.k504 === 504);
});

test('Margin putih PDF dibuang; halaman kosong atau penuh tidak diubah', () => {
  const px = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  assert.equal(inkBox(px, 100, 100), null);
  for (let y = 20; y < 40; y++) for (let x = 10; x < 60; x++) px[(y * 100 + x) * 4] = 0;
  assert.deepEqual(inkBox(px, 100, 100), { x: 0.08, y: 0.18, w: 0.54, h: 0.24 });
  assert.equal(inkBox(new Uint8ClampedArray(100 * 100 * 4), 100, 100), null);
});
