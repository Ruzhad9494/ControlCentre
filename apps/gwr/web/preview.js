// preview.js - pratonton A4 langsung semasa isi borang GWR (sistem lama gwrpss index.html #export-container).
// Susun atur sama dengan PDF server (apps/gwr/gas/Pdf.gs): muka 1 maklumat projek + kerja + isu + manpower,
// muka 2 pengesahan, muka 3+ gambar (6 semuka). Hanya untuk semakan: PDF rasmi tetap dijana di server.
import { el } from '/shared/lib/escape.js';
import { icon } from '/shared/ui/components.js';

// Kepala syarikat ikut Settings lalai GWR (company_*). Server guna nilai Settings sebenar.
const CO = { name: 'Voltake Energy', reg: '201801008831 (1270845-X)', phone: '+604-5823617', email: 'admin@voltake.com', web: 'www.voltake.com' };

const dmy = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
/** Sistem lama formatDateTimeCustom: "21/11/2026 ; 08:30 AM". */
export function fmtTimeOld(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(v || ''));
  if (!m) return String(v || '');
  let h = Number(m[4]);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${Number(m[3])}/${Number(m[2])}/${m[1]} ; ${String(h).padStart(2, '0')}:${m[5]} ${ap}`;
}
const img = (src, cls) => { const i = el('img', { class: cls, alt: '' }); if (src) i.src = src; return i; };   // data: / blob: terus ke property
const val = (v) => (v === null || v === undefined || v === '' ? ' ' : String(v));

function header(nama) {
  return el('div', { class: 'a4-hdr' },
    img('/shared/ui/report-logo.png', 'a4-logo'),
    el('div', { class: 'a4-co' },
      el('div', { class: 'cn' }, nama.toUpperCase()),
      el('div', { class: 'reg' }, CO.reg),
      el('div', { class: 'ct' }, icon('smartphone'), ' ', CO.phone),
      el('div', { class: 'ct' }, icon('file-text'), ' ', CO.email),
      el('div', { class: 'ct' }, icon('external-link'), ' ', CO.web)));
}
const footer = (year, n, total) => el('div', { class: 'a4-foot' }, el('span', null, `© ${year} All Right Reserved by `, el('span', { class: 'vb' }, 'Voltake')), el('span', null, `Page ${n} of ${total}`));

/** d: data borang. Pulang senarai elemen .a4 (satu setiap muka). */
export function renderPreview(d) {
  const dept = d.dept || '';
  const year = String(d.tarikh || '').slice(0, 4) || String(new Date().getFullYear());
  const images = d.images || [];
  const imgPages = [];
  for (let i = 0; i < images.length; i += 6) imgPages.push(images.slice(i, i + 6));
  if (!imgPages.length) imgPages.push([]);
  const total = 2 + imgPages.length;
  const date = dmy(d.tarikh);

  const row2 = (k1, v1, k2, v2) => el('tr', null, el('td', { class: 'l' }, k1), el('td', { class: 'v mid' }, val(v1)), el('td', { class: 'l' }, k2), el('td', { class: 'v' }, val(v2)));
  const row1 = (k, v) => el('tr', null, el('td', { class: 'l' }, k), el('td', { class: 'v', colspan: '3' }, val(v)));
  const jobs = (d.job_items || []).filter((j) => j && (j.desc || j.remark));
  const man = (d.manpower_items || []).filter((m) => m && (m.role || m.count || m.names));
  const pax = man.reduce((n, m) => n + (parseInt(m.count, 10) || 0), 0);

  const p1 = el('div', { class: 'a4' }, header(`${CO.name}${dept ? ` (${dept})` : ''}`),
    el('h1', null, 'GROUND WORK REPORT FORM'),
    el('div', { class: 'a4-box' }, el('div', { class: 'st' }, 'PROJECT INFORMATION'),
      el('table', { class: 'grid' }, el('tbody', null,
        row2('Date', date, 'PO No.', d.po_number), row2('Quotation No.', d.quotation_number, 'MOS No.', d.mos_number),
        row1('Client', d.client_company), row1('Project Title', d.project_title), row1('Location', d.location),
        row2('Time In', fmtTimeOld(d.time_in), 'Time Out', fmtTimeOld(d.time_out)), row2('PIC Client', d.pic_name, 'PIC Phone', d.pic_phone),
        row1('PTW', d.ptw ? 'YES' : 'NO')))),
    el('div', { class: 'a4-box' }, el('table', { class: 'jobs' },
      el('thead', null, el('tr', null, el('th', { class: 'dc' }, 'JOB DESCRIPTION / JOB DETAILS'), el('th', { class: 'rc' }, 'REMARK'))),
      el('tbody', null, jobs.length ? jobs.map((j) => el('tr', null,
        el('td', { class: 'dc' }, j.shutdown ? el('span', { class: 'sd' }, 'SHUTDOWN' + (j.voltage ? ' ' + j.voltage : '')) : null, j.shutdown ? ' ' : null, j.desc || ''),
        el('td', { class: 'rc' }, j.remark || ''))) : el('tr', null, el('td', { class: 'dc' }, ' '), el('td', { class: 'rc' }, ' '))))),
    el('div', { class: 'a4-box' }, el('div', { class: 'st' }, 'UNRESOLVED ISSUE & ACTION TO BE TAKEN'), el('div', { class: 'cb', style: 'min-height:100px' }, d.unresolved_issue || '')),
    el('div', { class: 'a4-box' }, el('div', { class: 'st' }, 'MANPOWER / PAX'), el('div', { class: 'cb', style: 'min-height:50px' },
      man.length ? [el('table', { class: 'mp' },
        el('thead', null, el('tr', null, el('th', null, 'POSITION'), el('th', { class: 'mx' }, 'PAX'), el('th', null, 'NAME'))),
        el('tbody', null, man.map((m) => el('tr', null, el('td', { class: 'mr' }, m.role || '-'), el('td', { class: 'mx' }, m.count || '-'), el('td', null, m.names || '-'))))),
      pax ? el('div', { class: 'mt' }, `Total: ${pax} pax`) : null] : null)),
    el('div', { class: 'grow' }), footer(year, 1, total));

  const sigBox = (src, text, wait) => el('div', { class: 'sb' + (wait ? ' tunggu' : '') }, src ? img(src) : text);
  const sigRow = (k, v) => el('div', { class: 'sr' }, el('span', { class: 'sl' }, k), el('span', { class: 'sv' }, val(v)));
  const p2 = el('div', { class: 'a4' }, header(CO.name), el('h1', null, 'VERIFICATIONS / PENGESAHAN'),
    el('div', { class: 'a4-sign' },
      el('div', { class: 'sc' }, el('div', { class: 'stt' }, 'PIC CLIENT'), sigBox('', '(Menunggu Tandatangan Klien)', true),
        sigRow('Name:', d.sign_client_name), sigRow('Position:', d.sign_client_position), sigRow('Phone:', d.sign_client_phone), sigRow('Date:', date)),
      el('div', { class: 'sc' }, el('div', { class: 'stt' }, 'PIC STAFF'), sigBox(d.staffSig, '(Tandatangan Technician)', false),
        sigRow('Name:', d.staff_name), sigRow('Position:', d.staff_position), sigRow('Date:', date))),
    el('div', { class: 'grow' }), footer(year, 2, total));

  const p3 = imgPages.map((pg, k) => el('div', { class: 'a4' }, header(CO.name), el('h1', null, 'SITE PHOTOS / LAMPIRAN GAMBAR'),
    pg.length
      ? el('div', { class: 'a4-ph' }, pg.map((im, j) => el('div', { class: 'pc' },
        el('div', { class: 'pi' }, el('span', { class: 'no' }, String(k * 6 + j + 1)), im.url ? img(im.url) : el('span', { class: 'caption' }, 'memuat gambar...')),
        el('div', { class: 'pd' }, im.desc || '- Tiada Nota -'))))
      : el('div', { class: 'kosong' }, '- Tiada lampiran gambar disertakan -'),
    el('div', { class: 'grow' }), footer(year, 3 + k, total)));

  return [p1, p2, ...p3];
}

/**
 * Bekas pratonton: muka A4 (794px) dikecilkan ikut lebar bekas. update(d) lukis semula (dihad 120ms).
 */
export function previewHost() {
  const inner = el('div', { class: 'gw-pv-inner' });
  const host = el('div', { class: 'gw-pv', 'aria-label': 'Pratonton report A4' }, inner);
  let scale = 1;
  const fitNow = () => {
    const w = host.clientWidth - 24;
    if (w <= 0) return;
    scale = Math.min(1, w / 794);
    inner.style.transform = `scale(${scale})`;
    inner.style.height = '';
    inner.style.marginBottom = `${-(inner.offsetHeight * (1 - scale))}px`;
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitNow).observe(host);
  let t = null;
  let last = null;
  return {
    node: host,
    update(d) {
      last = d;
      clearTimeout(t);
      t = setTimeout(() => { inner.replaceChildren(...renderPreview(last)); fitNow(); }, 120);
    },
    now(d) { last = d; inner.replaceChildren(...renderPreview(d)); fitNow(); },
    fit: fitNow,
  };
}
