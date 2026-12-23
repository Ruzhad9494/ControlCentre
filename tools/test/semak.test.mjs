// "Semak sebelum jana" (Senarai Kerja): setiap masalah ada borang pembetulan, yang serius dahulu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { issues, allIssues, move } from '../../apps/compliance-track/web/semak.js';

const cert = (hari, ada_fail = true, expiry = '2026-11-21') => ({ hari, ada_fail, expiry: hari === null ? '' : expiry });
const staf = (o) => ({ staff_id: 'S1', nama: 'Ali', designation: 'Tech', ada_ic_no: true, ic_depan: true, ic_belakang: true, sijil: { CIDB: cert(300), NIOSH: cert(300) }, ...o });
const D = { amaran_hari: 60, jenis_sijil: [{ key: 'CIDB', label: 'CIDB' }, { key: 'NIOSH', label: 'NIOSH (NTSP)' }], chargeman: [] };
const ALL = new Set(['CIDB', 'NIOSH', 'CM']);
const brief = (l) => l.map((i) => [i.level, i.text.replace('S1 Ali: ', ''), i.fix.t]);

test('Lengkap = tiada masalah; dokumen yang tak dipilih tak disemak', () => {
  assert.deepEqual(issues(staf(), D, ALL), []);
  assert.deepEqual(issues(staf({ sijil: { CIDB: cert(300), NIOSH: cert(null) } }), D, new Set(['CIDB'])), []);
});

test('Sijil: tiada tarikh / tamat = serius, hampir tamat / tiada fail = amaran, semua buka borang sijil', () => {
  assert.deepEqual(brief(issues(staf({ sijil: { CIDB: cert(null, false), NIOSH: cert(-2, false) } }), D, ALL)), [
    ['error', 'CIDB tiada tarikh', 'sijil'], ['error', 'NIOSH (NTSP) tamat 21/11/2026', 'sijil'], ['warn', 'NIOSH (NTSP) tiada lampiran fail', 'sijil']]);
  const l = issues(staf({ sijil: { CIDB: cert(60), NIOSH: cert(61) } }), D, ALL);
  assert.deepEqual(brief(l), [['warn', 'CIDB tamat 21/11/2026 (60 hari lagi)', 'sijil']]);
  assert.equal(l[0].fix.key, 'CIDB');
});

test('NIOSH dua muka: depan dan belakang wajib, sebut sisi yang kurang; GAS lama (tiada dua) kekal satu fail', () => {
  const d = { ...D, jenis_sijil: [{ key: 'NIOSH', label: 'NIOSH (NTSP)', dua: true }] };
  const t = (c, dd = d) => brief(issues(staf({ sijil: { NIOSH: c } }), dd, ALL));
  assert.deepEqual(t({ ...cert(300), ada_fail_belakang: true }), []);
  assert.deepEqual(t({ ...cert(300), ada_fail_belakang: false }), [['error', 'NIOSH (NTSP) gambar belakang belum dimuat naik (wajib)', 'sijil']]);
  assert.deepEqual(t(cert(300, false)), [['error', 'NIOSH (NTSP) gambar depan dan belakang belum dimuat naik (wajib)', 'sijil']]);
  assert.deepEqual(t(cert(null, false)), [['error', 'NIOSH (NTSP) tiada tarikh', 'sijil']]);
  assert.deepEqual(t(cert(300), { ...D, jenis_sijil: [{ key: 'NIOSH', label: 'NIOSH (NTSP)' }] }), []);
});

test('IC: sebut bahagian yang kurang; no. IC dan designation = amaran; semua buka profil', () => {
  const t = (o) => brief(issues(staf(o), D, ALL));
  assert.deepEqual(t({ ic_depan: false, ic_belakang: false }), [['error', 'salinan IC depan dan belakang belum dimuat naik (wajib)', 'profil']]);
  assert.deepEqual(t({ ic_belakang: false }), [['error', 'salinan IC belakang belum dimuat naik (wajib)', 'profil']]);
  assert.deepEqual(t({ ada_ic_no: false, designation: '' }), [['warn', 'no. IC belum diisi', 'profil'], ['warn', 'designation belum diisi', 'profil']]);
});

test('Chargeman: rekod staf itu sahaja, buka rekod yang betul', () => {
  const d = { ...D, chargeman: [{ chargeman_id: 'C1', staff_id: 'S1', solar_farm: 'A', ...cert(-1) }, { chargeman_id: 'C2', staff_id: 'S2', solar_farm: 'B', ...cert(-1) }, { chargeman_id: 'C3', staff_id: 'S1', solar_farm: 'C', ...cert(null, false) }] };
  const l = issues(staf(), d, ALL);
  assert.deepEqual(brief(l), [['error', 'Chargeman (A) tamat 21/11/2026', 'cm'], ['warn', 'Chargeman (C) tiada tarikh', 'cm'], ['warn', 'Chargeman (C) tiada lampiran fail', 'cm']]);
  assert.deepEqual(l.map((i) => i.fix.id), ['C1', 'C3', 'C3']);
  assert.deepEqual(issues(staf(), d, new Set(['CIDB'])), []);
});

test('Susunan: serius dahulu; naik / turun kekal dalam had', () => {
  const l = allIssues([staf({ designation: '' }), staf({ staff_id: 'S2', ic_depan: false })], D, ALL);
  assert.deepEqual(l.map((i) => [i.staff_id, i.level]), [['S2', 'error'], ['S1', 'warn']]);
  const ids = ['a', 'b', 'c'];
  assert.deepEqual([move(ids, 'c', -1), move(ids, 'a', -1), move(ids, 'c', 1), move(ids, 'a', 1)], [['a', 'c', 'b'], ids, ids, ['b', 'a', 'c']]);
});
