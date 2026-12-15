/* JARVIS mobil – rehber: söylenen adı telefondaki kişiyle eşleştirme, arama ve mesaj.
   Eşleştirme telefonda yapılır; rehberin tamamı yapay zekâya gönderilmez. */
'use strict';

const REH = (() => {
  const R = () => ((window.Capacitor && window.Capacitor.Plugins) || {}).Rehber;
  const IZIN_YOK = 'Rehber izni verilmedi. Telefonun Ayarlar › Uygulamalar › JARVIS › İzinler bölümünden Kişiler iznini açmalısınız.';

  // ------------------------------------------------------------------ ad eşleştirme
  const ascii = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o')
    .replace(/ş/g, 's').replace(/ü/g, 'u').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // "annem", "anneciğim" → "anne"
  const KIN = /^(anneanne|babaanne|anne|baba|abla|abi|agabey|kardes|teyze|amca|dayi|hala|dede|nine|yenge|eniste|kuzen|hoca|es|koca|kari|ogl|kiz)(c[iu][gm][a-z]*|[iu]?m)?$/;
  const kin = (t) => { const m = t.match(KIN); return m ? m[1] : null; };
  const CASE = /^(y?[iuae]|n?[iu]n|y?l[ae])$/;          // "Ali'yi", "Ayşe'ye", "Ahmet'in", "Ali'yle"

  /** Söylenen ad → kelimeler. Kesme işaretinden sonraki ek atılır: "Ali'yi" → "ali", "Ali yi" → "ali". */
  function tokens(name) {
    return ascii(String(name || '').replace(/['’`][a-zçğıöşü]*/gi, ' ')).split(' ').filter((t, i) => t && !(i && CASE.test(t)));
  }
  /** Kelime puanı: 3 aynı, 2 aynı akrabalık adı ya da ek almış hâli, 0 uyuşmaz. */
  function wordScore(q, n, suffix) {
    if (q === n) return 3;
    const kn = kin(n);
    if (kn && kin(q) === kn) return 2;
    if (!suffix) return 0;
    if (n.length >= 3 && q.startsWith(n) && CASE.test(q.slice(n.length))) return 2;
    // "annemi", "kardeşime"
    const bare = q.replace(/[iuae]$/, '');
    return kn && bare !== q && kin(bare) === kn ? (bare === n ? 2.5 : 2) : 0;
  }
  /** Kişi adının sorguya uyumu; sorgudaki her kelime kişide bulunmalı. Adın tamamı söylendiyse puan yükselir. */
  function nameScore(qs, name, suffix) {
    const ns = ascii(name).split(' ').filter(Boolean), used = new Set();
    let sum = 0;
    for (let i = 0; i < qs.length; i++) {
      let best = 0, at = -1;
      ns.forEach((n, j) => { const s = used.has(j) ? 0 : wordScore(qs[i], n, suffix && i === qs.length - 1); if (s > best) { best = s; at = j; } });
      if (!best) return 0;
      used.add(at); sum += best;
    }
    return qs.length ? sum / qs.length + (used.size === ns.length ? 10 : 0) : 0;
  }
  const last10 = (no) => String(no).replace(/\D/g, '').slice(-10);
  const isMobile = (p) => /^5\d{9}$/.test(last10(p.numara));

  /** Rehber satırlarından en iyi eşleşen kişiler: [{ ad, numara }]. Birden fazlaysa kime olduğu belirsizdir. */
  function match(rows, name, suffix = false) {
    const qs = tokens(name);
    if (!qs.length) return [];
    if (/['’`]/.test(name)) suffix = false;              // "Selime'yi": ek zaten ayrıldı, "Selim" sayılmasın
    let top = 0;
    let people = new Map();
    for (const r of rows) {
      const s = nameScore(qs, r.ad, suffix);
      if (!s || s < top) continue;
      if (s > top) { top = s; people = new Map(); }
      if (!people.has(r.id)) people.set(r.id, { ad: r.ad, nums: [] });
      people.get(r.id).nums.push(r);
    }
    const out = [], seen = new Set();
    for (const p of people.values()) {
      // Numara sırası: kullanıcının seçtiği varsayılan → cep → ilk kayıtlı
      const n = p.nums.find((x) => x.varsayilan) || p.nums.find(isMobile) || p.nums.find((x) => x.cep) || p.nums[0];
      const mob = p.nums.find((x) => x.varsayilan && isMobile(x)) || p.nums.find(isMobile) || n;
      if (seen.has(last10(n.numara))) continue;           // aynı kişi iki hesapta kayıtlı
      seen.add(last10(n.numara));
      out.push({ ad: p.ad, numara: n.numara, cep: mob.numara });
    }
    return out;
  }
  async function find(name, suffix = false) {
    if (!R()) throw new Error('Rehber yalnızca telefonda çalışır.');
    let rows;
    try { rows = (await R().kisiler()).kisiler || []; } catch (e) { throw new Error(/IZIN/.test(e.message || '') ? IZIN_YOK : 'Rehber okunamadı: ' + (e.message || e)); }
    return match(rows, name, suffix);
  }

  /** WhatsApp için uluslararası biçim; ülke kodu yoksa Türkiye kabul edilir. */
  function intl(no) {
    const s = String(no).replace(/[^\d+]/g, '');
    if (s.startsWith('+')) return s.slice(1);
    if (s.startsWith('00')) return s.slice(2);
    if (/^0\d{10}$/.test(s)) return '9' + s;
    if (/^\d{10}$/.test(s)) return '90' + s;
    return s;
  }

  // ------------------------------------------------------------------ işlemler
  // Sonuç: { text } yapay zekâya gider; { done } varsa iş başka ekranda sürüyor, tur burada biter ve JARVIS konuşmaz.
  const cleanNo = (no) => String(no || '').replace(/[^\d+*#]/g, '');
  async function resolve(a) {
    if (!a.name) {
      const no = cleanNo(a.number);
      return no ? { p: { ad: no, numara: no, cep: no } } : { text: 'Kişi adı ya da numara verilmedi; kullanıcıya sor.' };
    }
    const l = await find(a.name);
    if (!l.length) return { text: `Rehberde "${a.name}" bulunamadı. Kullanıcıya rehberde hangi adla kayıtlı olduğunu sor.` };
    if (l.length > 1) return { text: `Birden fazla kişi uyuyor: ${l.slice(0, 6).map((p) => p.ad).join(', ')}. Hangisi olduğunu kullanıcıya sor, sonra tam adla yeniden çağır.` };
    return { p: l[0] };
  }
  async function dial(p) {
    const r = await R().ara({ numara: cleanNo(p.numara) });
    return r.arandi ? `${p.ad} aranıyor.` : `Arama izni olmadığı için tuş takımını ${p.ad} ile açtım; arama tuşuna basmanız yeterli.`;
  }
  async function call(a) {
    if (!R()) return { text: 'Arama yalnızca telefonda çalışır.' };
    const r = await resolve(a);
    if (!r.p) return r;
    // Rehberde olmayan bir numara doğrudan aranmaz (yanlış duyulmuş olabilir): tuş takımı açılır
    if (!a.name) {
      const no = r.p.numara;
      openExternal('tel:' + encodeURIComponent(no));
      return { text: 'Tuş takımı açıldı.', done: `Tuş takımını ${no} ile açtım; arama tuşuna basmanız yeterli.` };
    }
    const t = await dial(r.p);
    return { text: t, done: t };
  }
  async function message(a) {
    if (!R()) return { text: 'Mesaj yalnızca telefonda çalışır.' };
    const text = String(a.text || '').trim();
    if (!text) return { text: 'Mesaj metni boş; kullanıcıya ne yazılacağını sor.' };
    const r = await resolve(a);
    if (!r.p) return r;
    const wa = a.app !== 'sms';
    try {
      if (wa) await R().whatsapp({ numara: intl(r.p.cep), metin: text });
      else await R().sms({ numara: cleanNo(r.p.cep), metin: text });
    } catch (e) { return { text: (e.message || String(e)) + (wa ? '. SMS ile göndermeyi öner.' : '') }; }
    return { text: 'Mesaj ekranı dolduruldu.', done: `${r.p.ad} için ${wa ? 'WhatsApp' : 'SMS'} mesajını yazdım: "${text}". Göndermek için gönder tuşuna basmanız yeterli.` };
  }

  /** "annemi ara", "Ali'yi arar mısın": tek bir kişiyle kesin eşleşirse hemen arar; değilse null döner, komut yapay zekâya gider. */
  const CALL_RE = /^(.{2,40}?[ıiuü])\s+(?:telefonla\s+)?(?:ara|arar mısın|arasana|arayıver)(?:\s+(?:lütfen|bakalım))?$/;
  async function command(text) {
    if (!R()) return null;
    const t = text.toLocaleLowerCase('tr-TR').replace(/[.,!?]/g, '').trim().match(CALL_RE);
    if (!t || t[1].split(/\s+/).length > 4) return null;
    const l = await find(t[1], true);
    return l.length === 1 ? dial(l[0]) : null;
  }

  return { match, intl, find, call, message, command, CALL_RE };
})();
