// DIJANA oleh alat/selaras.mjs dari gas/Fields.gs. Jangan edit di sini.
/**
 * Fields.gs - katalog medan checklist dibina dari config plant (BSD modul 3).
 * SUMBER TUNGGAL: web/fields.js dijana dari fail ini oleh alat/selaras.mjs. Jangan edit fields.js.
 * Tulis gaya ES5 dan tanpa API Google di sini, supaya kod yang sama berjalan di server dan browser.
 *
 * key = <bahagian>.<unit>.<medan>. Satu medan:
 *   { key, label, konteks, langkah, jenis: pilih|nombor|integer|masa, unit, pilihan, tak_ok, had, julat,
 *     wajib, spare, berubah, siri }
 */

var P_OK = ['OK', 'Not OK'];
var P_CB = ['Closed', 'Open'];
var P_MCCB = ['On', 'Off', 'Trip'];
var CUACA = ['Cerah', 'Mendung', 'Hujan'];
var SEBAB_TAK_DIAMBIL = ['Paparan meter tak berfungsi', 'Tiada meter', 'Peralatan berkunci', 'Tak selamat untuk diambil', 'Lain-lain'];
var LABEL_FOTO_KOSONG = 'BELUM DITETAPKAN';
/** Bacaan station yang boleh diikat dengan gambar wajib: [hujung kunci, label]. */
var MEDAN_FOTO = [['tx.temp', 'Tx Oil Temperature'], ['tx.level', 'Oil Level'], ['tx.silica', 'Silica gel decolorization'], ['sf6', 'SF6 Pressure'],
  ['tx.breather', 'Tx Breather'], ['tx.buchholz', 'Buchholz Relay'], ['tx.leak', 'Sign Of Leaks'], ['tx.tap', 'Tap Position'], ['tx.cablebox', 'Cable Box'], ['relay', 'Protection Relay OCEF'], ['mvroom', 'MV Room Status']];

var RMU_MEDAN = ['cb', 'ds', 'es', 'vind', 'amp'];

function medanPilih_(key, label, pilihan, takOk, lebih) {
  return gabung_({ key: key, label: label, jenis: 'pilih', pilihan: pilihan, tak_ok: takOk || [], wajib: true }, lebih);
}
function medanNombor_(key, label, unit, lebih) {
  return gabung_({ key: key, label: label, jenis: 'nombor', unit: unit, julat: { min: 0, max: 10000000 }, wajib: true }, lebih);
}
/** Pilihan awal E/Switch. Config menang ('' = tiada); jika tak ditetapkan, feeder yang ada CB (TX feeder) mula dengan Open. */
function lalaiEs_(g) {
  return g.lalai_es !== undefined ? g.lalai_es : g.ukur.indexOf('cb') >= 0 ? 'Open' : '';
}
function gabung_(a, b) {
  Object.keys(b || {}).forEach(function (k) { a[k] = b[k]; });
  return a;
}

/** Semua medan bacaan/status, ikut urutan borang. Equator = 212 (5 spare). */
function buatKatalog_(cfg) {
  var out = [];
  var had = cfg.had || {};
  function tambah(langkah, konteks, senarai) {
    senarai.forEach(function (f) { f.langkah = langkah; f.konteks = konteks; out.push(f); });
  }

  // 3.1 Main substation
  cfg.switchgear.feeder.forEach(function (fd) {
    var k = 'swg.' + fd.id + '.';
    var s = [
      medanPilih_(k + 'cb', 'Circuit Breaker Status', P_CB, [], { berubah: 'SUIS_BERUBAH' }),
      medanPilih_(k + 'heater', 'Panel Space Heater', ['On', 'Off']),
      medanPilih_(k + 'vind', 'Voltage Ind.', P_OK, ['Not OK'])
    ];
    fd.relay.forEach(function (m) { s.push(medanPilih_(k + 'relay.' + m, 'Protection Relay ' + m, ['Healthy', 'Not healthy'], ['Not healthy'])); });
    [['v_ry', 'R-Y'], ['v_yb', 'Y-B'], ['v_br', 'B-R']].forEach(function (x) {
      s.push(medanNombor_(k + x[0], 'Voltage ' + x[1], 'kV', { had: had.volt_kv || null, siri: 'volt', fasa: x[1] }));
    });
    [['i_r', 'R'], ['i_y', 'Y'], ['i_b', 'B']].forEach(function (x) {
      s.push(medanNombor_(k + x[0], 'Current ' + x[1], 'A', { siri: 'arus', fasa: x[1] }));
    });
    s.push(medanNombor_(k + 'mw', 'Power', 'MW', { siri: 'mw' }));
    s.push(medanNombor_(k + 'counter', 'CB Counter', '', { jenis: 'integer', berubah: 'BERUBAH', menaik: true, siri: 'counter' }));
    s.push(medanPilih_(k + 'spring', 'Spring Charge', ['Charged', 'Discharged'], ['Discharged']));
    s.push(medanPilih_(k + 'mcb', 'All MCB On', ['All on', 'Not all on'], ['Not all on']));
    tambah('main', fd.label, s);
  });

  var chg = [medanNombor_('chg.ac', 'AC Supply Voltage', 'V AC', { siri: 'chg_ac' })];
  for (var n = 1; n <= cfg.charger.bilangan; n++) {
    chg.push(medanNombor_('chg.' + n + '.v', 'Charger ' + n + ' Voltage', 'V DC', { siri: 'chg_v' }));
    // Q-93: tak pasti Charger 2 ada meter arus, jadi pilihan
    chg.push(medanNombor_('chg.' + n + '.a', 'Charger ' + n + ' Current', 'A DC', { siri: 'chg_a', wajib: n === 1 }));
  }
  chg.push(medanPilih_('chg.mcb', 'All AC/DC MCB Closed', ['All closed', 'Not all closed'], ['Not all closed']));
  chg.push(medanPilih_('chg.mode', 'Boost/Float', ['Float', 'Boost']));
  chg.push(medanPilih_('chg.led', 'Charger LED Test', P_OK, ['Not OK']));
  chg.push(medanPilih_('chg.batt', 'Battery Condition', P_OK, ['Not OK']));
  tambah('main', cfg.charger.tajuk, chg);

  tambah('main', 'General Inspection', cfg.am.map(function (a) {
    return medanPilih_('am.' + a[0], a[1], P_OK, ['Not OK'], { komen: true });
  }));

  // 3.2 Setiap station
  cfg.station.forEach(function (st) {
    var b = 'stn.' + st.id + '.';
    var lk = 'stn:' + st.id;
    st.rmu.forEach(function (g) {
      var k = b + 'rmu.' + g.id + '.';
      tambah(lk, st.label + ' RMU ' + g.label, g.ukur.map(function (u) {
        if (u === 'cb') return medanPilih_(k + 'cb', 'CB Status', P_CB, [], { berubah: 'SUIS_BERUBAH' });
        if (u === 'ds') return medanPilih_(k + 'ds', 'Disconnector', P_CB, [], { berubah: 'SUIS_BERUBAH' });
        if (u === 'es') return medanPilih_(k + 'es', 'E/Switch', P_CB, [], { berubah: 'SUIS_BERUBAH', lalai: lalaiEs_(g) });
        if (u === 'vind') return medanPilih_(k + 'vind', 'Voltage Ind.', P_OK, ['Not OK']);
        return medanNombor_(k + 'amp', 'Current', 'A', { siri: 'rmu_a' });
      }));
    });
    tambah(lk, st.label + ' MV', [
      medanPilih_(b + 'sf6', 'SF6 Pressure', ['Green', 'Red'], ['Red']),
      medanNombor_(b + 'sf6_bar', 'SF6 bacaan', 'bar', { had: had.sf6_bar || null, wajib: false }),
      medanPilih_(b + 'relay', 'Protection Relay OCEF', P_OK, ['Not OK']),
      medanPilih_(b + 'mvroom', 'MV Room Status', P_OK, ['Not OK'])
    ]);
    st.panel.forEach(function (p) {
      var k = b + 'lv.' + p.id + '.';
      var s = [
        medanPilih_(k + 'acb', 'ACB Status', P_CB, [], { berubah: 'SUIS_BERUBAH' }),
        medanPilih_(k + 'trip', 'ACB Electronic Trip Unit', P_OK, ['Not OK']),
        medanNombor_(k + 'amp', 'ACB Current Reading', 'A', { siri: 'acb_a' }),
        medanPilih_(k + 'spring', 'Spring Charge', ['Charged', 'Discharged'], ['Discharged']),
        medanPilih_(k + 'mcb', 'All MCB On', ['All on', 'Not all on'], ['Not all on']),
        { key: k + 'time', label: 'Masa bacaan', jenis: 'masa', wajib: true },
        medanNombor_(k + 'irr', 'Irradiance', 'W/m2', { wajib: false }),
        medanNombor_(k + 'kw', 'Power SCADA', 'kW', { siri: 'kw' }),
        medanPilih_(k + 'spd', 'Surge Protective Device (SPD)', ['Good', 'Not good'], ['Not good'])
      ];
      for (var m = 1; m <= p.mccb.bilangan; m++) {
        var id = p.mccb.awalan + m;
        s.push(medanPilih_(k + 'mccb.' + id, id, P_MCCB, [], { mccb: k + 'mccb', spare: (p.mccb.spare || []).indexOf(m) >= 0 }));
      }
      tambah(lk, st.label + ' ' + p.label, s);
    });
    var t = b + 'tx.';
    tambah(lk, st.label + ' Transformer', [
      { key: t + 'time', label: 'Time', jenis: 'masa', wajib: true },
      medanPilih_(t + 'cuaca', 'Weather', CUACA),
      medanNombor_(t + 'temp', 'Tx Oil Temperature (semasa)', '\u00B0C', { siri: 'suhu', julat: { min: -20, max: 250 } }),
      medanNombor_(t + 'temp_max', 'Tx Oil Temperature (maksimum)', '\u00B0C', { siri: 'suhu', julat: { min: -20, max: 250 } }),
      medanNombor_(t + 'level', 'Oil Level', '(0 hingga 10)', { siri: 'oil', julat: { min: 0, max: 10 }, oil: t + 'temp' }),
      medanPilih_(t + 'silica', 'Silica gel decolorization', ['Orange', 'Bertukar warna'], ['Bertukar warna']),
      medanPilih_(t + 'breather', 'Tx Breather', P_OK, ['Not OK']),
      medanPilih_(t + 'buchholz', 'Buchholz Relay', P_OK, ['Not OK']),
      medanPilih_(t + 'cablebox', 'Cable Box', P_OK, ['Not OK']),
      medanPilih_(t + 'leak', 'Sign Of Leaks', ['No leaks', 'Ada leak'], ['Ada leak']),
      medanNombor_(t + 'tap', 'Tap Position', '', { jenis: 'integer', berubah: 'BERUBAH' })
    ]);
  });

  // 3.3 Laluan kabel + fire alarm panel
  tambah('kabel', 'Laluan kabel ' + cfg.laluan_kabel.label, cfg.laluan_kabel.item.map(function (a) {
    return a[0] === 'aktiviti'
      ? medanPilih_('kabel.aktiviti', a[1], ['Tiada aktiviti', 'Ada aktiviti'], ['Ada aktiviti'])
      : medanPilih_('kabel.' + a[0], a[1], ['Good condition', 'Not good'], ['Not good']);
  }));
  var fap = [
    medanNombor_('fap.ac', 'AC Supply', 'V AC', { siri: 'fap_ac' }),
    medanNombor_('fap.vdc', 'Battery Voltage', 'V DC', { siri: 'fap_v' }),
    medanNombor_('fap.adc', 'Battery Amp', 'A DC', { siri: 'fap_a' }),
    medanPilih_('fap.iso', 'Any Isolated Switch', ['Normal', 'Ada isolated'], ['Ada isolated'])
  ];
  cfg.fap.lamp_test.forEach(function (l, i) { fap.push(medanPilih_('fap.lamp' + (i + 1), l, P_OK, ['Not OK'])); });
  fap.push(medanPilih_('fap.batt', 'Battery Condition', P_OK, ['Not OK']));
  tambah('fap', 'Fire Alarm Panel', fap);
  return out;
}

/** Catatan abnormality pilihan (bukan medan bacaan, tak dikira dalam 212): setiap baris RMU dan transformer. */
function buatNota_(cfg) {
  var out = [];
  cfg.station.forEach(function (st) {
    st.rmu.forEach(function (g) { out.push({ key: 'stn.' + st.id + '.rmu.' + g.id + '.nota', label: 'Abnormality ' + st.label + ' ' + g.label, langkah: 'stn:' + st.id }); });
    out.push({ key: 'stn.' + st.id + '.tx.nota', label: 'Abnormality ' + st.label + ' Transformer', langkah: 'stn:' + st.id });
  });
  return out;
}

function labelPenuh_(f) { return f.konteks + ' - ' + f.label; }

/** Label foto masih kosong / "BELUM DITETAPKAN": plant tak boleh diaktifkan. */
/**
 * Petak gambar wajib sebenar. `medan` station (contoh 'tx.temp') diminta SETIAP station, melekat pada bacaan itu;
 * `medan` 'kabel.<id>' melekat pada item laluan kabel; tanpa `medan` = sekali untuk seluruh checklist.
 */
function slotFoto_(cfg) {
  var out = [];
  (cfg.foto_wajib || []).forEach(function (w) {
    if (!w.medan) { out.push({ id: w.id, nama: w.label, label: w.label, min: w.min, key: '', langkah: 'foto' }); return; }
    if (w.medan.indexOf('kabel.') === 0) { out.push({ id: w.id, nama: w.label, label: w.label + ' - Laluan kabel', min: w.min, key: w.medan, langkah: 'kabel' }); return; }
    cfg.station.forEach(function (st) {
      out.push({ id: w.id + '_' + st.id, nama: w.label, label: w.label + ' - ' + st.label, min: w.min, key: 'stn.' + st.id + '.' + w.medan, langkah: 'stn:' + st.id });
    });
  });
  return out;
}

/** Gambar yang benar-benar perlu: bacaan bertanda "Tak dapat diambil" (contoh peralatan berkunci) tak perlukan gambar. */
function fotoPerlu_(cfg, data) {
  return slotFoto_(cfg).filter(function (s) { return !(s.key && data && data[s.key] && data[s.key].x); });
}

/** Semua bacaan yang boleh diikat dengan gambar bagi config ini: [medan, label, setiap station?]. */
function pilihanMedanFoto_(cfg) {
  var kabel = ((cfg.laluan_kabel || {}).item || []).filter(function (a) { return Array.isArray(a); });
  return MEDAN_FOTO.map(function (m) { return [m[0], m[1], true]; }).concat(kabel.map(function (a) { return ['kabel.' + a[0], a[1], false]; }));
}

function fotoBelumDitetap_(cfg) {
  return (cfg.foto_wajib || []).filter(function (w) {
    var l = String((w && w.label) || '').trim();
    return !l || l.toUpperCase().indexOf(LABEL_FOTO_KOSONG) === 0;
  });
}

/** Sahkan config plant. Pulang senarai masalah (teks); kosong = sah. */
function semakConfig_(cfg) {
  var e = [];
  var ID = /^[A-Za-z0-9_]{1,20}$/;
  function teks(v, nama, maks) {
    if (typeof v !== 'string' || !v.trim()) { e.push(nama + ' kosong'); return; }
    if (v.length > (maks || 120)) e.push(nama + ' terlalu panjang');
  }
  function unik(list, nama) {
    var seen = {};
    list.forEach(function (id) {
      if (!ID.test(String(id))) { e.push(nama + ': ID "' + id + '" tak sah (huruf, nombor, _ sahaja)'); return; }
      if (seen['_' + id]) e.push(nama + ': ID "' + id + '" berulang');
      seen['_' + id] = true;
    });
  }
  function senarai(v, nama, min, max) {
    if (!Array.isArray(v) || v.length < min || v.length > max) { e.push(nama + ' mesti ' + min + ' hingga ' + max + ' item'); return false; }
    return true;
  }
  function objek(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  if (!objek(cfg)) return ['Config bukan objek JSON'];

  if (!objek(cfg.switchgear) || !senarai(cfg.switchgear.feeder, 'Feeder', 1, 8)) { if (!objek(cfg.switchgear)) e.push('switchgear tiada'); }
  else {
    teks(cfg.switchgear.tajuk, 'Tajuk switchgear');
    unik(cfg.switchgear.feeder.map(function (f) { return f && f.id; }), 'Feeder');
    cfg.switchgear.feeder.forEach(function (f) {
      if (!objek(f)) { e.push('Feeder tak sah'); return; }
      teks(f.label, 'Label feeder ' + f.id);
      if (senarai(f.relay, 'Relay feeder ' + f.id, 0, 4)) unik(f.relay, 'Relay feeder ' + f.id);
    });
  }
  if (!objek(cfg.charger)) e.push('charger tiada');
  else {
    teks(cfg.charger.tajuk, 'Tajuk charger');
    if (!bulat_(cfg.charger.bilangan, 1, 4)) e.push('Bilangan charger mesti 1 hingga 4');
  }
  if (senarai(cfg.am, 'General Inspection', 1, 40)) {
    if (!cfg.am.every(function (a) { return Array.isArray(a) && a.length === 2; })) e.push('General Inspection: setiap item mesti [id, label]');
    else { unik(cfg.am.map(function (a) { return a[0]; }), 'General Inspection'); cfg.am.forEach(function (a) { teks(a[1], 'Label ' + a[0]); }); }
  }
  if (senarai(cfg.station, 'Station', 1, 12)) {
    unik(cfg.station.map(function (s) { return s && s.id; }), 'Station');
    cfg.station.forEach(function (s) {
      if (!objek(s)) { e.push('Station tak sah'); return; }
      var nm = 'Station ' + s.id;
      teks(s.label, 'Label ' + nm);
      if (s.inverter_vac !== undefined && !bulat_(s.inverter_vac, 1, 5000)) e.push(nm + ': voltage inverter mesti 1 hingga 5000');
      if (senarai(s.rmu, nm + ' RMU', 1, 8)) {
        unik(s.rmu.map(function (g) { return g && g.id; }), nm + ' RMU');
        s.rmu.forEach(function (g) {
          if (!objek(g)) { e.push(nm + ' RMU tak sah'); return; }
          teks(g.label, nm + ' label RMU ' + g.id);
          if (g.lalai_es !== undefined && ['', 'Open', 'Closed'].indexOf(g.lalai_es) < 0) e.push(nm + ' RMU ' + g.id + ': pilihan awal E/Switch mesti Open, Closed atau kosong');
          if (senarai(g.ukur, nm + ' RMU ' + g.id + ' ukur', 1, 5)) {
            unik(g.ukur, nm + ' RMU ' + g.id);
            g.ukur.forEach(function (u) { if (RMU_MEDAN.indexOf(u) < 0) e.push(nm + ' RMU ' + g.id + ': medan "' + u + '" tak dikenali'); });
          }
        });
      }
      if (senarai(s.panel, nm + ' panel', 1, 6)) {
        unik(s.panel.map(function (p) { return p && p.id; }), nm + ' panel');
        s.panel.forEach(function (p) {
          if (!objek(p)) { e.push(nm + ' panel tak sah'); return; }
          teks(p.label, nm + ' label panel ' + p.id);
          var m = p.mccb;
          if (!objek(m) || !bulat_(m.bilangan, 0, 40)) { e.push(nm + ' panel ' + p.id + ': bilangan MCCB mesti 0 hingga 40'); return; }
          if (!/^[A-Za-z0-9]{1,8}$/.test(String(m.awalan || ''))) e.push(nm + ' panel ' + p.id + ': awalan MCCB tak sah');
          if (!Array.isArray(m.spare || [])) { e.push(nm + ' panel ' + p.id + ': spare tak sah'); return; }
          (m.spare || []).forEach(function (x) { if (!bulat_(x, 1, m.bilangan)) e.push(nm + ' panel ' + p.id + ': spare ' + x + ' luar julat 1 hingga ' + m.bilangan); });
        });
      }
    });
  }
  if (!objek(cfg.laluan_kabel)) e.push('laluan_kabel tiada');
  else {
    teks(cfg.laluan_kabel.label, 'Label laluan kabel');
    if (senarai(cfg.laluan_kabel.item, 'Item laluan kabel', 1, 12)) {
      if (!cfg.laluan_kabel.item.every(function (a) { return Array.isArray(a) && a.length === 2; })) e.push('Laluan kabel: setiap item mesti [id, label]');
      else unik(cfg.laluan_kabel.item.map(function (a) { return a[0]; }), 'Laluan kabel');
    }
  }
  if (!objek(cfg.fap) || !senarai(cfg.fap.lamp_test, 'Lamp test', 1, 4)) { if (!objek(cfg.fap)) e.push('fap tiada'); }
  else cfg.fap.lamp_test.forEach(function (l, i) { teks(l, 'Label lamp test ' + (i + 1)); });

  var had = cfg.had || {};
  ['volt_kv', 'sf6_bar'].forEach(function (k) {
    var h = had[k];
    if (!h) return;
    if (!nombor_(h.min) || !nombor_(h.max)) e.push('Had ' + k + ': min dan max mesti nombor');
    else if (h.min > h.max) e.push('Had ' + k + ': min lebih besar dari max');
  });
  if (had.oil_level) {
    var o = had.oil_level;
    if (!nombor_(o.kecerunan) || !nombor_(o.bawah_pada_0C) || !nombor_(o.atas_pada_0C)) e.push('Had oil_level: nilai mesti nombor');
    else if (o.bawah_pada_0C > o.atas_pada_0C) e.push('Had oil_level: bawah lebih besar dari atas');
  }
  if (senarai(cfg.foto_wajib, 'Gambar wajib', 1, 10)) {
    unik(cfg.foto_wajib.map(function (w) { return w && w.id; }), 'Gambar wajib');
    cfg.foto_wajib.forEach(function (w) {
      if (!objek(w)) { e.push('Gambar wajib tak sah'); return; }
      teks(w.label, 'Label gambar ' + w.id);
      if (!bulat_(w.min, 1, 5)) e.push('Gambar ' + w.id + ': minimum mesti 1 hingga 5');
      if (w.medan !== undefined && !pilihanMedanFoto_(cfg).some(function (m) { return m[0] === w.medan; })) e.push('Gambar ' + w.id + ': medan "' + w.medan + '" tak dikenali');
    });
    if (!e.length) {
      var slot = {};
      slotFoto_(cfg).forEach(function (s) { if (slot['_' + s.id]) e.push('Gambar wajib: ID "' + s.id + '" bertindih'); slot['_' + s.id] = true; });
    }
  }
  return e;
}

function nombor_(v) { return typeof v === 'number' && isFinite(v); }
function bulat_(v, min, max) { return nombor_(v) && Math.floor(v) === v && v >= min && v <= max; }

/** Minggu ISO (Isnin hingga Ahad) dari YYYY-MM-DD: { tahun, minggu, mula }. 28/12/2026 = 2026 minggu 53. */
function mingguIso_(iso) {
  var p = String(iso).split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  var hari = d.getUTCDay() || 7;
  var isnin = new Date(d.getTime() - (hari - 1) * 86400000);
  var khamis = new Date(isnin.getTime() + 3 * 86400000);
  var th = khamis.getUTCFullYear();
  var awal = Date.UTC(th, 0, 1);
  return { tahun: th, minggu: Math.floor((khamis.getTime() - awal) / 86400000 / 7) + 1, mula: isnin.toISOString().slice(0, 10) };
}

function tambahHari_(iso, n) {
  var p = String(iso).split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]) + n * 86400000).toISOString().slice(0, 10);
}

function tarikhSah_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  var p = String(s).split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  return d.toISOString().slice(0, 10) === s;
}
export { P_OK, P_CB, P_MCCB, CUACA, SEBAB_TAK_DIAMBIL, LABEL_FOTO_KOSONG, MEDAN_FOTO, RMU_MEDAN, medanPilih_ as medanPilih, medanNombor_ as medanNombor, lalaiEs_ as lalaiEs, gabung_ as gabung, buatKatalog_ as buatKatalog, buatNota_ as buatNota, labelPenuh_ as labelPenuh, slotFoto_ as slotFoto, fotoPerlu_ as fotoPerlu, pilihanMedanFoto_ as pilihanMedanFoto, fotoBelumDitetap_ as fotoBelumDitetap, semakConfig_ as semakConfig, nombor_ as nombor, bulat_ as bulat, mingguIso_ as mingguIso, tambahHari_ as tambahHari, tarikhSah_ as tarikhSah };
