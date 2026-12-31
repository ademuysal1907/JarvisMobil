/* JARVIS mobil – MP3 çalar.
   Telefonda: Android'in kendi oynatıcısı (Muzik eklentisi) çalar; ses tanıma başlayınca durmaz.
   Telefondaki müzikler otomatik taranıp listeye eklenir; "MP3 EKLE" ile başka dosyalar da eklenebilir.
   Tarayıcıda (önizleme): HTML ses öğesi + IndexedDB.
   Sesle: "müzik çal", "değiştir" / "sonraki şarkı", "önceki şarkı", "müziği durdur", "<ad> çal". */
'use strict';
const MUS = (() => {
  const el = (id) => document.getElementById(id);
  const N = () => (window.JB && JB.isNative() && JB.P().Muzik) || null;
  let tracks = [];                 // { id, name, size, local }
  let idx = -1, isOn = false, pos = 0, dur = 0;
  let vol = 1, ducked = false, duckTimer = null, curVol = 1;
  let shuffle = localStorage.getItem('mus.shuffle') === '1';
  let repeatOne = localStorage.getItem('mus.repeat') === 'one';
  const hidden = new Set(JSON.parse(localStorage.getItem('mus.gizli') || '[]'));   // listeden kaldırılan telefon şarkıları
  const api = { onState: null, open: null };

  // ================================================================ arka uç: telefon (yerel oynatıcı)
  const native = {
    async list(ask) {
      const n = N();
      const own = ((await n.liste()).parcalar || []).map((t) => ({ ...t, local: true }));
      let dev = [], izin = true;
      try { const r = await n.tara({ izinIste: !!ask }); dev = r.parcalar || []; izin = r.izin; } catch (_) {}
      api.izin = izin;
      return own.concat(dev);
    },
    async pick() { return (await N().sec()).eklenen || 0; },
    remove: (id) => N().sil({ id }),
    async play(id) { await N().cal({ id }); return true; },
    resume: () => N().devam(),
    pause: () => N().duraklat(),
    stop: () => N().dur(),
    seek: (s) => N().konum({ ms: Math.round(s * 1000) }),
    setVol: (v) => N().ses({ v }),
    async status() { const s = await N().durum(); return { playing: s.playing, pos: s.pos / 1000, dur: s.dur / 1000 }; },
    listen(fn) { N().addListener('durum', (e) => fn(e.tip)); },
  };

  // ================================================================ arka uç: tarayıcı (önizleme)
  const web = (() => {
    const audio = new Audio();
    let url = null, dbp = null, cb = null;
    const D = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('jarvis-muzik', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('veri'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    audio.addEventListener('play', () => cb && cb('caliyor'));
    audio.addEventListener('pause', () => cb && !audio.ended && cb('durdu'));
    audio.addEventListener('ended', () => cb && cb('bitti'));
    return {
      async list() {
        const d = await D();
        return (await req(d.transaction('meta').objectStore('meta').getAll())).sort((a, b) => a.id - b.id).map((t) => ({ id: 'w' + t.id, name: t.name, size: t.size, local: true }));
      },
      pick() { el('musFile').click(); return null; },
      async addFiles(files) {
        const d = await D();
        let n = 0;
        for (const f of files) {
          if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(f.name)) continue;
          const id = Date.now() * 100 + n;
          await new Promise((res, rej) => {
            const t = d.transaction(['meta', 'veri'], 'readwrite');
            t.objectStore('veri').put(f, id);
            t.objectStore('meta').put({ id, name: f.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || 'Şarkı', size: f.size });
            t.oncomplete = res; t.onerror = () => rej(t.error);
          });
          n++;
        }
        return n;
      },
      async remove(id) {
        const d = await D(), k = Number(id.slice(1));
        await new Promise((res) => { const t = d.transaction(['meta', 'veri'], 'readwrite'); t.objectStore('meta').delete(k); t.objectStore('veri').delete(k); t.oncomplete = res; t.onerror = res; });
      },
      async play(id) {
        const d = await D();
        const blob = await req(d.transaction('veri').objectStore('veri').get(Number(id.slice(1))));
        if (!blob) return false;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        audio.src = url;
        await audio.play().catch(() => {});
        return true;
      },
      resume: () => audio.play().catch(() => {}),
      pause: () => audio.pause(),
      stop() { audio.pause(); audio.removeAttribute('src'); },
      seek(s) { audio.currentTime = s; },
      setVol(v) { audio.volume = v; },
      status: async () => ({ playing: !!audio.src && !audio.paused && !audio.ended, pos: audio.currentTime || 0, dur: audio.duration || 0 }),
      listen(fn) { cb = fn; },
    };
  })();

  const B = () => (N() ? native : web);

  // ================================================================ liste
  async function refresh(ask = false) {
    const cur = tracks[idx];
    try { tracks = (await B().list(ask)).filter((t) => !hidden.has(t.id)); } catch (e) { console.log('[MÜZİK] liste okunamadı', e); }
    idx = cur ? tracks.findIndex((t) => t.id === cur.id) : -1;
    render();
  }
  async function remove(t) {
    if (tracks[idx] && tracks[idx].id === t.id) { await B().stop(); isOn = false; idx = -1; }
    if (t.local) await B().remove(t.id);
    else { hidden.add(t.id); localStorage.setItem('mus.gizli', JSON.stringify([...hidden])); }
    await refresh();
  }

  // ================================================================ çalma
  async function play(i) {
    if (!tracks.length) return false;
    if (i === undefined) {                                   // kaldığı yerden devam
      if (idx >= 0 && !isOn && dur > 0) { await B().resume(); return true; }
      if (isOn) return true;
      i = Math.max(0, tracks.findIndex((t) => t.id === localStorage.getItem('mus.last')));
    }
    idx = ((i % tracks.length) + tracks.length) % tracks.length;
    const tr = tracks[idx];
    pos = 0; dur = 0;
    render();
    try {
      await B().setVol(ducked ? 0.12 : vol); curVol = ducked ? 0.12 : vol;
      if (!(await B().play(tr.id))) throw new Error('Dosya okunamadı');
    } catch (e) {
      console.log('[MÜZİK] çalınamadı', tr.name, e);
      return false;
    }
    localStorage.setItem('mus.last', tr.id);
    setSession(tr);
    poll();
    return true;
  }
  const pause = () => B().pause();
  const toggle = () => (isOn ? pause() : play());
  const played = (ok, t) => (ok ? t + (tracks[idx] ? tracks[idx].name : '') : `"${tracks[idx] ? tracks[idx].name : 'Şarkı'}" çalınamadı; dosya bozuk ya da silinmiş olabilir.`);
  let errs = 0;                                              // art arda çalınamayan şarkı
  function skipBroken() { if (++errs < Math.min(tracks.length, 5)) setTimeout(async () => { if (!(await next())) skipBroken(); }, 800); else errs = 0; }
  function next(auto = false) {
    if (!tracks.length) return Promise.resolve(false);
    if (auto && repeatOne && idx >= 0) return play(idx);
    if (shuffle && tracks.length > 1) { let j; do { j = Math.floor(Math.random() * tracks.length); } while (j === idx); return play(j); }
    return play(idx + 1);
  }
  function prev() {
    if (!tracks.length) return Promise.resolve(false);
    if (pos > 4) { B().seek(0); pos = 0; return Promise.resolve(true); }
    return play(idx - 1);
  }
  // JARVIS dinlerken/konuşurken müzik kısılır, sonra yavaşça eski düzeyine döner
  function duck(on) {
    if (on === ducked) return;
    ducked = on;
    clearInterval(duckTimer);
    const target = on ? 0.12 : vol;
    duckTimer = setInterval(() => {
      const step = on ? 0.15 : 0.08;
      curVol = Math.abs(curVol - target) <= step ? target : curVol + (target > curVol ? step : -step);
      B().setVol(curVol);
      if (curVol === target) clearInterval(duckTimer);
    }, 70);
  }
  function setVolume(v) { vol = Math.max(0.1, Math.min(1, v)); if (!ducked) { curVol = vol; B().setVol(vol); } }

  // Oynatıcı olayları
  function onEvent(tip) {
    if (tip === 'bitti') { isOn = false; next(true).then((ok) => { if (!ok) { changed(); skipBroken(); } }); return; }
    if (tip === 'hata') { isOn = false; changed(); skipBroken(); return; }
    isOn = tip === 'caliyor';
    changed();
    poll();
  }
  let pollTimer = null;
  async function poll() {
    clearTimeout(pollTimer);
    try { const s = await B().status(); isOn = s.playing; pos = s.pos; dur = s.dur; if (pos > 3) errs = 0; } catch (_) {}
    progress();
    if (isOn) pollTimer = setTimeout(poll, 700);
  }
  function setSession(tr) {
    try {
      if (!('mediaSession' in navigator)) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.name, artist: 'JARVIS' });
    } catch (_) {}
  }
  function find(q) {
    const norm = (s) => s.toLocaleLowerCase('tr-TR').replace(/[^a-z0-9çğıöşü ]/g, ' ').replace(/\s+/g, ' ').trim();
    const nq = norm(q);
    if (!nq) return -1;
    let i = tracks.findIndex((t) => norm(t.name).includes(nq));
    if (i < 0) {
      const words = nq.split(' ').filter((w) => w.length > 2);
      let best = 0;
      tracks.forEach((t, k) => { const n = norm(t.name); const s = words.filter((w) => n.includes(w)).length; if (s > best) { best = s; i = k; } });
      if (best < Math.max(1, Math.ceil(words.length / 2))) i = -1;
    }
    return i;
  }

  // ================================================================ arayüz
  const fmt = (s) => (!isFinite(s) || s <= 0 ? '0:00' : Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'));
  const fmtMB = (b) => (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
  let seeking = false;
  function render() {
    const tr = tracks[idx];
    document.body.classList.toggle('mus-on', isOn);
    el('mini').classList.toggle('playing', isOn);
    el('miniTitle').textContent = tr ? tr.name : (tracks.length ? `${tracks.length} şarkı · çalmak için dokunun` : 'MÜZİK · şarkı eklemek için dokunun');
    el('nowTitle').textContent = tr ? tr.name : 'Şarkı seçilmedi';
    el('nowSub').textContent = tracks.length ? `${idx >= 0 ? idx + 1 + ' / ' : ''}${tracks.length} şarkı` : (api.izin === false ? 'Müziklere erişim izni verilmedi' : 'Liste boş');
    document.querySelectorAll('.mus-play').forEach((b) => b.classList.toggle('on', isOn));
    el('musShuffle').classList.toggle('act', shuffle);
    el('musRepeat').classList.toggle('act', repeatOne);
    const list = el('musList');
    list.innerHTML = '';
    if (!tracks.length) {
      list.innerHTML = api.izin === false
        ? '<div class="none">Telefondaki müzikleri bulmam için izin gerekiyor. Aşağıdaki "TELEFONU TARA" düğmesine dokunup izin verin.</div>'
        : '<div class="none">Telefonda müzik bulunamadı. "MP3 EKLE" ile dosya seçebilirsiniz.</div>';
    }
    const frag = document.createDocumentFragment();
    tracks.forEach((t, i) => {
      const d = document.createElement('div');
      d.className = 'item track' + (i === idx ? ' cur' : '');
      d.innerHTML = '<i class="tnum"></i><div></div><button title="Listeden kaldır">✕</button>';
      d.children[0].textContent = i === idx && isOn ? '♪' : String(i + 1);
      d.children[1].textContent = t.name;
      const s = document.createElement('small'); s.textContent = (t.local ? 'Eklenen · ' : '') + fmtMB(t.size); d.children[1].appendChild(s);
      d.children[0].onclick = d.children[1].onclick = () => play(i);
      d.lastChild.onclick = (e) => { e.stopPropagation(); remove(t); };
      frag.appendChild(d);
    });
    list.appendChild(frag);
    progress();
  }
  function progress() {
    const p = dur ? Math.min(1, pos / dur) : 0;
    el('miniProg').style.width = (p * 100).toFixed(2) + '%';
    if (!seeking) el('musSeek').value = Math.round(p * 1000);
    el('musCur').textContent = fmt(pos);
    el('musDur').textContent = fmt(dur);
  }
  function changed() { render(); if (api.onState) api.onState(); }

  function bind() {
    el('miniInfo').onclick = () => api.open && api.open();
    el('miniPrev').onclick = prev;
    el('miniNext').onclick = () => next();
    document.querySelectorAll('.mus-play').forEach((b) => (b.onclick = () => { if (!tracks.length) { if (api.open) api.open(); return; } toggle(); }));
    el('musPrev').onclick = prev;
    el('musNext').onclick = () => next();
    el('musShuffle').onclick = () => { shuffle = !shuffle; localStorage.setItem('mus.shuffle', shuffle ? '1' : '0'); render(); };
    el('musRepeat').onclick = () => { repeatOne = !repeatOne; localStorage.setItem('mus.repeat', repeatOne ? 'one' : 'all'); render(); };
    el('musScan').onclick = async () => {
      el('musScan').textContent = 'TARANIYOR…';
      if (hidden.size) { hidden.clear(); localStorage.removeItem('mus.gizli'); }
      await refresh(true);
      el('musScan').textContent = `${tracks.length} ŞARKI BULUNDU`;
      setTimeout(() => (el('musScan').textContent = 'TELEFONU TARA'), 2500);
    };
    const addBtn = el('musAdd');
    const flash = (t) => { addBtn.textContent = t; setTimeout(() => (addBtn.textContent = 'MP3 EKLE'), 2500); };
    addBtn.onclick = async () => {
      try {
        const n = await B().pick();
        if (n === null) return;                  // tarayıcı: dosya penceresi açıldı
        await refresh();
        flash(n ? `${n} ŞARKI EKLENDİ` : 'DOSYA SEÇİLMEDİ');
      } catch (e) { flash('EKLENEMEDİ'); }
    };
    el('musFile').onchange = async (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      if (!files.length) return;
      const n = await web.addFiles(files).catch(() => 0);
      await refresh();
      flash(n ? `${n} ŞARKI EKLENDİ` : 'DOSYA SEÇİLMEDİ');
    };
    const sk = el('musSeek');
    sk.addEventListener('input', () => { seeking = true; if (dur) el('musCur').textContent = fmt(dur * sk.value / 1000); });
    sk.addEventListener('change', () => { if (dur) { pos = dur * sk.value / 1000; B().seek(pos); } seeking = false; });
  }

  // ================================================================ sesli komutlar
  // Kısa cümlelerde çalışır; uzun sorular ("müzik çalmak için ne lazım") JARVIS'e gider.
  const M = '(müzi[kğ][a-zçğıöşü]*|muzi[kg][a-zçğıöşü]*|şarkı[a-zçğıöşü]*|sarki[a-zçğıöşü]*|parça[a-zçğıöşü]*|parca[a-zçğıöşü]*)';
  const NEXT_BARE = /^(bunu |şunu |sunu )?(değiştir|degistir|sonraki|sıradaki|siradaki|atla|geç|gec|öbürü|obürü|diğeri|digeri|başkası|baskasi)( bunu| şunu| sunu| lütfen| lutfen)?$/;
  const PREV_BARE = /^(önceki|onceki|geri al|geri dön|geri don|bir önceki)$/;
  const PAUSE_BARE = /^(durdur|duraklat|dur|kapat|sustur)$/;
  const RESUME_BARE = /^(devam|devam et|çal|cal|oynat)$/;
  const norm = (text) => text.toLocaleLowerCase('tr-TR').replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim();
  // Müzik açıkken "Jarvis" demeden de çalışan kısa komutlar ("değiştir", "önceki", "durdur", "devam")
  function quick(text) {
    if (idx < 0) return false;
    const t = norm(text);
    return NEXT_BARE.test(t) || PREV_BARE.test(t) || (isOn && PAUSE_BARE.test(t)) || (!isOn && RESUME_BARE.test(t));
  }
  async function command(text) {
    const t = norm(text);
    if (t.split(' ').length > 7) return null;
    const active = idx >= 0;
    if (new RegExp(`${M} ?(durdur|duraklat|kapat|kes|dursun|sus)`).test(t) || /^(müziği |şarkıyı )?(durdur|duraklat)$/.test(t) || (active && isOn && PAUSE_BARE.test(t))) {
      if (!isOn) return 'Zaten çalan bir şarkı yok.';
      await pause(); return 'Müziği durdurdum.';
    }
    if (new RegExp(`(sonraki|sıradaki|siradaki|diğer|diger|başka|baska|öbür) ${M}|${M} ?(geç|gec|değiştir|degistir|atla)`).test(t) || (active && NEXT_BARE.test(t))) {
      if (!tracks.length) return null;
      return played(await next(), 'Sıradaki şarkı: ');
    }
    if (new RegExp(`(önceki|onceki|geçen|gecen) ${M}`).test(t) || (active && PREV_BARE.test(t))) {
      if (!tracks.length) return null;
      return played(await play(idx - 1), 'Önceki şarkı: ');
    }
    if (new RegExp(`${M} ?(sesini )?(kıs|kis|azalt)`).test(t)) { setVolume(vol - 0.25); return 'Müziğin sesini kıstım.'; }
    if (new RegExp(`${M} ?(sesini )?(aç|ac|yükselt|yukselt|artır|artir)$`).test(t) && /ses/.test(t)) { setVolume(vol + 0.25); return 'Müziğin sesini açtım.'; }
    const m = t.match(/^(.*?)\s*(çal|cal|oynat|aç|ac|başlat|baslat|devam et|devam)\s*(bakalım|lütfen|lutfen)?$/);
    if (m) {
      const what = m[1].replace(new RegExp(`(^|\\s)${M}($|\\s)`, 'g'), ' ').replace(/\b(bir|biraz|bana|bize|şu|su|bu|listeden|rastgele|karışık|karisik)\b/g, ' ').replace(/'?(yı|yi|yu|yü|ı|i|u|ü|nı|ni)$/, '').trim();
      const generic = new RegExp(`(^|\\s)${M}($|\\s)`).test(m[1]) || !m[1].trim();
      if (!generic && !what) return null;
      if (what) {
        if (!tracks.length) await refresh();
        const i = find(what);
        if (i >= 0) return played(await play(i), 'Çalıyorum: ');
        if (!generic) return null;              // "kapıyı aç" gibi: müzikle ilgisi yok
      }
      if (!new RegExp(M).test(t) && !(RESUME_BARE.test(t) && active && !isOn)) return null;
      if (!tracks.length) await refresh(true);
      if (!tracks.length) return 'Telefonda çalacak şarkı bulamadım. Müzik çubuğuna dokunup MP3 ekleyebilirsiniz.';
      return played(await (/rastgele|karışık|karisik/.test(t) ? play(Math.floor(Math.random() * tracks.length)) : play()), 'Çalıyorum: ');
    }
    return null;
  }

  Object.assign(api, {
    async init() {
      bind();
      B().listen(onEvent);
      // v1.9'da şarkılar tarayıcı deposunda tutuluyordu; artık telefon taranıyor, eski depo silinir
      if (N()) try { indexedDB.deleteDatabase('jarvis-muzik'); } catch (_) {}
      await refresh(false);
      // İlk açılışta (izin yoksa) bir kez izin isteyip telefonu tarar
      if (N() && api.izin === false && !localStorage.getItem('mus.izinSoruldu')) {
        localStorage.setItem('mus.izinSoruldu', '1');
        setTimeout(() => refresh(true), 2500);
      }
    },
    playing: () => isOn, duck, command, quick, pause, render, refresh,
  });
  return api;
})();
