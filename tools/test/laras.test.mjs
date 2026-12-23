// Laras gambar Senarai Kerja (gerak, zum, potong, palang IC): kiraan tulen, tiada DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FR_W_MM, FR_SISI_MM, WM_MAX, getParams, layoutFrame, defaultBars, duplicateBar, remember, inkBox,
} from '../../apps/compliance-track/web/laras.js';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m || ''} ${a} != ${b}`);

test('Lalai: gambar muat penuh (contain) dan di tengah, melintang dan menegak', () => {
  const wide = layoutFrame(getParams(null, [4000, 500]));
  near(wide.w, 1); near(wide.h, 500 / 4000); near(wide.x, 0); near(wide.y + wide.h / 2, wide.frameH / 2);
  const tall = layoutFrame(getParams(null, [1000, 2000]));
  near(tall.h, 64 / FR_W_MM); near(tall.w, tall.h / 2); near(tall.x + tall.w / 2, 0.5);
});

test('Simpanan: nilai rosak dibetulkan; fail diganti atau lebar bingkai lain = laras lama dibuang', () => {
  const nat = [800, 600];
  const p = getParams({ n: nat, q: [[0, 0], [1, 0], [0, 1], [1, 1]], z: 99, px: NaN, h: 500 }, nat);
  assert.deepEqual([p.q, p.z, p.px, p.h, p.fw], [null, 8, 0, 130, FR_W_MM]);
  assert.equal(getParams({ n: [800, 601], z: 2 }, nat).z, 1);
  assert.equal(getParams({ n: nat, z: 2 }, nat).z, 2);
  assert.equal(getParams({ n: nat, z: 2 }, nat, { fw: FR_SISI_MM }).z, 1);
});

test('Potongan segi empat versi lama dibawa sebagai 4 bucu; gambar penuh = tiada potongan', () => {
  const nat = [800, 600];
  assert.deepEqual(getParams({ n: nat, c: { x: 0.25, y: 0, w: 0.5, h: 0.5 } }, nat).q, [[0.25, 0], [0.75, 0], [0.75, 0.5], [0.25, 0.5]]);
  assert.equal(getParams({ n: nat, c: { x: 0, y: 0, w: 1, h: 1 } }, nat).q, null);
  assert.equal(getParams({ n: nat, c: { x: 'x', w: -1 } }, nat).q, null);
});

test('IC: satu palang di tengah setiap bingkai; saiz cetak gaya sama pada bingkai penuh dan separuh', () => {
  const p = getParams(null, [1600, 1009], { ic: true, fw: FR_SISI_MM });
  assert.equal(p.wm.on, true);
  assert.equal(p.wm.bars, null);
  assert.deepEqual(defaultBars(p, null), [{ x: 0.5, y: 0.5, s: 4.4, r: -12, o: 0.85 }]);
  const penuh = getParams(null, [1600, 1009], { ic: true });
  const g = { s: 2.5, r: 0, o: 0.4 };
  near(defaultBars(p, g)[0].s * FR_SISI_MM, defaultBars(penuh, g)[0].s * FR_W_MM);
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
