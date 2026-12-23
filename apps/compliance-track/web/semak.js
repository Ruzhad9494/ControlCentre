// semak.js - semakan "Semak sebelum jana" Senarai Kerja (sistem lama: collectWarnings). Tiada DOM, tiada import: diuji dalam Node.

const status = (hari, ambang) => (hari === null || hari === undefined ? 'unknown' : hari < 0 ? 'expired' : hari <= ambang ? 'expiring' : 'active');
const dmy = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '-'; };

/**
 * Masalah seorang staf ikut dokumen dipilih (opts: Set kunci sijil + 'CM').
 * [{ level: 'error'|'warn', text, fix }]. fix: { t: 'sijil', key } | { t: 'cm', id } | { t: 'profil' } = borang untuk membetulkannya.
 */
export function issues(s, d, opts) {
  const out = [];
  const add = (level, text, fix) => out.push({ level, staff_id: s.staff_id, text: `${s.staff_id} ${s.nama}: ${text}`, fix });
  const tarikh = (nama, c, st, fix, tiada) => {
    if (st === 'unknown') add(tiada, `${nama} tiada tarikh`, fix);
    else if (st === 'expired') add('error', `${nama} tamat ${dmy(c.expiry)}`, fix);
    else if (st === 'expiring') add('warn', `${nama} tamat ${dmy(c.expiry)} (${c.hari} hari lagi)`, fix);
  };
  d.jenis_sijil.forEach((t) => {
    if (!opts.has(t.key)) return;
    const c = s.sijil[t.key];
    const st = status(c.hari, d.amaran_hari);
    const fix = { t: 'sijil', key: t.key };
    tarikh(t.label, c, st, fix, 'error');
    if (st === 'unknown') return;
    if (t.dua) {
      const sisi = [!c.ada_fail && 'depan', !c.ada_fail_belakang && 'belakang'].filter(Boolean).join(' dan ');
      if (sisi) add('error', `${t.label} gambar ${sisi} belum dimuat naik (wajib)`, fix);
    } else if (!c.ada_fail) add('warn', `${t.label} tiada lampiran fail`, fix);
  });
  if (opts.has('CM')) {
    d.chargeman.filter((c) => c.staff_id === s.staff_id).forEach((c) => {
      const nama = `Chargeman (${c.solar_farm})`;
      const fix = { t: 'cm', id: c.chargeman_id };
      tarikh(nama, c, status(c.hari, d.amaran_hari), fix, 'warn');
      if (!c.ada_fail) add('warn', `${nama} tiada lampiran fail`, fix);
    });
  }
  const profil = { t: 'profil' };
  const sisi = [!s.ic_depan && 'depan', !s.ic_belakang && 'belakang'].filter(Boolean).join(' dan ');
  if (sisi) add('error', `salinan IC ${sisi} belum dimuat naik (wajib)`, profil);
  if (!s.ada_ic_no) add('warn', 'no. IC belum diisi', profil);
  if (!s.designation) add('warn', 'designation belum diisi', profil);
  return out;
}

/** Semua masalah staf dipilih: yang serius dahulu, susunan staf dikekalkan. */
export function allIssues(staf, d, opts) {
  const list = staf.flatMap((s) => issues(s, d, opts));
  return [...list.filter((i) => i.level === 'error'), ...list.filter((i) => i.level !== 'error')];
}

/** Tukar kedudukan id sebanyak n (-1 naik, 1 turun). Senarai asal tak diubah. */
export function move(ids, id, n) {
  const out = [...ids];
  const i = out.indexOf(id);
  const j = i + n;
  if (i >= 0 && j >= 0 && j < out.length) [out[i], out[j]] = [out[j], out[i]];
  return out;
}
