/* JARVIS mobil – OBD2 modu: Bluetooth ELM327 adaptöründen canlı araç verisi ve arıza kodları.
   Yalnızca okur: arıza kodu silmez, araca ayar yazmaz. */
'use strict';

const OBD = (() => {
  const N = () => ((window.Capacitor && window.Capacitor.Plugins) || {}).Obd;
  const el = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');

  // ------------------------------------------------------------------ ölçümler (SAE J1979, mod 01)
  const w = (b) => b[0] * 256 + b[1];
  const pct = (b) => b[0] * 100 / 255, temp = (b) => b[0] - 40, trim = (b) => b[0] / 1.28 - 100;
  // [pid, bayt sayısı, ad, birim, ondalık, çözüm]
  const PIDS = [
    [0x0D, 1, 'Hız', 'km/s', 0, (b) => b[0]], [0x0C, 2, 'Motor devri', 'd/dk', 0, (b) => w(b) / 4], [0x05, 1, 'Motor suyu sıcaklığı', '°C', 0, temp],
    [0x04, 1, 'Motor yükü', '%', 0, pct], [0x5C, 1, 'Motor yağı sıcaklığı', '°C', 0, temp], [0x2F, 1, 'Yakıt seviyesi', '%', 0, pct],
    [0x5E, 2, 'Yakıt tüketimi', 'L/sa', 1, (b) => w(b) / 20], [0x11, 1, 'Gaz kelebeği', '%', 0, pct], [0x49, 1, 'Gaz pedalı', '%', 0, pct],
    [0x0F, 1, 'Emme havası sıcaklığı', '°C', 0, temp], [0x46, 1, 'Dış hava sıcaklığı', '°C', 0, temp], [0x0B, 1, 'Emme manifoldu basıncı', 'kPa', 0, (b) => b[0]],
    [0x10, 2, 'Hava akışı (MAF)', 'g/sn', 1, (b) => w(b) / 100], [0x23, 2, 'Yakıt hattı basıncı', 'bar', 0, (b) => w(b) / 10], [0x0A, 1, 'Yakıt basıncı', 'kPa', 0, (b) => b[0] * 3],
    [0x0E, 1, 'Ateşleme avansı', '°', 1, (b) => b[0] / 2 - 64], [0x06, 1, 'Kısa süreli yakıt düzeltmesi', '%', 1, trim], [0x07, 1, 'Uzun süreli yakıt düzeltmesi', '%', 1, trim],
    [0x33, 1, 'Atmosfer basıncı', 'kPa', 0, (b) => b[0]], [0x42, 2, 'Beyin besleme gerilimi', 'V', 1, (b) => w(b) / 1000], [0x1F, 2, 'Motor çalışma süresi', 'dk', 0, (b) => w(b) / 60],
    [0x21, 2, 'Arıza lambası yanarken gidilen yol', 'km', 0, w], [0x31, 2, 'Kodlar silindiğinden beri gidilen yol', 'km', 0, w],
  ].map(([pid, n, ad, birim, ond, f]) => ({ pid, n, ad, birim, ond, f }));
  const FAST = [0x0C, 0x0D, 0x04, 0x11];             // her turda okunur; diğerleri sırayla birer birer

  // ------------------------------------------------------------------ arıza kodları
  const DTC = {
    P0010: 'Emme eksantrik mili konum ayarlayıcı devresi (sıra 1)', P0011: 'Emme eksantrik zamanlaması fazla ileri (sıra 1)', P0012: 'Emme eksantrik zamanlaması fazla geri (sıra 1)',
    P0014: 'Egzoz eksantrik zamanlaması fazla ileri (sıra 1)', P0016: 'Krank ve eksantrik mili konumu uyuşmuyor (sıra 1 sensör A)', P0030: 'Oksijen sensörü ısıtıcı devresi (sıra 1 sensör 1)',
    P0036: 'Oksijen sensörü ısıtıcı devresi (sıra 1 sensör 2)', P0087: 'Yakıt hattı basıncı çok düşük', P0088: 'Yakıt hattı basıncı çok yüksek', P0100: 'Hava akış sensörü (MAF) devresi',
    P0101: 'Hava akış sensörü (MAF) aralık/performans', P0102: 'Hava akış sensörü (MAF) sinyali düşük', P0103: 'Hava akış sensörü (MAF) sinyali yüksek', P0106: 'Manifold basınç sensörü (MAP) aralık/performans',
    P0107: 'Manifold basınç sensörü (MAP) sinyali düşük', P0108: 'Manifold basınç sensörü (MAP) sinyali yüksek', P0110: 'Emme havası sıcaklık sensörü devresi', P0112: 'Emme havası sıcaklık sensörü sinyali düşük',
    P0113: 'Emme havası sıcaklık sensörü sinyali yüksek', P0115: 'Motor suyu sıcaklık sensörü devresi', P0116: 'Motor suyu sıcaklık sensörü aralık/performans', P0117: 'Motor suyu sıcaklık sensörü sinyali düşük',
    P0118: 'Motor suyu sıcaklık sensörü sinyali yüksek', P0120: 'Gaz kelebeği/pedal konum sensörü A devresi', P0121: 'Gaz kelebeği/pedal konum sensörü A aralık/performans', P0122: 'Gaz kelebeği/pedal konum sensörü A sinyali düşük',
    P0123: 'Gaz kelebeği/pedal konum sensörü A sinyali yüksek', P0125: 'Yakıt kontrolü için motor suyu yeterince ısınmıyor', P0128: 'Motor suyu termostat sıcaklığına ulaşmıyor', P0130: 'Oksijen sensörü devresi (sıra 1 sensör 1)',
    P0131: 'Oksijen sensörü gerilimi düşük (sıra 1 sensör 1)', P0132: 'Oksijen sensörü gerilimi yüksek (sıra 1 sensör 1)', P0133: 'Oksijen sensörü yavaş yanıt veriyor (sıra 1 sensör 1)', P0134: 'Oksijen sensöründe etkinlik yok (sıra 1 sensör 1)',
    P0135: 'Oksijen sensörü ısıtıcısı (sıra 1 sensör 1)', P0136: 'Oksijen sensörü devresi (sıra 1 sensör 2)', P0137: 'Oksijen sensörü gerilimi düşük (sıra 1 sensör 2)', P0138: 'Oksijen sensörü gerilimi yüksek (sıra 1 sensör 2)',
    P0141: 'Oksijen sensörü ısıtıcısı (sıra 1 sensör 2)', P0170: 'Yakıt düzeltmesi (sıra 1)', P0171: 'Karışım çok fakir (sıra 1)', P0172: 'Karışım çok zengin (sıra 1)', P0174: 'Karışım çok fakir (sıra 2)', P0175: 'Karışım çok zengin (sıra 2)',
    P0190: 'Yakıt hattı basınç sensörü devresi', P0191: 'Yakıt hattı basınç sensörü aralık/performans', P0200: 'Enjektör devresi', P0201: '1. silindir enjektör devresi', P0202: '2. silindir enjektör devresi', P0203: '3. silindir enjektör devresi',
    P0204: '4. silindir enjektör devresi', P0217: 'Motor aşırı ısındı', P0234: 'Turbo aşırı basınç yapıyor', P0235: 'Turbo basınç sensörü A devresi', P0243: 'Turbo wastegate selenoidi A', P0299: 'Turbo basıncı düşük',
    P0300: 'Rastgele/birden çok silindirde ateşleme kaçırması', P0301: '1. silindirde ateşleme kaçırması', P0302: '2. silindirde ateşleme kaçırması', P0303: '3. silindirde ateşleme kaçırması', P0304: '4. silindirde ateşleme kaçırması',
    P0305: '5. silindirde ateşleme kaçırması', P0306: '6. silindirde ateşleme kaçırması', P0325: 'Vuruntu sensörü 1 devresi', P0335: 'Krank mili konum sensörü A devresi', P0336: 'Krank mili konum sensörü A aralık/performans',
    P0340: 'Eksantrik mili konum sensörü A devresi', P0341: 'Eksantrik mili konum sensörü A aralık/performans', P0351: 'Ateşleme bobini A devresi', P0352: 'Ateşleme bobini B devresi', P0353: 'Ateşleme bobini C devresi', P0354: 'Ateşleme bobini D devresi',
    P0380: 'Kızdırma bujisi/ısıtıcı devresi A', P0400: 'EGR akışı', P0401: 'EGR akışı yetersiz', P0402: 'EGR akışı fazla', P0403: 'EGR kontrol devresi', P0404: 'EGR kontrolü aralık/performans', P0405: 'EGR sensörü A sinyali düşük',
    P0410: 'İkincil hava enjeksiyon sistemi', P0411: 'İkincil hava enjeksiyonunda yanlış akış', P0420: 'Katalitik konvertör verimi düşük (sıra 1)', P0430: 'Katalitik konvertör verimi düşük (sıra 2)', P0440: 'Yakıt buharı (EVAP) sistemi',
    P0441: 'EVAP sistemi yanlış tahliye akışı', P0442: 'EVAP sisteminde küçük kaçak', P0443: 'EVAP tahliye valfi devresi', P0446: 'EVAP havalandırma kontrol devresi', P0455: 'EVAP sisteminde büyük kaçak', P0456: 'EVAP sisteminde çok küçük kaçak',
    P0460: 'Yakıt seviye sensörü devresi', P0470: 'Egzoz basınç sensörü', P0480: 'Soğutma fanı 1 kontrol devresi', P0500: 'Araç hız sensörü A', P0505: 'Rölanti kontrol sistemi', P0506: 'Rölanti devri beklenenden düşük', P0507: 'Rölanti devri beklenenden yüksek',
    P0520: 'Motor yağ basınç sensörü/müşiri devresi', P0521: 'Motor yağ basınç sensörü aralık/performans', P0522: 'Motor yağ basınç sensörü sinyali düşük', P0524: 'Motor yağ basıncı çok düşük', P0560: 'Sistem gerilimi', P0562: 'Sistem gerilimi düşük', P0563: 'Sistem gerilimi yüksek',
    P0571: 'Fren müşiri A devresi', P0600: 'Seri iletişim hattı', P0601: 'Motor beyni bellek sağlama hatası', P0606: 'Motor beyni işlemci hatası', P0620: 'Alternatör kontrol devresi', P0700: 'Şanzıman kontrol sistemi arıza bildiriyor', P0705: 'Vites konum sensörü devresi',
    P0715: 'Şanzıman giriş/türbin hız sensörü devresi', P0720: 'Şanzıman çıkış hız sensörü devresi', P0730: 'Vites oranı hatalı', P0740: 'Tork konvertörü kavrama devresi', P0750: 'Vites selenoidi A', P2002: 'Partikül filtresi (DPF) verimi düşük (sıra 1)',
    P2015: 'Emme manifoldu kanatçık konum sensörü aralık/performans (sıra 1)', P2135: 'Gaz kelebeği/pedal konum sensörleri A/B uyuşmuyor', P2187: 'Rölantide karışım çok fakir (sıra 1)', P2263: 'Turbo basınç performansı', P2452: 'Partikül filtresi basınç sensörü A devresi',
    P2453: 'Partikül filtresi basınç sensörü A aralık/performans', P2463: 'Partikül filtresinde fazla kurum birikmesi', U0001: 'Yüksek hızlı CAN hattı', U0073: 'A kontrol modülü iletişim hattı kapalı', U0100: 'Motor beyniyle iletişim kayboldu', U0101: 'Şanzıman beyniyle iletişim kayboldu',
    U0121: 'ABS modülüyle iletişim kayboldu', U0140: 'Gövde kontrol modülüyle iletişim kayboldu', U0155: 'Gösterge paneliyle iletişim kayboldu',
  };
  const AREA = { P: 'Motor/şanzıman', C: 'Şasi (fren, direksiyon, süspansiyon)', B: 'Gövde (hava yastığı, konfor)', U: 'Modüller arası iletişim' };
  function describe(code) {
    if (DTC[code]) return DTC[code];
    const own = code[1] === '1' || (code[0] !== 'P' && code[1] === '2') || (code[0] === 'P' && code[1] === '3' && code[2] < '4');
    return `${AREA[code[0]]} – ${own ? 'üreticiye özel kod' : 'açıklaması listede yok'}`;
  }
  const dtcText = (a, b) => 'PCBU'[a >> 6] + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() + hex2(b);

  // ------------------------------------------------------------------ ELM327 cevap çözümü (ATH1, ATS0)
  let proto = 0;                                       // ATDPN: 1-5 eski hatlar, 6-9 ve A-C CAN
  const isCan = () => proto >= 6;
  function toLines(raw) {
    return String(raw).toUpperCase().split(/[\r\n]+/).map((s) => s.replace(/SEARCHING\.*|BUS INIT:?[ .]*(OK)?/g, '').replace(/\s+/g, '')).filter(Boolean);
  }
  /** Cevabı beyin (ECU) başına mesajlara ayırır: [{ ecu, data: [bayt…] }]. CAN'de çok parçalı (ISO-TP) mesajlar birleştirilir. */
  function parse(raw) {
    const out = [], open = {};
    for (const l of toLines(raw)) {
      if (!/^[0-9A-F]+$/.test(l)) continue;            // NODATA, STOPPED, <DATAERROR …
      if (!isCan()) {
        if (l.length < 10 || l.length % 2) continue;
        const b = l.match(/../g).map((x) => parseInt(x, 16));
        out.push({ ecu: hex2(b[2]), data: b.slice(3, -1) });      // 3 bayt başlık, sonda sağlama
        continue;
      }
      const hl = proto === 7 || proto === 9 ? 8 : 3;   // 29 / 11 bit başlık
      if (l.length < hl + 4 || (l.length - hl) % 2) continue;
      const ecu = l.slice(0, hl), b = l.slice(hl).match(/../g).map((x) => parseInt(x, 16)), t = b[0] >> 4;
      if (t === 0) out.push({ ecu, data: b.slice(1, 1 + (b[0] & 15)) });
      else if (t === 1) { const m = { ecu, len: (b[0] & 15) * 256 + b[1], data: b.slice(2), next: 1 }; open[ecu] = m; }
      else if (t === 2 && open[ecu]) {
        const m = open[ecu];
        if ((b[0] & 15) !== (m.next & 15)) { delete open[ecu]; continue; }   // eksik parça: yanlış kod göstermektense atla
        m.next++; m.data.push(...b.slice(1));
        if (m.data.length >= m.len) { out.push({ ecu, data: m.data.slice(0, m.len) }); delete open[ecu]; }
      }
    }
    return out;
  }
  function parseDtcs(raw, mode) {
    const ms = parse(raw).filter((m) => m.data[0] === mode + 0x40);
    const codes = new Set();
    ms.forEach((m) => {
      const d = m.data.slice(isCan() ? 2 : 1);         // CAN'de ikinci bayt kod sayısıdır
      for (let i = 0; i + 1 < d.length; i += 2) if (d[i] || d[i + 1]) codes.add(dtcText(d[i], d[i + 1]));
    });
    return { answered: ms.length > 0, codes: [...codes] };
  }
  /** Başlıksız (ATH0) cevap çözümü: bazı adaptör/araç ikililerinde başlıklı cevap çözülemiyor. "0:", "1:" çok parçalı satırlarını birleştirir. */
  function parseNoHeader(raw, mode) {
    const msgs = [];
    let cur = null;
    String(raw).toUpperCase().split(/[\r\n]+/).map((s) => s.replace(/SEARCHING\.*|BUS INIT:?[ .]*(OK)?/g, '').replace(/\s+/g, '')).filter(Boolean).forEach((l) => {
      const f = l.match(/^([0-9A-F]):([0-9A-F]+)$/);
      if (f) { if (f[1] === '0' || !cur) { cur = []; msgs.push(cur); } cur.push(...(f[2].match(/../g) || []).map((x) => parseInt(x, 16))); return; }
      if (!/^[0-9A-F]+$/.test(l) || l.length <= 3 || l.length % 2) return;     // "00A" gibi uzunluk satırları
      cur = null;
      msgs.push(l.match(/../g).map((x) => parseInt(x, 16)));
    });
    const codes = new Set();
    let answered = false;
    msgs.filter((b) => b[0] === mode + 0x40).forEach((b) => {
      answered = true;
      const d = isCan() ? b.slice(2, 2 + b[1] * 2) : b.slice(1);
      for (let i = 0; i + 1 < d.length; i += 2) if (d[i] || d[i + 1]) codes.add(dtcText(d[i], d[i + 1]));
    });
    return { answered, codes: [...codes] };
  }
  const MODULE = { '7E8': 'motor', '7E9': 'şanzıman', '7EA': 'modül 7EA', '7EB': 'modül 7EB', '7EC': 'hibrit/akü', '7ED': 'modül 7ED', '7EE': 'modül 7EE', '7EF': 'modül 7EF' };
  const modName = (ecu) => MODULE[ecu] || (ecu.length === 8 ? 'modül ' + ecu.slice(-2) : 'modül ' + ecu);
  function parseVin(raw) {
    const ms = parse(raw).filter((m) => m.data[0] === 0x49 && m.data[1] === 2);
    const b = isCan() ? (ms[0] ? ms[0].data.slice(3) : []) : ms.sort((x, y) => x.data[2] - y.data[2]).flatMap((m) => m.data.slice(3));
    const v = b.filter((x) => x > 32 && x < 127).map((x) => String.fromCharCode(x)).join('');
    return v.length === 17 ? v : '';
  }

  // ------------------------------------------------------------------ bağlantı
  const st = { on: false, connecting: null, supported: new Set(), vals: {}, volt: null, vin: '', scan: null };
  const saved = () => { try { return JSON.parse(localStorage.getItem('jarvis.obd')); } catch (_) { return null; } };
  const fail = (m) => Object.assign(new Error(m), { friendly: true });
  const cmd = async (k, ms = 3000) => (await N().komut({ k, ms })).c;

  async function prepare() {
    if (!N()) throw fail('OBD2 modu yalnızca telefonda çalışır.');
    try { await N().hazirla(); } catch (e) {
      const m = String(e.message || e);
      throw fail(/IZIN/.test(m) ? 'Bluetooth izni verilmedi. Telefonun Ayarlar › Uygulamalar › JARVIS › İzinler bölümünden "Yakındaki cihazlar" iznini açın.'
        : /KAPALI/.test(m) ? 'Bluetooth kapalı. Açtıktan sonra yeniden deneyin.' : 'Bu telefonda Bluetooth kullanılamıyor.');
    }
  }
  /** { adres, ad, ble } cihazına bağlanır ve aracı tanır. Aynı anda tek bağlantı denemesi yapılır. */
  function connect(dev) {
    if (!st.connecting) st.connecting = doConnect(dev).finally(() => { st.connecting = null; render(); });
    render();
    return st.connecting;
  }
  async function doConnect(dev) {
    await prepare();
    st.on = false; st.vals = {}; st.supported = new Set(); st.volt = null; st.vin = ''; st.scan = null;
    status(`${dev.ad} cihazına bağlanılıyor…`);
    try { await N().baglan({ adres: dev.adres, ble: !!dev.ble }); } catch (e) {
      console.log('[OBD]', e.message);
      throw fail(`${dev.ad} cihazına bağlanılamadı. Adaptörün takılı ve ışığının yandığından, başka bir uygulamanın (Car Scanner gibi) ona bağlı olmadığından emin olun. Eşleştirme kodu sorulursa genelde 1234 ya da 0000'dır.`);
    }
    try {
      status('Adaptör hazırlanıyor…');
      let id = '';
      try { id = await cmd('ATZ', 5000); } catch (e) { if (/KOPTU/.test(e.message)) throw e; }
      let e0 = '';
      try { e0 = await cmd('ATE0'); } catch (e) { if (/KOPTU/.test(e.message)) throw e; }
      if (!/ELM|OBD|STN|V\d/i.test(id) && !/OK/i.test(e0)) throw fail(`${dev.ad} bir ELM327 OBD2 adaptörü gibi yanıt vermiyor. Listeden doğru cihazı seçin.`);
      for (const k of ['ATL0', 'ATS0', 'ATH1', 'ATAT1', 'ATSP0']) await cmd(k);
      status('Araçla iletişim kuruluyor… (kontak açık olmalı)');
      let r = '';
      try { r = await cmd('0100', 25000); } catch (e) { if (/KOPTU/.test(e.message)) throw e; }
      proto = parseInt((await cmd('ATDPN')).replace(/[^0-9A-F]/gi, '').slice(-1), 16) || 0;
      addSupported(r, 0);
      if (!st.supported.size) throw fail('Adaptöre bağlandım ama araç yanıt vermiyor. Kontağı açın ya da motoru çalıştırıp yeniden deneyin.');
      for (let base = 0x20; base <= 0x40 && st.supported.has(base); base += 0x20) addSupported(await ask('01' + hex2(base)), base);
      st.vin = parseVin(await ask('0902', 6000));
      st.volt = await readVolt();
      localStorage.setItem('jarvis.obd', JSON.stringify({ adres: dev.adres, ad: dev.ad, ble: !!dev.ble }));
      st.on = true;
      status('');
    } catch (e) {
      N().kes().catch(() => {});
      throw e.friendly ? e : fail('Adaptörle bağlantı koptu. Yeniden deneyin.');
    }
  }
  /** Komut gönderir; cevap gelmezse boş döner, bağlantı koptuysa hata verir. */
  async function ask(k, ms) {
    try { return await cmd(k, ms); } catch (e) { if (/KOPTU/.test(e.message)) { drop(); throw fail('Adaptörle bağlantı koptu.'); } return ''; }
  }
  function addSupported(raw, base) {
    parse(raw).filter((m) => m.data[0] === 0x41 && m.data[1] === base).forEach((m) => {
      for (let i = 0; i < 32; i++) if ((m.data[2 + (i >> 3)] || 0) & (128 >> (i & 7))) st.supported.add(base + i + 1);
    });
  }
  async function readVolt() {
    const m = (await ask('ATRV')).match(/(\d+(?:\.\d+)?)\s*V/i);
    return m ? parseFloat(m[1]) : null;
  }
  function disconnect() { st.on = false; if (N()) N().kes().catch(() => {}); render(); }
  function drop() { if (!st.on) return; st.on = false; status('Adaptörle bağlantı koptu.', 'bad'); render(); }

  // ------------------------------------------------------------------ okuma
  async function readPid(p) {
    const ms = parse(await ask('01' + hex2(p.pid))).filter((m) => m.data[0] === 0x41 && m.data[1] === p.pid && m.data.length >= 2 + p.n);
    if (ms.length) st.vals[p.pid] = p.f(ms[0].data.slice(2)); else delete st.vals[p.pid];   // eski değer güncelmiş gibi kalmasın
  }
  const usable = () => PIDS.filter((p) => st.supported.has(p.pid));
  const fmt = (v, d) => v.toFixed(d).replace('.', ',');

  let scanning = null;
  /** Kayıtlı, bekleyen ve kalıcı arıza kodlarını okur. */
  function scan() {
    if (!scanning) scanning = doScan().finally(() => { scanning = null; render(); });
    render();
    return scanning;
  }
  async function doScan() {
    const raw = [];                                     // ham cevaplar: sorun olursa ekranda görülebilsin
    const q = async (k, ms) => { const r = await ask(k, ms); raw.push(`> ${k}\n${String(r).replace(/[\r\n]+/g, ' ').trim() || '(cevap yok)'}`); return r; };
    const ms = parse(await q('0101')).filter((m) => m.data[0] === 0x41 && m.data[1] === 1 && m.data.length > 2);
    let stored = parseDtcs(await q('03', 8000), 3);
    // İlk sorgu bazen boş döner (araç uyanıyor / hat aranıyor): bir kez daha dene
    if (!stored.answered) { await sleep(400); stored = parseDtcs(await q('03', 12000), 3); }
    let pending = parseDtcs(await q('07', 8000), 7);
    const permanent = parseDtcs(await q('0A', 8000), 0x0A);
    // Başlıklı cevap çözülemediyse başlıksız dene
    if (!stored.answered && !pending.answered) {
      await q('ATH0');
      try {
        const s2 = parseNoHeader(await q('03', 12000), 3), p2 = parseNoHeader(await q('07', 8000), 7);
        if (s2.answered) stored = s2;
        if (p2.answered) pending = p2;
      } finally { await q('ATH1'); }
    }
    const list = [];
    const add = (code, kind) => {
      const x = list.find((y) => y.code === code);
      if (x) { if (!x.kinds.includes(kind)) x.kinds.push(kind); } else list.push({ code, kinds: [kind], text: describe(code) });
    };
    [[stored, 'kayıtlı'], [pending, 'bekleyen'], [permanent, 'kalıcı']].forEach(([r, kind]) => r.codes.forEach((code) => add(code, kind)));
    // Diğer beyinler (şanzıman, ABS, hava yastığı…): standart OBD2 sorgusu yalnızca motor/emisyon kodlarını verir.
    // UDS "arıza kodlarını oku" (19 02) yalnızca okur; kod silmez.
    const uds = await scanUds(q);
    uds.forEach(([code, mod]) => add(code, mod + ' modülü'));
    st.scan = {
      ok: stored.answered || uds.answered, list, mil: ms.length ? ms.some((m) => m.data[2] & 128) : null,
      count: ms.reduce((a, m) => a + (m.data[2] & 127), 0), at: Date.now(), raw: raw.join('\n').slice(-4000),
    };
    return st.scan;
  }
  /** CAN araçlarda tüm beyinlere UDS 19 02 (durum maskesi FF) sorar: [[kod, modül adı]…], .answered */
  async function scanUds(q) {
    const out = [];
    out.answered = false;
    if (!isCan()) return out;
    const ext = proto === 7 || proto === 9;
    const heads = ext ? ['18DB33F1'] : ['7DF', '7E0', '7E1', '7E2', '7E3', '7E4', '7E5', '7E6', '7E7'];
    try {
      for (const h of heads) {
        await q('ATSH' + h);
        const r = await q('1902FF', h === '7DF' || ext ? 5000 : 1500);
        parse(r).filter((m) => m.data[0] === 0x59 && m.data[1] === 2).forEach((m) => {
          out.answered = true;
          for (let i = 3; i + 3 < m.data.length; i += 4) {
            const [a, b, , s] = m.data.slice(i, i + 4);
            if (!(a || b) || !(s & 0x0D)) continue;            // test başarısız / bekleyen / onaylanmış
            const code = dtcText(a, b), mod = modName(m.ecu);
            if (!out.some(([c, md]) => c === code && md === mod)) out.push([code, mod]);
          }
        });
      }
    } catch (e) { if (e.friendly) throw e; } finally {
      await ask(ext ? 'ATSH18DB33F1' : 'ATSH7DF');           // standart OBD2 başlığına geri dön
    }
    return out;
  }
  function scanSummary(s) {
    const lamp = s.mil === null ? '' : s.mil ? 'Motor arıza lambası yanıyor. ' : 'Motor arıza lambası yanmıyor. ';
    if (s.list.length) return lamp + `${s.list.length} arıza kodu bulundu.`;
    // Araç yanıt vermediyse ya da sayaç kod olduğunu söylüyorsa "arıza yok" denmez
    if (!s.ok || s.count) return lamp + (s.count ? `Araç ${s.count} kod bildiriyor ama kodlar okunamadı.` : 'Araç arıza kodu sorgusuna yanıt vermedi.') + ' Yeniden tarayın.';
    return lamp + 'Motor sisteminde arıza kodu yok.';
  }

  /** Yapay zekâ aracı: gerekirse kayıtlı cihaza bağlanır, istenen bilgileri metin olarak döner (şasi numarası verilmez). */
  async function forAI(what) {
    try {
      if (st.connecting) await st.connecting;
      if (!st.on) {
        const d = saved();
        if (!d) { open(); return 'Henüz OBD2 cihazı seçilmemiş. OBD2 ekranını açtım; kullanıcı listeden adaptörünü seçmeli.'; }
        await connect(d);
      }
      const out = [];
      if (what !== 'codes') {
        st.volt = await readVolt();
        for (const p of usable()) await readPid(p);
        out.push('Canlı veriler:', ...usable().filter((p) => p.pid in st.vals).map((p) => `${p.ad}: ${fmt(st.vals[p.pid], p.ond)} ${p.birim}`));
        if (st.volt) out.push(`Akü gerilimi: ${fmt(st.volt, 1)} V`);
      }
      if (what !== 'data') {
        const s = await scan();
        out.push('Arıza taraması: ' + scanSummary(s), ...s.list.map((c) => `${c.code} (${c.kinds.join(', ')}): ${c.text}`));
      }
      render();
      return out.join('\n');
    } catch (e) { status(e.message, 'bad'); return 'OBD2 okunamadı: ' + e.message; }
  }

  // ------------------------------------------------------------------ ekran
  const visible = () => !el('obd').classList.contains('hidden') && document.visibilityState === 'visible';
  function status(t, cls = '') { el('obdStatus').textContent = t; el('obdStatus').className = 'status-line ' + cls; }
  const GAUGES = [
    { id: 'spd', pid: 0x0D, ad: 'HIZ', birim: 'km/s', max: 220 }, { id: 'rpm', pid: 0x0C, ad: 'DEVİR', birim: 'd/dk', max: 7000, warn: (v) => v > 5500 },
    { id: 'tmp', pid: 0x05, ad: 'HARARET', birim: '°C', max: 130, warn: (v) => v >= 108 }, { id: 'lod', pid: 0x04, ad: 'MOTOR YÜKÜ', birim: '%', max: 100 },
    { id: 'thr', pid: 0x11, ad: 'GAZ', birim: '%', max: 100 }, { id: 'vlt', ad: 'AKÜ', birim: 'V', max: 16, ond: 1, warn: (v) => v < 11.8 || v > 15.2 },
  ];
  const RING = 2 * Math.PI * 34;
  function buildGauges() {
    el('obdGauges').innerHTML = GAUGES.map((g) => `<div class="gauge" id="og_${g.id}"><div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="g-bg"/>` +
      `<circle cx="40" cy="40" r="34" class="g-fg" stroke-dasharray="${RING}" stroke-dashoffset="${RING}"/></svg><b>—</b></div><span>${g.ad}</span><small>${g.birim}</small></div>`).join('');
  }
  function row(k, v) {
    const d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('b');
    d.className = 'sys-row'; a.textContent = k; b.textContent = v; d.append(a, b);
    return d;
  }
  function render() {
    if (!el('obdLive')) return;
    el('obdDot').className = 'dot ' + (st.on ? 'ok' : st.connecting ? 'busy' : '');
    el('obdText').textContent = st.on ? 'BAĞLI' : st.connecting ? 'BAĞLANIYOR' : 'KAPALI';
    const last = saved();
    el('obdLast').hidden = !last;
    if (last) el('obdLast').textContent = 'BAĞLAN: ' + last.ad;
    el('obdLive').hidden = !st.on;
    el('obdPick').hidden = st.on || !!st.connecting;
    if (!st.on) return;
    GAUGES.forEach((g) => {
      const v = g.pid ? st.vals[g.pid] : st.volt, has = v !== undefined && v !== null, box = el('og_' + g.id);
      box.querySelector('b').textContent = has ? fmt(v, g.ond || 0) : '—';
      box.querySelector('.g-fg').style.strokeDashoffset = RING * (1 - (has ? Math.max(0, Math.min(1, v / g.max)) : 0));
      box.classList.toggle('warn', !!(has && g.warn && g.warn(v)));
    });
    const shown = GAUGES.map((g) => g.pid);
    el('obdRows').replaceChildren(...usable().filter((p) => !shown.includes(p.pid) && p.pid in st.vals).map((p) => row(p.ad, `${fmt(st.vals[p.pid], p.ond)} ${p.birim}`)),
      ...(st.vin ? [row('Şasi numarası', st.vin)] : []));
    el('obdScan').disabled = !!scanning;
    el('obdScan').textContent = scanning ? 'TARANIYOR…' : 'HATA KODLARINI TARA';
    renderScan();
  }
  let shownScan;
  function renderScan() {
    if (shownScan === st.scan) return;
    shownScan = st.scan;
    const s = st.scan, info = el('obdScanInfo');
    info.textContent = s ? scanSummary(s) : '';
    info.className = 'status-line ' + (s ? (s.ok && !s.list.length && !s.count && !s.mil ? 'ok' : 'bad') : '');
    el('obdCodes').replaceChildren(...(s ? s.list : []).map((c) => {
      const d = document.createElement('div'), t = document.createElement('div'), m = document.createElement('small'), b = document.createElement('button');
      d.className = 'item dtc'; t.textContent = `${c.code} · ${c.text}`; m.textContent = c.kinds.join(', '); t.appendChild(m);
      b.textContent = '?'; b.title = "JARVIS'e sor";
      b.onclick = () => { close(); OBD.ask(`Aracımda ${c.code} arıza kodu (${c.text}) var. Ne anlama geliyor, olası nedenleri neler, araçla yola devam edebilir miyim?`); };
      d.append(t, b);
      return d;
    }), ...(s && s.raw ? [rawBox(s.raw)] : []));
  }
  // Araçtan gelen ham cevaplar: kod bulunamazsa sorunu anlamak için (kopyalanabilir)
  function rawBox(text) {
    const d = document.createElement('details'), sm = document.createElement('summary'), pre = document.createElement('pre');
    d.className = 'obd-raw';
    sm.textContent = 'Ham cevaplar (sorun bildirmek için)';
    pre.textContent = text;
    pre.style.cssText = 'white-space:pre-wrap;word-break:break-all;font-size:11px;opacity:.75;user-select:text;-webkit-user-select:text;max-height:220px;overflow:auto;margin:6px 0 0';
    sm.style.cssText = 'font-size:12px;opacity:.7;cursor:pointer;margin-top:8px';
    d.append(sm, pre);
    return d;
  }
  const LIKELY = /obd|elm|v-?link|vgate|icar|veepeak|carista|konnwei|kw9|viecar|scan/i;
  let listing = false;
  async function listDevices(search) {
    if (listing) return;
    listing = true;
    el('obdFind').disabled = true;
    try {
      await prepare();
      if (search) status('Çevredeki cihazlar aranıyor… (10 sn)');
      const l = ((await N().cihazlar({ tara: search })).cihazlar || []).sort((a, b) => LIKELY.test(b.ad) - LIKELY.test(a.ad));
      if (!st.on && !st.connecting) status(l.length ? 'OBD2 adaptörünüzü seçin:' : 'Cihaz bulunamadı. Adaptörü araca takıp CİHAZ ARA\'ya dokunun.');
      el('obdDevs').replaceChildren(...l.map((d) => {
        const r = document.createElement('button');
        r.className = 'obd-dev' + (LIKELY.test(d.ad) ? ' likely' : '');
        const a = document.createElement('b'), b = document.createElement('small');
        a.textContent = d.ad; b.textContent = [d.esli ? 'eşleştirilmiş' : 'yeni', d.ble ? 'Bluetooth LE' : 'Bluetooth'].join(' · ');
        r.append(a, b);
        r.onclick = () => start(d);
        return r;
      }));
    } catch (e) { status(e.message, 'bad'); } finally { listing = false; el('obdFind').disabled = false; }
  }
  async function start(d) {
    try { await connect(d); } catch (e) { status(e.message, 'bad'); listDevicesQuiet(); return; }
    poll();
    try { await scan(); } catch (_) {}
  }
  // Hata yazısını silmeden cihaz listesini doldurur
  async function listDevicesQuiet() { const t = el('obdStatus').textContent; await listDevices(false); status(t, 'bad'); }

  let polling = false;
  async function poll() {
    if (polling) return;
    polling = true;
    try {
      let i = 0;
      while (st.on && visible()) {
        if (scanning) { await sleep(200); continue; }
        const all = usable(), slow = all.filter((p) => !FAST.includes(p.pid));
        for (const p of all.filter((x) => FAST.includes(x.pid))) await readPid(p);
        if (i % (slow.length + 1) < slow.length) await readPid(slow[i % (slow.length + 1)]); else st.volt = await readVolt();
        i++;
        render();
        await sleep(30);
      }
    } catch (e) { console.log('[OBD]', e.message); } finally { polling = false; }
  }

  function open() { OBD.show(); }
  function close() { OBD.hide(); }
  /** Ekran açılınca: bağlıysa okumaya devam eder, değilse son cihaza bağlanır, o da yoksa liste gösterir. */
  function opened() {
    render();
    if (st.on) { poll(); return; }
    if (st.connecting) return;
    const d = saved();
    if (d) start(d); else listDevices(false);
  }
  function init() {
    buildGauges();
    if (N()) N().addListener('koptu', drop);
    render();
    el('obdLast').onclick = () => { const d = saved(); if (d) start(d); };
    el('obdSay').onclick = async () => { const b = el('obdSay'); b.disabled = true; try { OBD.say(await sayData(ALL)); } catch (e) { status(e.message, 'bad'); } finally { b.disabled = false; } };
    el('obdFind').onclick = () => listDevices(true);
    el('obdScan').onclick = () => scan().catch((e) => status(e.message, 'bad'));
    el('obdOff').onclick = () => { disconnect(); listDevices(false); };
    document.addEventListener('visibilitychange', () => { if (st.on && visible()) poll(); });
  }

  // ------------------------------------------------------------------ sesli / yazılı komutlar
  // Telefonda hemen yapılır, yapay zekâya gitmez: araçta internet çekmese de çalışır.
  /** Ekranı açar, gerekirse son cihaza bağlanır. Cihaz seçilmemişse hata verir (ekranda liste açıktır). */
  async function ensure() {
    if (st.on) return;
    if (!st.connecting) {
      const d = saved();
      open();                                          // kayıtlı cihaz varsa bağlanmayı da başlatır
      if (!d) throw fail('Henüz OBD2 cihazı seçilmemiş. Ekrandaki listeden adaptörünüzü seçin.');
    }
    await st.connecting;
  }
  const SAY = {                                        // sesli okunuş
    0x0D: (v) => `Hız saatte ${fmt(v, 0)} kilometre`, 0x0C: (v) => `Motor devri ${fmt(v, 0)}`, 0x05: (v) => `Motor suyu ${fmt(v, 0)} derece${v >= 108 ? ', bu yüksek' : ''}`,
    0x5C: (v) => `Motor yağı ${fmt(v, 0)} derece`, 0x2F: (v) => `Yakıt seviyesi yüzde ${fmt(v, 0)}`, volt: (v) => `Akü ${fmt(v, 1)} volt`,
  };
  const ALL = [0x0D, 0x0C, 0x05, 0x5C, 0x2F, 'volt'];
  const NAMES = { 0x0D: 'hız', 0x0C: 'motor devri', 0x05: 'motor suyu sıcaklığı', 0x2F: 'yakıt seviyesi', volt: 'akü gerilimi' };
  async function sayData(keys) {
    const out = [];
    for (const k of keys) {
      if (k === 'volt') { st.volt = await readVolt(); if (st.volt) out.push(SAY.volt(st.volt)); continue; }
      if (!st.supported.has(k)) continue;
      await readPid(PIDS.find((p) => p.pid === k));
      if (k in st.vals) out.push(SAY[k](st.vals[k]));
    }
    render();
    if (out.length) return out.join('. ') + '.';
    return keys.length === 1 ? `Araç ${NAMES[keys[0]]} bilgisini vermiyor.` : 'Araçtan veri alınamadı.';
  }
  async function sayScan() {
    const s = await scan(), more = s.list.length - 4;
    return [scanSummary(s), ...s.list.slice(0, 4).map((c) => `${c.code}: ${c.text}.`), ...(more > 0 ? [`Diğer ${more} kod ekranda.`] : [])].join(' ');
  }
  const doing = (label, f) => ({ label, run: async () => { try { await ensure(); return await f(); } catch (e) { status(e.message, 'bad'); return e.message; } } });

  const OBDW = "(?:o ?b ?d|o ?be ?de)(?: ?(?:2|iki|ii|ıı))?(?:['’ ]?y?[iıea])?";
  const MODE_RE = new RegExp(`^(?:${OBDW}(?:\\s+(?:mod|ekran|bağlantı)\\S*)?|(?:araç|araba)\\s+(?:mod|ekran)\\S*|(?:araca|arabaya))\\s*(aç|geç|gir|başlat|çalıştır|bağlan|göster|kapat|durdur|kes|çık)?$`);
  const DO = '(?:tara|oku|bak|göster|söyle|listele|kontrol et|var mı|neler|nedir|ver|getir)(?=\\s|$)';
  const CODE_RE = new RegExp(`(?:^|\\s)(?:hata|arıza) ?kod\\S*\\s(?:.*\\s)?${DO}|^(?:arızaları|aracı|arabayı)\\s+(?:tara|kontrol et)$|^(?:araçta|arabada|aracımda|arabamda)\\s+(?:bir\\s+)?(?:arıza|hata)\\s+var mı$`);
  const DATA_RE = new RegExp(`^(?:araç|aracın|aracımın|araba|arabanın|arabamın|${OBDW})\\s+(?:veri|bilgi|değer|durum)\\S*\\s+(?:${DO}|nasıl$)`);
  const ONE = [[0x0D, 'hız|hızım|hızımız|hızı'], [0x0C, 'devir|devri|motor devri|motor devir'], [0x05, 'hararet|harareti|motor suyu|motor suyu sıcaklığı|motor sıcaklığı|motorun sıcaklığı|su sıcaklığı'],
    [0x2F, 'yakıt|yakıtım|yakıt seviyesi|yakıt durumu'], ['volt', 'akü|akü voltajı|akü gerilimi|akü durumu|akünün durumu']]
    .map(([k, n]) => [k, new RegExp(`^(?:(?:aracın|arabanın|aracımın|arabamın|şu an|şu anki)\\s+)?(?:${n})\\s+(?:şu an\\s+)?(?:kaç|kaçta|ne kadar|nedir|nasıl|ne durumda|söyle|oku|kaç derece|kaç volt)(?:\\s+(?:kaldı|var))?$`)]);

  /** { text } hemen söylenir; { label, run } ise run() bitince dönen metin söylenir. Araçla ilgisi yoksa null. */
  function command(text) {
    const t = text.toLocaleLowerCase('tr-TR').replace(/[.,!?]/g, '').replace(/\s+(lütfen|bakalım)$/, '').trim();
    if (t.split(/\s+/).length > 7) return null;
    const m = t.match(MODE_RE);
    if (m && (m[1] || !/^(araca|arabaya)$/.test(t))) {
      if (/kapat|durdur|kes|çık/.test(m[1] || '')) { close(); disconnect(); return { text: 'OBD2 modunu kapattım.' }; }
      if (m[1] !== 'bağlan') { open(); return { text: 'OBD2 modu açıldı.' }; }
      return doing('OBD2 cihazına bağlanılıyor', async () => { open(); return 'Araca bağlandım.'; });
    }
    if (CODE_RE.test(t)) return doing('Hata kodları taranıyor', async () => { open(); return sayScan(); });
    if (DATA_RE.test(t)) return doing('Araç verileri okunuyor', async () => { open(); return sayData(ALL); });
    // "Hız kaç", "yakıt ne kadar": yalnızca OBD2 kullanılıyorsa araca sorulur, yoksa normal soru sayılır
    const one = (st.on || saved()) && ONE.find(([, re]) => re.test(t));
    return one ? doing('Araç verisi okunuyor', () => sayData([one[0]])) : null;
  }

  return { init, opened, command, forAI, active: () => st.on && visible(), show() {}, hide() {}, ask() {}, say() {},
    _t: { parse, parseDtcs, parseNoHeader, parseVin, describe, st, connect, scan, scanSummary, setProto: (p) => { proto = p; } } };
})();
