/* JARVIS mobil – arayüz: konuşma, mikrofon, seslendirme, ayarlar. */
'use strict';

const $ = (id) => document.getElementById(id);
const S = { state: 'idle', busy: false, level: 0, target: 0 };
const ripples = []; // durum değişiminde çekirdekten yayılan halkalar
const LABELS = { idle: 'HAZIR', listening: 'DİNLİYORUM', thinking: 'DÜŞÜNÜYORUM', acting: 'ÇALIŞIYORUM', speaking: 'KONUŞUYORUM' };

function setState(st) {
  if (st !== S.state) ripples.push({ t: performance.now(), col: st === 'listening' ? '70,240,165' : (st === 'thinking' || st === 'acting') ? '255,181,71' : '63,215,255' });
  S.state = st;
  if (st === 'speaking' && typeof muteBeep === 'function') muteBeep(false);  // JARVIS'in sesi duyulsun
  duckMusic();
  S.busy = st === 'thinking' || st === 'acting';
  $('coreLabel').textContent = LABELS[st] || st.toUpperCase();
  $('micBtn').classList.toggle('on', st === 'listening');
  $('micBtn').classList.toggle('stop', st === 'speaking' || S.busy);
  if (typeof scheduleWake === 'function') { if (st === 'idle') scheduleWake(900); else stopWake(); }
}

// JARVIS dinlerken / düşünürken / konuşurken ve sohbet sürerken müzik kısılır
function duckMusic() {
  let c = false;
  try { c = convo; } catch (_) {}
  MUS.duck(S.state !== 'idle' || c);
}

// ------------------------------------------------------------------ konuşma günlüğü
function addMsg(kind, text, img) {
  const hint = $('hint');
  if (hint) hint.remove();
  const d = document.createElement('div');
  d.className = 'msg ' + kind;
  if (img) { const i = document.createElement('img'); i.src = img; d.appendChild(i); }
  if (kind === 'jarvis' && typeIn) typeText(d, text);
  else d.insertBefore(document.createTextNode(text), d.firstChild);
  $('log').appendChild(d);
  $('log').scrollTop = $('log').scrollHeight;
  return d;
}
// JARVIS cevapları daktilo gibi yazılır
let typeIn = false;
function typeText(el, text) {
  const node = document.createTextNode('');
  el.insertBefore(node, el.firstChild);
  el.classList.add('typing');
  const step = Math.max(1, Math.ceil(text.length / 90));
  let i = 0;
  (function tick() {
    i = Math.min(text.length, i + step);
    node.data = text.slice(0, i);
    const log = $('log');
    if (log.scrollHeight - log.scrollTop - log.clientHeight < 80) log.scrollTop = log.scrollHeight;
    if (i < text.length) setTimeout(tick, 16); else el.classList.remove('typing');
  })();
}
function restoreLog() {
  JB.history().forEach((m) => {
    if (m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('(Otomatik)')) addMsg('user', m.content);
    else if (m.role === 'assistant' && m.content && !m.tool_calls) addMsg('jarvis', m.content);
  });
}

// ------------------------------------------------------------------ çekirdek animasyonu
const orb = $('orb');
const ctx = orb.getContext('2d');
const dots = Array.from({ length: 140 }, () => ({ a: Math.random() * Math.PI * 2, b: Math.acos(2 * Math.random() - 1), s: 0.2 + Math.random() * 0.8 }));
let t0 = performance.now();
function frame(now) {
  const t = (now - t0) / 1000;
  const W = orb.width = orb.clientWidth * devicePixelRatio, H = orb.height = orb.clientHeight * devicePixelRatio;
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.36;
  if (S.state === 'listening' && Date.now() - micAt < 400) S.target = 0.12 + Math.max(0, Math.min(1, (micDb + 2) / 12)) * 0.8;   // gerçek mikrofon seviyesi
  else if (S.state === 'speaking' || S.state === 'listening') S.target = 0.25 + Math.abs(Math.sin(t * 7) * Math.sin(t * 3.3)) * 0.6;
  else if (S.busy) S.target = 0.18 + Math.sin(t * 4) * 0.08;
  else S.target = 0.05;
  S.level += (S.target - S.level) * 0.15;
  const col = S.state === 'listening' ? '70,240,165' : S.busy ? '255,181,71' : '63,215,255';
  const dpr = devicePixelRatio;
  ctx.clearRect(0, 0, W, H);
  const boot = Math.min(1, t / 1.4), ease = 1 - Math.pow(1 - boot, 3); // açılışta çekirdek büyüyerek belirir
  ctx.save();
  ctx.translate(cx, cy); ctx.scale(ease, ease); ctx.translate(-cx, -cy);
  ctx.globalAlpha = ease;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.55 + S.level * 0.5));
  g.addColorStop(0, `rgba(${col},0.55)`); g.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.2, 0, Math.PI * 2); ctx.fill();

  // Dış HUD halkası: dönen ölçek çizgileri
  const tr = R * 1.5, tickRot = -t * 0.12;
  ctx.strokeStyle = `rgba(${col},0.35)`;
  ctx.lineWidth = 1 * dpr;
  for (let i = 0; i < 72; i++) {
    const a = tickRot + (i / 72) * Math.PI * 2, long = i % 6 === 0;
    const r1 = tr, r2 = tr + (long ? 9 : 4) * dpr;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
  }
  // İnce kesikli halka (ters yöne döner)
  ctx.setLineDash([3 * dpr, 7 * dpr]);
  ctx.strokeStyle = `rgba(${col},0.25)`;
  ctx.beginPath(); ctx.arc(cx, cy, R * 1.38, t * 0.2, t * 0.2 + Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Radar taraması
  const sw = t * 1.6 % (Math.PI * 2);
  const sg = ctx.createConicGradient ? ctx.createConicGradient(sw - 0.9, cx, cy) : null;
  if (sg) {
    sg.addColorStop(0, `rgba(${col},0)`); sg.addColorStop(0.14, `rgba(${col},${0.10 + S.level * 0.15})`); sg.addColorStop(0.143, `rgba(${col},0)`); sg.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(cx, cy, R * 1.36, 0, Math.PI * 2); ctx.fill();
  }
  // Ses dalgası çubukları (konuşurken / dinlerken)
  if (S.level > 0.12) {
    ctx.lineWidth = 2.5 * dpr; ctx.lineCap = 'round';
    const N = 64;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 - Math.PI / 2;
      const amp = (Math.abs(Math.sin(t * 9 + i * 0.7) * Math.cos(t * 4.3 + i * 0.31)) * 0.8 + 0.2) * S.level;
      const r1 = R * 1.12 + R * 0.02, r2 = r1 + amp * R * 0.32;
      ctx.strokeStyle = `rgba(${col},${0.35 + amp * 0.6})`;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
  // Durum değişince yayılan şok dalgası
  for (let i = ripples.length - 1; i >= 0; i--) {
    const k = (now - ripples[i].t) / 900;
    if (k >= 1) { ripples.splice(i, 1); continue; }
    ctx.strokeStyle = `rgba(${ripples[i].col},${(1 - k) * 0.6})`;
    ctx.lineWidth = (3 - k * 2) * dpr;
    ctx.beginPath(); ctx.arc(cx, cy, R * (0.8 + k * 1.1), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.lineWidth = 2 * dpr;
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(${col},${0.5 - i * 0.12})`;
    ctx.beginPath();
    const r = R * (1.05 + i * 0.13 + S.level * 0.08);
    const st = t * (0.4 + i * 0.25) * (i % 2 ? -1 : 1);
    ctx.arc(cx, cy, r, st, st + Math.PI * (1.1 - i * 0.2));
    ctx.stroke();
  }
  const rot = t * 0.35;
  dots.forEach((p) => {
    const x = Math.sin(p.b) * Math.cos(p.a + rot), y = Math.cos(p.b), z = Math.sin(p.b) * Math.sin(p.a + rot);
    const k = R * (0.78 + S.level * 0.25 * p.s);
    ctx.fillStyle = `rgba(${col},${0.25 + (z + 1) * 0.35})`;
    ctx.beginPath(); ctx.arc(cx + x * k, cy + y * k, (1 + (z + 1)) * devicePixelRatio, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();
  drawBg(t, col);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ arka plan parçacıkları
const bg = $('bgfx');
const bctx = bg.getContext('2d');
const motes = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.012, r: 0.5 + Math.random() * 1.6, p: Math.random() * 6 }));
let bgCol = '63,215,255';
function drawBg(t, col) {
  bgCol = col;
  const dpr = Math.min(devicePixelRatio, 2);
  const W = bg.clientWidth * dpr, H = bg.clientHeight * dpr;
  if (bg.width !== W || bg.height !== H) { bg.width = W; bg.height = H; }
  bctx.clearRect(0, 0, W, H);
  const speed = 1 + S.level * 4;
  const pts = motes.map((m) => {
    m.y -= m.v * speed / 60;
    if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
    return { x: m.x * W + Math.sin(t * 0.5 + m.p) * 12 * dpr, y: m.y * H, m };
  });
  // Yakın parçacıklar arasında ince bağlantı çizgileri
  const maxD = 90 * dpr;
  bctx.lineWidth = 0.6 * dpr;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y, d = Math.hypot(dx, dy);
    if (d < maxD) {
      bctx.strokeStyle = `rgba(${bgCol},${(1 - d / maxD) * 0.12})`;
      bctx.beginPath(); bctx.moveTo(pts[i].x, pts[i].y); bctx.lineTo(pts[j].x, pts[j].y); bctx.stroke();
    }
  }
  pts.forEach(({ x, y, m }) => {
    bctx.fillStyle = `rgba(${bgCol},${0.25 + 0.3 * Math.abs(Math.sin(t * 1.3 + m.p))})`;
    bctx.beginPath(); bctx.arc(x, y, m.r * dpr, 0, Math.PI * 2); bctx.fill();
  });
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ seslendirme
let audioEl = null, speakToken = 0;
function stopSpeaking() {
  speakToken++;
  if (audioEl) { try { audioEl.pause(); } catch (_) {} audioEl = null; }
  const T = JB.P().TextToSpeech;
  if (T) T.stop().catch(() => {});
}
function playBlob(blob, token) {
  return new Promise((res) => {
    if (token !== speakToken) return res();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    audioEl = a;
    const done = () => { URL.revokeObjectURL(url); res(); };
    a.onended = done; a.onerror = done;
    a.play().catch(done);
  });
}
async function phoneSpeak(text, token) {
  const T = JB.P().TextToSpeech;
  if (token !== speakToken) return;
  // Telefon motoru bazen "bitti" demiyor: en geç tahmini süre + 4 sn sonra devam et (KONUŞUYORUM'da takılmasın)
  const guard = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 4000 + text.length * 110))]);
  if (T) { try { await guard(T.speak({ text, lang: 'tr-TR', rate: 1.0, pitch: 0.95, volume: 1.0 })); } catch (_) {} return; }
  if (window.speechSynthesis) await guard(new Promise((res) => { const u = new SpeechSynthesisUtterance(text); u.lang = 'tr-TR'; u.onend = res; u.onerror = res; speechSynthesis.speak(u); }));
}

// Piper: telefonun içinde çalışan Türkçe ses (internetsiz, kotasız). Google sesi yoksa telefonun robot sesi yerine bu konuşur.
const PIPER = () => JB.P().Piper;
let piperErr = '';
function b64Blob(b64, type) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type });
}
async function piperBlob(text) {
  const r = await PIPER().konus({ text, hiz: 1.05 });
  return b64Blob(r.wav, 'audio/wav');
}
// Uzun metin cümle cümle üretilir: ilk parça çalarken sonraki hazırlanır, bekleme kısa kalır
function piperParts(text) {
  const sent = sentences(text);
  const out = [];
  for (const s of sent) {
    const t = s.trim();
    if (!t) continue;
    if (out.length && (out[out.length - 1].length + t.length < 160) && out.length > 1) out[out.length - 1] += ' ' + t;
    else out.push(t);
  }
  return out.length ? out : [text];
}
async function piperSpeak(text, token) {
  if (!PIPER()) return false;
  const parts = piperParts(text);
  let next = piperBlob(parts[0]);
  for (let i = 0; i < parts.length; i++) {
    let blob;
    try { blob = await next; } catch (e) {
      piperErr = String(e.message || e);
      console.log('[PIPER] ses üretilemedi', piperErr);
      if (i === 0) return false;
      await phoneSpeak(parts.slice(i).join(' '), token);
      return true;
    }
    if (token !== speakToken) return true;
    next = i + 1 < parts.length ? piperBlob(parts[i + 1]) : null;
    if (next) next.catch(() => {});
    await playBlob(blob, token);
    if (token !== speakToken) return true;
  }
  return true;
}
// Google sesi olmadığında: önce Piper, o da olmazsa telefonun sesi
async function localSpeak(text, token) {
  if (!(await piperSpeak(text, token))) await phoneSpeak(text, token);
}

// Google sesi alınamayınca nedeni (oturumda bir kez) ekrana yazılır
let quotaNoted = false;
let ttsSkipUntil = 0;   // Google sesi bir kez gelmeyince bir süre hiç beklemeden yerleşik sesle konuş
function quotaNote(e) {
  if (quotaNoted) return;
  quotaNoted = true;
  const why = (e && e.quota) || JB.ttsQuotaOff() ? 'Google\'ın ücretsiz ses kotası doldu.'
    : /zaman aşımı/.test(String((e && e.message) || '')) ? 'Google sesi zamanında gelmedi (internet yavaş olabilir).'
    : 'Google sesi alınamadı (' + (JB.ttsError() || (e && e.message) || 'bilinmeyen hata') + ').';
  addMsg('sys', why + (PIPER() ? ' Bu yüzden yerleşik JARVIS sesiyle (Piper) konuşuyorum.' : ' Bu yüzden telefonun kendi sesiyle konuşuyorum.') + ' Ayarlar › SESİ DENE ile ayrıntıyı görebilirsiniz.');
}
// Konuşma bitince dinlemeye dön: "Jarvis" beklemesine düşmeden sohbet sürer
function afterSpeech(token) {
  if (S.busy) return;
  convo = true;
  clearTimeout(wakeTimer);
  setTimeout(() => { if (S.state === 'idle' && token === speakToken && !listening) { stopWake(); keepScreenOn(true); listen(true); } }, 350);
}
async function speak(raw) {
  const c = JB.cfg();
  stopSpeaking();
  const token = speakToken;
  const text = JB.speechText(raw) || 'Tamam.';
  setState('speaking');
  try {
    if (c.voice === 'phone') { await phoneSpeak(text, token); return; }
    if (c.voice === 'piper') { await localSpeak(text, token); return; }
    // Google ses kotası dolduysa ya da az önce gelmediyse boşuna beklemeden yerleşik sesle konuş
    if (navigator.onLine === false) { await localSpeak(text, token); return; }   // internet yok: doğrudan yerleşik ses
    if (JB.ttsQuotaOff() || Date.now() < ttsSkipUntil) { quotaNote(); await localSpeak(text, token); return; }
    const [first, rest] = JB.splitFirst(text);
    // Google sesi çoğu zaman birkaç saniye, yoğunken 15-25 sn sürer
    const restP = rest ? JB.geminiTTS(rest, 45000).catch(() => null) : null;  // ilk cümle çalarken devamı hazırlanır
    let blob = null;
    try { blob = await JB.geminiTTS(first, 30000); } catch (e) {
      console.log('Google sesi alınamadı:', e.message);
      if (PIPER()) ttsSkipUntil = Date.now() + 10 * 60 * 1000;
      quotaNote(e);
    }
    if (!blob) { await localSpeak(text, token); return; }
    await playBlob(blob, token);
    if (rest) {
      let b2 = await restP;
      // Devamı gelmediyse bir kez daha dene: cümlenin ortasında ses değişmesin
      if (!b2 && token === speakToken && !JB.ttsQuotaOff()) b2 = await JB.geminiTTS(rest, 30000).catch(() => null);
      if (b2) await playBlob(b2, token); else await localSpeak(rest, token);
    }
  } finally {
    if (token === speakToken) {
      setState('idle');
      if (c.follow) afterSpeech(token);
    }
  }
}

// ------------------------------------------------------------------ mikrofon (Android ses tanıma)
const SRP = () => JB.P().SesTanima || JB.P().SpeechRecognition;
let listening = false;
// Android ses tanıma bazen konuşma bittikten sonra ne sonuç ne hata döndürür; o zaman söz sonsuza kadar beklerdi
// ve uygulama "BEKLEMEDE"/"DİNLİYORUM"da takılı kalırdı. Bu sarmalayıcı en geç maxMs içinde, konuşma bittiyse
// 6 sn içinde sonuç gelmezse tanımayı keser ve "timeout" hatası verir.
let srStopHook = null;
let srPart = '';                 // o ana kadar anlaşılan söz (ara sonuç)
let micDb = -100, micAt = 0;     // mikrofonun gerçek ses seviyesi (çekirdek animasyonu bununla oynar)
if (SRP()) {
  try {
    SRP().addListener('listeningState', (e) => { if (e && e.status === 'stopped' && srStopHook) srStopHook(); });
    SRP().addListener('seviye', (e) => { micDb = e.db; micAt = Date.now(); });
    SRP().addListener('kismi', (e) => {
      srPart = (e && e.metin) || '';
      if (!srPart) return;
      // Söylenen anında ekranda görünür; beklemedeyken yalnızca "Jarvis" duyulduysa
      if (listening) $('heard').textContent = srPart;
      else if (wakeActive && wakeSplit(srPart) !== null) { $('heard').textContent = srPart; $('heard').classList.add('on'); }
    });
  } catch (_) {}
}
// Tanıyıcıya ipucu: bu sözcükler daha kolay anlaşılsın
const SOZCUKLER = ['Jarvis', 'hey Jarvis', 'teşekkürler', 'bu kadar', 'dinleme moduna geç', 'müzik çal', 'sonraki şarkı', 'hata kodlarını tara'];
// İnternet yokken Türkçe ses paketi telefonda değilse bir kez açıklanır, dinleme boşuna denenip durmaz
let dilYok = false;
function dilYokNotu(hep) {
  if (dilYok && !hep) return;
  dilYok = true; convo = false; duckMusic();
  addMsg('sys', 'Telefonda Türkçe ses paketi yok, bu yüzden internetsiz dinleyemiyorum. İnternet varken Ayarlar › TÜRKÇE SES PAKETİ düğmesine dokunun. Şimdilik yazarak sorabilirsiniz.');
}
window.addEventListener('online', () => { dilYok = false; if (S.state === 'idle') scheduleWake(1500); });
// Ses tanımanın "dılınk" bip sesi duyulmasın: dinlerken ses kanalları kısılır. Dinleme bittikten 1,5 sn sonra
// (bitiş bipi de geçsin) yeni bir dinleme başlamadıysa ya da JARVIS konuşmaya başlayınca sesler geri açılır.
// Müzik çalarken medya kanalı kısılmaz (şarkı susmasın), yalnızca bildirim/sistem kanalları kısılır.
let muteTimer = null, muteMode = 0;   // 0 açık, 1 müzik hariç kısık, 2 tümü kısık
function muteBeep(on) {
  clearTimeout(muteTimer);
  // Arka plandayken medya kanalı kısılmaz: başka uygulamalarda dinlenen müzik/video susmasın
  const mode = on ? ((MUS.playing() || document.visibilityState !== 'visible') ? 1 : 2) : 0;
  if (mode === muteMode || !Upd()) return;
  muteMode = mode;
  Upd().sustur({ acik: mode > 0, muzik: mode === 1 }).catch(() => {});
}
MUS.onState = () => { if (muteMode) muteBeep(true); };
// Bırakılan tanıma hemen "iptal" ile sonuçlanır: zamanlayıcısı sonradan başlayan yeni dinlemeyi kesmesin
let srCancel = null;
/** Dinlemeyi sonuç beklemeden bırakır. */
function srBirak() { const SR = SRP(); if (!SR) return; (SR.iptal ? SR.iptal() : SR.stop()).catch(() => {}); }
function srStart(opts, maxMs) {
  const SR = SRP();
  if (srCancel) srCancel();
  srPart = '';
  muteBeep(true);
  return new Promise((res, rej) => {
    let done = false, t1 = null, t2 = null;
    const onStop = () => { clearTimeout(t2); t2 = setTimeout(kill, 6000); };
    const finish = (fn, v) => {
      if (done) return;
      done = true; clearTimeout(t1); clearTimeout(t2);
      if (srStopHook === onStop) srStopHook = null;
      if (srCancel === cancel) srCancel = null;
      clearTimeout(muteTimer);
      muteTimer = setTimeout(() => { if (!listening && !wakeActive) muteBeep(false); }, 1500);
      fn(v);
    };
    function kill() {
      srBirak();
      if (srPart) finish(res, { matches: [srPart], yarim: true });   // sonuç gelmedi ama söz anlaşılmıştı: atma
      else finish(rej, new Error('timeout'));
    }
    const cancel = () => finish(rej, new Error('iptal'));
    srCancel = cancel;
    t1 = setTimeout(kill, maxMs);
    srStopHook = onStop;
    SR.start(opts).then((v) => finish(res, v), (e) => finish(rej, e));
  });
}
// Sohbet sürekliliği: JARVIS konuşmayı bitirince "Jarvis" beklemesine dönmez, dinlemede kalır.
// Sessizlikte dinleme yeniden başlar. "Teşekkürler / sus / bu kadar" denirse ya da mikrofona dokunulursa beklemeye geçer.
let convo = false;
const STOP_RE = /(teşekkür|tesekkur|sağ ?ol|sag ?ol|(^|\s)sus(\s|$)|^dur$|yeter|bu kadar|görüşürüz|gorusuruz|beklemeye geç|bekleme moduna|uyku moduna|hepsi bu)/;
function isStopPhrase(text) {
  const t = text.toLocaleLowerCase('tr-TR').replace(/[.,!?]/g, '').trim();
  return t.split(/\s+/).length <= 4 && STOP_RE.test(t);
}
function endConvo(note) {
  if (!convo) return;
  convo = false;
  duckMusic();
  if (note) addMsg('sys', 'Beklemeye geçtim. "Jarvis" diyerek seslenebilirsiniz.');
  if (S.state === 'idle') scheduleWake(600);
}
function relisten(delay = 150) {
  setTimeout(() => {
    if (convo && S.state === 'idle' && !listening && (document.visibilityState === 'visible' || bgRunning)) { stopWake(); keepScreenOn(true); listen(true); }
  }, delay);
}
async function listen(followUp = false, prompt = '', attempt = 0) {
  const SR = SRP();
  if (!SR) { addMsg('error', 'Ses tanıma bu ortamda yok. Yazarak kullanabilirsiniz.'); return; }
  if (listening || S.busy) return;
  listening = true;  // hemen işaretle: uyandırma döngüsü araya girmesin
  try {
    const av = await SR.available();
    if (!av.available) { listening = false; addMsg('error', 'Telefonda Google ses tanıma bulunamadı. Google uygulamasını güncelleyin.'); return; }
    const perm = await SR.checkPermissions();
    if (perm.speechRecognition !== 'granted') {
      const r = await SR.requestPermissions();
      if (r.speechRecognition !== 'granted') { listening = false; addMsg('error', 'Mikrofon izni verilmedi.'); return; }
      bgSync();   // izin yeni verildi: arka plan dinlemesi artık başlatılabilir
    }
    setState('listening');
    $('heard').textContent = prompt || (followUp ? 'Devam edebilirsiniz…' : 'Dinliyorum…');
    $('heard').classList.add('on');
    const r = await srStart({ language: 'tr-TR', maxResults: 5, partialResults: false, popup: false, sozcukler: SOZCUKLER, sabir: 1800 }, 45000);
    const text = ((r && r.matches) || [])[0] || '';
    listening = false; dilYok = false;
    $('heard').classList.remove('on');
    if (S.state === 'listening') setState('idle');
    if (text.trim()) {
      if (convo && isStopPhrase(text)) { endConvo(true); return; }
      send(text.trim(), true);
    } else if (convo) relisten();
  } catch (e) {
    const m = String(e.message || e);
    if (m === 'iptal') return;   // stopListening() durumu zaten düzeltti; bu arada yeni dinleme başlamış olabilir
    listening = false;
    $('heard').classList.remove('on');
    if (S.state === 'listening') setState('idle');
    if (/DIL_YOK/.test(m)) { dilYokNotu(!followUp); return; }
    const silence = /no match|didn't understand|no speech|timeout/i.test(m);
    // Sohbet sürerken: sessizlikte hemen, servis hatasında biraz bekleyip yeniden dinle
    if (followUp && convo && !/permission/i.test(m)) {
      relisten(silence ? 150 : Math.min(600 + attempt * 600, 5000));
      return;
    }
    // Konuşma bitince açılan dinleme, tanıma servisi henüz meşgulse (busy / client error) sessizce vazgeçiyordu: tekrar dene
    if (followUp && !silence && !/permission/i.test(m) && attempt < 3) {
      setTimeout(() => { if (S.state === 'idle' && !listening) listen(true, prompt, attempt + 1); }, 600 + attempt * 400);
      return;
    }
    // "Sessizlik/eşleşme yok" normal: sadece kullanıcı kendisi bastıysa kısa bir not düş
    if (!followUp) addMsg('sys', /no match|didn't understand|no speech|timeout/i.test(m) ? 'Bir şey duyamadım, tekrar deneyin.' : 'Ses tanıma hatası: ' + m);
  }
}
async function stopListening() {
  const SR = SRP();
  if (SR) srBirak();
  if (srCancel) srCancel();
  listening = false;
  $('heard').classList.remove('on');
  if (S.state === 'listening') setState('idle');
}

// ------------------------------------------------------------------ uyandırma kelimesi ("Jarvis")
// Uygulama ekrandayken ve boştayken Android ses tanıma döngüde çalışır; "Jarvis" geçen cümleler komut olur.
const WAKE_RE = /(?:^|\s)(?:hey\s+)?(?:j|c|ç|dj|h|y|g)[aeı]?r\s?v[iıy][sşz]?[a-zçğıöşü]*(?=\s|$)/;
let wakeGen = 0, wakeActive = false, wakeTimer = null, wakeFails = 0, wakeOff = false, wakeLock = null;

const LISTEN_RE = /dinleme mod|beni dinle|dinlemeye geç|dinlemeye başla|^dinle$/;
// Sesle etkinleşen dinleme modu: "Jarvis" denince sohbet başlar ve "teşekkürler / bu kadar / sus" denene kadar dinlemede kalır
function enterListenMode() {
  convo = true;
  duckMusic();
  stopWake(false);
  keepScreenOn(true);
  listen(true, 'Buyurun ' + (JB.cfg().hitap || 'efendim') + ', dinliyorum…');
}
function wakeWanted() {
  const c = JB.cfg();
  return c.wake && !!c.key && !wakeOff && !dilYok && !!SRP() && (document.visibilityState === 'visible' || bgRunning);
}

// ------------------------------------------------------------------ arka planda dinleme
// Bildirimli ön plan servisi uygulamayı canlı tutar ve mikrofonu arka planda kullanılabilir kılar; dinleme döngüsü burada sürer.
// Android 14+ servisin uygulama ekrandayken başlatılmasını ister: bu yüzden uygulama açıkken başlatılır.
const BG = () => JB.P().ArkaPlan;
let bgRunning = false;
function bgWanted() { const c = JB.cfg(); return !!(c.bg && c.wake && c.key && BG() && SRP()); }
async function bgSync() {
  if (!BG()) return;
  if (!bgWanted()) { if (bgRunning) { bgRunning = false; BG().durdur().catch(() => {}); } return; }
  if (bgRunning || document.visibilityState !== 'visible') return;
  try {
    const SR = SRP();
    if ((await SR.checkPermissions()).speechRecognition !== 'granted') return;   // izin "Jarvis" dinlemesi başlarken istenir
    const N = JB.P().LocalNotifications;                                       // Android 13+: bildirim görünsün
    try { if (N && (await N.checkPermissions()).display !== 'granted') await N.requestPermissions(); } catch (_) {}
    await BG().baslat();
    bgRunning = true;
    setTimeout(async () => { try { bgRunning = (await BG().durum()).acik; } catch (_) {} }, 1500);
  } catch (e) { console.log('[ARKA] başlatılamadı', e.message || e); }
}
if (BG()) {
  BG().addListener('durdu', () => {
    bgRunning = false;
    if (document.visibilityState !== 'visible') { convo = false; if (listening) stopListening(); stopWake(); duckMusic(); }
  });
}
function wakeSplit(text) {
  const clean = text.replace(/[.,!?;:'"’]/g, ' ');           // aynı uzunluk: indeksler orijinalle eşleşir
  const m = clean.toLocaleLowerCase('tr-TR').match(WAKE_RE);
  if (!m) return null;
  const after = clean.slice(m.index + m[0].length).trim();
  const before = clean.slice(0, m.index).trim();
  return after || (before.split(/\s+/).length >= 2 ? before : '');
}
let screenFlag = null;
async function keepScreenOn(on) {
  try { if (BG() && screenFlag !== !!on) { screenFlag = !!on; BG().ekran({ acik: !!on }).catch(() => {}); } } catch (_) {}
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (_) { wakeLock = null; }
}
function stopWake(stopRecognizer = true) {
  clearTimeout(wakeTimer);
  wakeGen++;
  if (wakeActive) {
    wakeActive = false;
    $('heard').classList.remove('on');
    if (stopRecognizer) { srBirak(); if (srCancel) srCancel(); }
    if (S.state === 'idle') $('coreLabel').textContent = LABELS.idle;
  }
}
function scheduleWake(delay = 400) {
  clearTimeout(wakeTimer);
  keepScreenOn(wakeWanted() || OBD.active());
  if (wakeWanted()) wakeTimer = setTimeout(wakeTick, delay);
}
async function wakeTick() {
  // Sohbet sürerken "Jarvis" beklemesine (BEKLEMEDE) geçilmez: doğrudan dinlemeye dönülür
  if (convo) { if (S.state === 'idle' && !listening) relisten(0); return; }
  if (!wakeWanted() || wakeActive || listening || S.state !== 'idle') return;
  const SR = SRP();
  const gen = ++wakeGen;
  try {
    const perm = await SR.checkPermissions();
    if (perm.speechRecognition !== 'granted') {
      const r = await SR.requestPermissions();
      if (r.speechRecognition !== 'granted') { wakeOff = true; addMsg('sys', 'Mikrofon izni olmadan "Jarvis" diye seslenme çalışmaz.'); return; }
      bgSync();   // izin yeni verildi: arka plan dinlemesi artık başlatılabilir
    }
    if (gen !== wakeGen || listening || S.state !== 'idle') return;
    wakeActive = true;
    $('coreLabel').textContent = 'BEKLEMEDE';
    const r = await srStart({ language: 'tr-TR', maxResults: 5, partialResults: false, popup: false, sozcukler: SOZCUKLER, sabir: 1200 }, 30000);
    if (gen !== wakeGen) return;                      // bu arada durduruldu / başka dinleme başladı
    wakeActive = false;
    wakeFails = 0;
    $('heard').classList.remove('on');
    const matches = (r && r.matches) || [];
    for (const m of matches) {
      let cmd = wakeSplit(m);
      // "Jarvis" demeden de: "dinleme moduna geç", "beni dinle" → dinleme modu
      if (cmd === null && LISTEN_RE.test(m.toLocaleLowerCase('tr-TR'))) cmd = '';
      // Müzik açıkken "değiştir", "önceki", "durdur", "devam" için "Jarvis" demek gerekmez
      if (cmd === null && MUS.quick(m)) cmd = m;
      if (cmd === null) continue;
      if (cmd && LISTEN_RE.test(cmd.toLocaleLowerCase('tr-TR'))) cmd = '';
      if (cmd) send(cmd, true);
      else enterListenMode();
      return;
    }
    scheduleWake(150);
  } catch (e) {
    if (gen !== wakeGen) return;
    wakeActive = false;
    $('heard').classList.remove('on');
    const m = String(e.message || e);
    if (/DIL_YOK/.test(m)) { dilYokNotu(); return; }
    if (/permission/i.test(m)) { wakeOff = true; return; }
    // sessizlik/eşleşme yok normal; art arda gerçek hatalarda yavaşla
    const normal = /no match|no speech|didn't understand|timeout/i.test(m);
    wakeFails = normal ? 0 : wakeFails + 1;
    scheduleWake(normal ? 150 : Math.min(1500 * wakeFails, 15000));
  } finally {
    if (gen === wakeGen && !wakeActive && S.state === 'idle') $('coreLabel').textContent = LABELS.idle;
  }
}
let convoPaused = false;   // uygulama arka plana geçince yarıda kalan sohbet, geri dönünce dinlemeyle sürer
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (convoPaused && !convo) { convoPaused = false; convo = true; relisten(600); }
    else if (S.state === 'idle') scheduleWake(600);
    bgSync();
    return;
  }
  muteMode = 0;   // uygulama arka plana geçince telefon tarafı sesleri zaten açar
  keepScreenOn(false);
  if (bgRunning) return;   // arka planda dinleme açık: sohbet ve "Jarvis" dinlemesi sürer
  convoPaused = convo;
  convo = false; if (listening) stopListening(); stopWake(); duckMusic();
});

// ------------------------------------------------------------------ gönderme
let sending = false;   // telefonda yapılan komutlar denenirken ikinci gönderme araya girmesin
async function send(text, spoken = false) {
  text = (text || '').trim();
  if (!text) return;
  if (sending) return;
  if (S.busy) { addMsg('sys', 'Önceki iş sürüyor; durdurmak için mikrofon düğmesine basın.'); return; }
  if (listening) stopListening();   // dinlerken yazıldıysa mikrofon bırakılır
  sending = true;
  try { await sendIn(text, spoken); } finally { sending = false; }
}
async function sendIn(text, spoken) {
  stopSpeaking();
  // Ekranda geçmiş mesajlar birikmez: her yeni soruda yalnızca o anki soru-cevap görünür
  $('log').innerHTML = '';
  addMsg('user', text);
  // Müzik komutları telefonda hemen yapılır (yapay zekâya gitmez). Müzik başlayınca sohbet biter, "Jarvis" beklemesine dönülür.
  try {
    const mr = await MUS.command(text);
    if (mr) {
      addMsg('jarvis', mr);
      convo = false;
      setState('idle');
      return;
    }
  } catch (e) { console.log('[MÜZİK] komut hatası', e); }
  // "OBD modunu aç": uygulama açmadan önce bakılır, adı OBD geçen başka bir uygulamayla karışmasın
  const or = OBD.command(text);
  if (or && or.run) {
    addMsg('action', or.label);
    setState('acting');
    const reply = await or.run();
    setState('idle');
    addMsg('jarvis', reply);
    if (JB.cfg().speak) speak(reply);
    return;
  }
  if (or) {
    addMsg('jarvis', or.text);
    setState('idle');
    if (JB.cfg().speak) speak(or.text);   // konuşunca dinlemeye döner
    return;
  }
  // "WhatsApp'ı aç", "kamerayı başlat": yüklü bir uygulamayla eşleşirse hemen açılır; eşleşmezse JARVIS'e gider
  try {
    const am = text.toLocaleLowerCase('tr-TR').replace(/[.,!?]/g, '').trim()
      .match(/^(.{2,40}?)\s+(?:uygulamasını\s+|uygulamayı\s+)?(?:aç|ac|açar mısın|açsana|başlat|baslat|çalıştır|calistir)(?:\s+(?:lütfen|lutfen|bakalım))?$/);
    if (am && am[1].split(' ').length <= 4) {
      const app = await JB.findApp(am[1]);
      if (app) {
        await JB.P().Uygulama.ac({ paket: app.paket });
        addMsg('jarvis', app.ad + ' açılıyor.');
        convo = false;
        setState('idle');
        return;
      }
    }
  } catch (e) { console.log('[UYGULAMA] açılamadı', e); }
  // "Annemi ara": rehberde tek kişiyle eşleşirse hemen aranır; eşleşmezse JARVIS'e gider
  try {
    const cr = await REH.command(text);
    if (cr) {
      addMsg('jarvis', cr);
      convo = false;
      setState('idle');
      return;
    }
  } catch (e) { console.log('[REHBER] aranamadı', e); }
  setState('thinking');
  sending = false;    // buradan sonra S.busy korur
  let left = false;   // telefon / WhatsApp ekranına geçildi: sesli cevap ve yeniden dinleme yok
  const ui = {
    leave: () => { left = true; },
    action: (label) => { addMsg('action', label); setState('acting'); },
    photo: (img) => addMsg('user', '📷', img),
    weather: (w) => showWeather(w),
  };
  try {
    const reply = await JB.runTurn(text, ui);
    if (left) convo = false;
    setState('idle');
    addMsg('jarvis', reply);
    if (left) return;
    if (JB.cfg().speak) speak(reply);
    else if (JB.cfg().follow && spoken) { convo = true; setTimeout(() => { if (S.state === 'idle') { stopWake(); listen(true); } }, 400); }
  } catch (e) {
    setState('idle');
    const msg = JB.friendlyError(e);
    addMsg('error', msg);
    if (e.code === 'NOKEY') { openSheet('settings'); return; }
    // Sesli sorulduysa hata kısaca söylenir ve dinlemeye dönülür (sessizce beklemeye düşmesin)
    if (spoken && JB.cfg().speak) { stopSpeaking(); const tk = speakToken; setState('speaking'); await localSpeak(msg, tk); if (tk === speakToken) setState('idle'); }
    if (convo || (spoken && JB.cfg().follow)) { convo = true; relisten(400); }
  }
}

// ------------------------------------------------------------------ durum çipleri
function showWeather(w) { if (w && w.ok) $('wxText').textContent = `${w.temp}° ${w.city}`; }
function updateChips() {
  $('netDot').className = 'dot ' + (navigator.onLine ? 'ok' : 'bad');
  const info = JB.modelInfo();
  const c = JB.cfg();
  $('aiDot').className = 'dot ' + (c.key ? 'ok' : 'bad');
  $('aiText').textContent = c.key ? (info ? info.model.replace('gemini-', '').toUpperCase() : 'GEMINI') : 'ANAHTAR YOK';
}
window.addEventListener('online', updateChips);
window.addEventListener('offline', updateChips);

// ------------------------------------------------------------------ pencereler
// ------------------------------------------------------------------ sistem bilgileri
let sysTimer = null;
const fmtGB = (b) => (b / 1073741824).toFixed(1).replace('.', ',') + ' GB';
function fmtUp(s) { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return (d ? d + ' g ' : '') + h + ' sa ' + m + ' dk'; }
function gauge(label, pct, text, warn) {
  const p = Math.max(0, Math.min(100, pct)), r = 34, L = 2 * Math.PI * r;
  return `<div class="gauge${warn ? ' warn' : ''}"><div class="ring"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="${r}" class="g-bg"/>` +
    `<circle cx="40" cy="40" r="${r}" class="g-fg" stroke-dasharray="${L}" stroke-dashoffset="${L * (1 - p / 100)}"/></svg>` +
    `<b>%${Math.round(p)}</b></div><span>${label}</span><small>${text}</small></div>`;
}
async function fillSystem() {
  const g = Upd();
  let s = null;
  try { if (g) s = await g.sistem(); } catch (_) {}
  const info = JB.modelInfo();
  const rows = [];
  let gauges = '';
  if (s) {
    const ramUsed = s.ramToplam - s.ramBos, diskUsed = s.depoToplam - s.depoBos;
    gauges = gauge('PİL', s.pil, (s.sarj ? 'Şarj oluyor · ' : '') + (s.pilSicaklik ? s.pilSicaklik.toFixed(1).replace('.', ',') + '°C' : ''), s.pil >= 0 && s.pil < 20 && !s.sarj) +
      gauge('RAM', ramUsed * 100 / s.ramToplam, fmtGB(ramUsed) + ' / ' + fmtGB(s.ramToplam), ramUsed / s.ramToplam > 0.9) +
      gauge('DEPOLAMA', diskUsed * 100 / s.depoToplam, fmtGB(s.depoBos) + ' boş', s.depoBos / s.depoToplam < 0.1);
    rows.push(['Cihaz', `${s.marka.charAt(0).toUpperCase() + s.marka.slice(1)} ${s.model}`], ['Android', `${s.android} (API ${s.sdk})`],
      ['İşlemci çekirdeği', s.cekirdek], ['Açık kalma süresi', fmtUp(s.calisma)], ['Bağlantı', s.ag], ['JARVIS sürümü', s.surum]);
  } else rows.push(['Cihaz bilgisi', 'Yalnızca telefonda görünür']);
  rows.push(['Yapay zekâ modeli', info ? info.model : (JB.cfg().key ? 'Gemini' : 'Anahtar yok')],
    ['Ses', JB.cfg().voice === 'phone' ? 'Telefonun sesi' : JB.cfg().voice === 'piper' ? 'Yerleşik (Piper)' : 'Google – ' + JB.cfg().voice],
    ['"Jarvis" ile uyanma', JB.cfg().wake ? 'Açık' : 'Kapalı'], ['Sohbet modu', JB.cfg().follow ? 'Açık' : 'Kapalı'],
    ['Hafızadaki bilgi', JB.memory().length + ' kayıt'], ['Ekran', `${screen.width}×${screen.height} · ${devicePixelRatio}x`]);
  $('sysGauges').innerHTML = gauges;
  const list = $('sysList');
  list.innerHTML = '';
  rows.forEach(([k, v]) => {
    const d = document.createElement('div'); d.className = 'sys-row';
    const a = document.createElement('span'); a.textContent = k;
    const b = document.createElement('b'); b.textContent = v;
    d.append(a, b); list.appendChild(d);
  });
}

function openSheet(id) {
  if (id === 'system') { fillSystem(); clearInterval(sysTimer); sysTimer = setInterval(() => { if ($('system').classList.contains('hidden')) clearInterval(sysTimer); else fillSystem(); }, 2000); }
  if (id === 'settings') fillSettings();
  if (id === 'memory') fillMemory();
  if (id === 'music') MUS.refresh();
  $(id).classList.remove('hidden');
  if (id === 'obd') { keepScreenOn(true); OBD.opened(); }
}
function closeSheet(id) { $(id).classList.add('hidden'); }
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeSheet(b.dataset.close)));
document.querySelectorAll('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s) closeSheet(s.id); }));

function fillSettings() {
  const c = JB.cfg();
  $('setKey').value = c.key; $('setHitap').value = c.hitap; $('setCity').value = c.city; $('setVoice').value = c.voice;
  $('setSpeak').checked = !!c.speak; $('setFollow').checked = !!c.follow; $('setWake').checked = !!c.wake; $('setBg').checked = !!c.bg;
  $('setStatus').textContent = ''; $('setStatus').className = 'status-line';
  $('setYerel').checked = c.yerel !== false;
  scrStatus();
  yzRefresh();
}

// ------------------------------------------------------------------ internetsiz yapay zekâ (ayarlar)
const YZP = () => JB.P().YerelZeka;
let yzTimer = null;
const gb = (n) => (n / 1073741824).toFixed(2).replace('.', ',') + ' GB';
function yzHataYaz(d) {
  if (d.hata) return d.hata + '.';
  const n = d.neden;
  return n === 1006 ? 'telefonda yer yetmedi (en az 3,5 GB boş olmalı).' : n >= 400 && n < 600 ? `sunucu hatası (${n}).` : n ? `bağlantı koptu (${n}). Tekrar deneyin.` : 'tekrar deneyin.';
}
async function yzRefresh() {
  clearTimeout(yzTimer);
  const st = $('yzStatus'), btn = $('yzIndir');
  if (!YZP()) { st.textContent = 'Bu ortamda yok.'; btn.disabled = true; return; }
  const d = await JB.yzDurum();
  btn.disabled = false;
  $('yzMobil').style.display = 'none';
  $('yzSil').style.display = d.var ? '' : 'none';
  $('yzDene').style.display = d.var ? '' : 'none';
  if (d.var) {
    st.className = 'status-line ok';
    st.textContent = `Model hazır (${gb(d.boyut)})` + (d.yuklu ? ` · bellekte, ${d.arka === 'GPU' ? 'ekran kartıyla' : 'işlemciyle'} çalışıyor` : ' · ilk soruda belleğe yüklenir (5-15 sn)') + (d.hata ? ` · son hata: ${d.hata}` : '');
    btn.style.display = 'none';
    return;
  }
  btn.style.display = '';
  if (d.indiriliyor) {
    const yuzde = d.toplam > 0 ? Math.floor((d.inen / d.toplam) * 100) : 0;
    st.className = 'status-line';
    st.textContent = d.duraklatildi
      ? `İndirme bekliyor (${yuzde}%): ${d.neden === 3 ? 'Wi-Fi bekleniyor (sınırlı ağ olarak işaretli Wi-Fi sayılmaz)' : d.neden === 2 ? 'internet bekleniyor' : 'yeniden denenecek'}.`
      : `İndiriliyor: ${gb(d.inen)} / ${gb(d.toplam)} (${yuzde}%)`;
    btn.textContent = 'İNDİRMEYİ İPTAL ET';
    $('yzMobil').style.display = d.duraklatildi && d.neden === 3 ? '' : 'none';
    yzTimer = setTimeout(() => { if (!$('settings').classList.contains('hidden')) yzRefresh(); }, 2000);
    return;
  }
  btn.textContent = 'MODELİ İNDİR';
  st.className = d.basarisiz || d.hata ? 'status-line bad' : 'status-line';
  st.textContent = d.basarisiz || d.hata ? 'İndirilemedi: ' + yzHataYaz(d) : `Model indirilmedi. Boş alan: ${d.bos > 0 ? gb(d.bos) : '?'} (en az 3,5 GB gerekli).`;
}
$('yzIndir').onclick = async () => {
  const st = $('yzStatus');
  try {
    const d = await JB.yzDurum();
    if (d.indiriliyor) { await YZP().iptal(); }
    else { await YZP().indir({ mobilVeri: false }); st.textContent = 'İndirme başladı…'; }
  } catch (e) {
    st.className = 'status-line bad';
    st.textContent = String(e.message || e).replace(/^YER: /, '');
    return;
  }
  setTimeout(yzRefresh, 800);
};
$('yzMobil').onclick = async () => {
  try { await YZP().indir({ mobilVeri: true }); } catch (e) { $('yzStatus').textContent = String(e.message || e).replace(/^YER: /, ''); return; }
  setTimeout(yzRefresh, 800);
};
$('yzSil').onclick = async () => {
  await YZP().sil().catch(() => {});
  yzRefresh();
};
$('yzDene').onclick = async () => {
  const st = $('yzStatus');
  st.className = 'status-line';
  st.textContent = 'İnternetsiz model deneniyor… (ilk seferde belleğe yükleme 10-30 sn sürebilir)';
  const t0 = Date.now();
  try {
    const r = await YZP().sor({ soru: 'Merhaba JARVIS, kendini bir cümleyle tanıtır mısın?', sistem: 'Sen JARVIS\'sin: kibar Türkçe sesli asistan. Kısa ve doğal Türkçe cevap ver, markdown kullanma.', gecmis: [] });
    st.className = 'status-line ok';
    st.textContent = `Çalışıyor (${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} sn, ${r.arka === 'GPU' ? 'ekran kartı' : 'işlemci'}): "${r.cevap}"`;
    if (JB.cfg().speak) speak(r.cevap);
  } catch (e) {
    st.className = 'status-line bad';
    st.textContent = 'Model çalışmadı: ' + (e.message || e);
  }
};
// Ses algılama denemesi: ne duyulduğunu, mikrofon seviyesini ve hangi servisin kullanıldığını gösterir
$('srTest').onclick = async () => {
  const st = $('srStatus'), SR = SRP();
  if (!SR) { st.className = 'status-line bad'; st.textContent = 'Bu ortamda yok.'; return; }
  st.className = 'status-line';
  try {
    if ((await SR.checkPermissions()).speechRecognition !== 'granted' && (await SR.requestPermissions()).speechRecognition !== 'granted') throw new Error('Mikrofon izni verilmedi');
    convo = false;
    if (listening) await stopListening();
    stopWake();
    listening = true;   // deneme sürerken "Jarvis" dinlemesi araya girmesin
    st.textContent = 'Dinliyorum: "Jarvis, bugün hava nasıl" deyin…';
    const r = await srStart({ language: 'tr-TR', maxResults: 5, partialResults: false, popup: false, sozcukler: SOZCUKLER, sabir: 1800 }, 20000);
    const db = typeof r.seviye === 'number' && r.seviye > -100 ? r.seviye : null;
    dilYok = false;
    st.className = 'status-line ok';
    st.textContent = `Duyulan: "${r.matches[0]}"` + (r.yarim ? ' (yarım kaldı)' : '') +
      (db === null ? '' : ` · mikrofon: ${db < 4 ? 'zayıf' : db < 8 ? 'orta' : 'iyi'} (${db.toFixed(1).replace('.', ',')})`) +
      (r.servis ? ` · servis: ${{ google: 'Google', telefon: 'telefon içi', varsayilan: 'telefonun varsayılanı' }[r.servis]}` : '');
  } catch (e) {
    const m = String(e.message || e);
    st.className = 'status-line bad';
    st.textContent = /DIL_YOK/.test(m) ? 'Türkçe ses paketi telefonda yok.' : /no match|no speech|timeout/i.test(m) ? 'Hiçbir söz anlaşılamadı.' : 'Hata: ' + m;
  } finally { listening = false; if (S.state === 'idle') scheduleWake(800); }
};
$('srPaket').onclick = async () => {
  const st = $('srStatus'), SR = SRP();
  st.className = 'status-line';
  try {
    if (!SR || !SR.paketIndir) throw new Error('YOK');
    await SR.paketIndir();
    dilYok = false;
    st.textContent = 'Türkçe paketi Android\'den istendi. Onay sorarsa kabul edin; indirme arka planda sürer.';
  } catch (e) {
    st.className = 'status-line bad';
    st.textContent = 'Buradan indirilemiyor. Google uygulaması › Ayarlar › Ses › Çevrimdışı konuşma tanıma bölümünden Türkçe\'yi indirin.';
  }
};
// Ekran okuma (Erişilebilirlik) izni durumu
async function scrStatus() {
  const U = JB.P().Uygulama, st = $('scrStatus');
  if (!U) { st.className = 'status-line'; st.textContent = 'Yalnızca telefonda çalışır'; return; }
  try {
    const r = await U.ekranIzni();
    st.className = 'status-line ' + (r.acik ? 'ok' : 'bad');
    st.textContent = r.acik ? 'Açık' + (r.goruntu ? ' · göstergeler ekran görüntüsünden de okunur' : '') : 'Kapalı';
    $('scrBtn').textContent = r.acik ? 'AYARLAR' : 'İZİN VER';
  } catch (_) {}
}
$('scrBtn').onclick = () => { const U = JB.P().Uygulama; if (U) U.ekranAyari(); };
$('scrInfo').onclick = () => { const U = JB.P().Uygulama; if (U) U.uygulamaBilgisi(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('settings').classList.contains('hidden')) scrStatus(); });
function readSettings() {
  const c = JB.cfg();
  const key = $('setKey').value.trim();
  if (key !== c.key) JB.store.set('models', null);
  return Object.assign(c, { key, hitap: $('setHitap').value.trim() || 'efendim', city: $('setCity').value.trim(), voice: $('setVoice').value, speak: $('setSpeak').checked, follow: $('setFollow').checked, wake: $('setWake').checked, bg: $('setBg').checked, yerel: $('setYerel').checked });
}
$('saveBtn').onclick = () => {
  JB.saveCfg(readSettings()); updateChips(); closeSheet('settings'); refreshWeather();
  wakeOff = false;
  if (wakeWanted()) { if (S.state === 'idle') scheduleWake(300); } else { stopWake(); keepScreenOn(false); }
  bgSync();
};
$('voiceTest').onclick = async () => {
  JB.saveCfg(readSettings());
  const st = $('setStatus'), c = JB.cfg();
  if (c.voice === 'phone') { st.className = 'status-line'; st.textContent = 'Ses ayarı "telefonun sesi" seçili; Google sesi için listeden bir Google sesi seçin.'; phoneSpeak('Merhaba, ben JARVIS.', speakToken); return; }
  if (c.voice === 'piper') {
    if (!PIPER()) { st.className = 'status-line bad'; st.textContent = 'Yerleşik ses bu ortamda yok.'; return; }
    st.className = 'status-line'; st.textContent = 'Yerleşik ses (Piper) deneniyor… (ilk seferde birkaç saniye sürer)';
    const t0 = Date.now();
    try {
      const blob = await piperBlob('Merhaba ' + (c.hitap || 'efendim') + ', ben JARVIS. İnternet olmadan da böyle konuşurum.');
      st.className = 'status-line ok'; st.textContent = `Yerleşik ses çalışıyor: ${((Date.now() - t0) / 1000).toFixed(1).replace('.', ',')} sn.`;
      stopSpeaking(); await playBlob(blob, speakToken);
    } catch (e) { st.className = 'status-line bad'; st.textContent = 'Yerleşik ses çalışmadı: ' + (e.message || e); }
    return;
  }
  if (!c.key) { st.className = 'status-line bad'; st.textContent = JB.friendlyError({ code: 'NOKEY' }); return; }
  st.className = 'status-line'; st.textContent = 'Google sesi deneniyor… (45 sn\'ye kadar sürebilir)';
  quotaNoted = false; ttsSkipUntil = 0;
  const r = await JB.ttsTest('Merhaba ' + (c.hitap || 'efendim') + ', ben JARVIS. Sesim böyle.');
  if (r.ok) {
    st.className = 'status-line ok';
    st.textContent = `Google sesi çalışıyor: ${r.model}, ${r.sec.toFixed(1).replace('.', ',')} sn.`;
    stopSpeaking(); await playBlob(r.blob, speakToken);
  } else {
    st.className = 'status-line bad';
    st.textContent = (r.status === 429 ? 'Google ses kotası dolu (ücretsiz anahtarın günlük ses hakkı bitti; yarın yenilenir). ' : 'Google sesi alınamadı. ') + `Ayrıntı: ${r.error} (${r.sec.toFixed(1).replace('.', ',')} sn)` + (PIPER() ? ' — Bu durumda yerleşik JARVIS sesi (Piper) konuşur; dinlemek için ses listesinden onu seçip yeniden deneyin.' : '');
  }
};
$('testBtn').onclick = async () => {
  JB.saveCfg(readSettings());
  const st = $('setStatus');
  st.className = 'status-line'; st.textContent = 'Deneniyor…';
  try {
    if (!JB.cfg().key) throw Object.assign(new Error('NOKEY'), { code: 'NOKEY' });
    const info = await JB.pickModels(JB.cfg().key);
    st.className = 'status-line ok';
    st.textContent = `Bağlantı tamam. Model: ${info.model}${info.tts.length ? ' · ses: ' + info.tts[0] : ''}`;
    updateChips();
  } catch (e) { st.className = 'status-line bad'; st.textContent = JB.friendlyError(e); }
};

async function fillMemory() {
  const ml = $('memList');
  ml.innerHTML = '';
  const mem = JB.memory();
  if (!mem.length) ml.innerHTML = '<div class="none">Henüz bir şey kaydedilmedi. "Şunu unutma: ..." diyebilirsiniz.</div>';
  mem.forEach((m, i) => {
    const d = document.createElement('div');
    d.className = 'item';
    d.innerHTML = '<div></div><button title="Sil">✕</button>';
    d.firstChild.textContent = m.text;
    const s = document.createElement('small'); s.textContent = `${JB.MEM_CATS[m.category] || 'Bilgi'} · ${m.date || ''}`; d.firstChild.appendChild(s);
    d.lastChild.onclick = () => { const all = JB.memory(); all.splice(i, 1); JB.saveMemory(all); fillMemory(); };
    ml.appendChild(d);
  });
  const rl = $('remList');
  rl.innerHTML = '<div class="none">Yükleniyor…</div>';
  const rems = await JB.reminders();
  rl.innerHTML = '';
  if (!rems.length) rl.innerHTML = '<div class="none">Kurulu hatırlatıcı yok. "Yarın 9\'da toplantıyı hatırlat" diyebilirsiniz.</div>';
  rems.forEach((r) => {
    const d = document.createElement('div');
    d.className = 'item';
    d.innerHTML = '<div></div><button title="İptal">✕</button>';
    d.firstChild.textContent = r.text;
    const s = document.createElement('small');
    s.textContent = r.daily ? 'Her gün ' + new Date(r.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : new Date(r.at).toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    d.firstChild.appendChild(s);
    d.lastChild.onclick = async () => { await JB.cancelReminder(r.id); fillMemory(); };
    rl.appendChild(d);
  });
}

// ------------------------------------------------------------------ girişler
$('sendBtn').onclick = () => { const v = $('input').value; $('input').value = ''; send(v); };
$('input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('sendBtn').click(); } });
$('micBtn').onclick = () => {
  if (S.state === 'speaking') { convo = false; stopSpeaking(); setState('idle'); return; }
  if (S.busy) { JB.cancelTurn(); addMsg('sys', 'Durduruluyor…'); return; }
  if (listening) {
    // Sohbette dokunmak beklemeye alır; tek seferlik dinlemede "sözüm bitti" demektir, söylenen gönderilir
    if (!convo) { const SR = SRP(); if (SR) SR.stop().catch(() => {}); if (srStopHook) srStopHook(); return; }
    convo = false; stopListening(); duckMusic(); addMsg('sys', 'Beklemeye geçtim. "Jarvis" diyerek seslenebilirsiniz.');
    return;
  }
  listen(false);
};
$('setBtn').onclick = () => openSheet('settings');
$('memBtn').onclick = () => openSheet('memory');
$('sysBtn').onclick = () => openSheet('system');
$('obdBtn').onclick = $('obdChip').onclick = () => openSheet('obd');
$('keyLink').onclick = (e) => { e.preventDefault(); const a = document.createElement('a'); a.href = 'https://aistudio.google.com/apikey'; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove(); };

// Android geri tuşu (MainActivity çağırır): açık pencere varsa kapatır ve true döner; yoksa uygulama arka plana geçer
window.jarvisGeri = () => { const l = document.querySelectorAll('.sheet:not(.hidden)'); l.forEach((s) => closeSheet(s.id)); return l.length > 0; };

// Hatırlatıcı zamanı: dinlerken bildirim sesi kısık olduğundan JARVIS açıksa hatırlatmayı kendisi de söyler
if (JB.P().LocalNotifications) {
  try {
    JB.P().LocalNotifications.addListener('localNotificationReceived', (n) => {
      const t = 'Hatırlatıyorum: ' + (n.body || '');
      addMsg('jarvis', t);
      if (!JB.cfg().speak || S.busy || S.state === 'speaking') return;
      if (listening) stopListening();
      stopWake();
      speak(t);
    });
  } catch (_) {}
}

async function refreshWeather() {
  try { showWeather(await JB.weather(JB.cfg().city)); } catch (_) {}
}

// ------------------------------------------------------------------ otomatik güncelleme
// Sürüm bilgisi masaüstü JARVIS ile ortak "JARVIS surum" belgesindeki "android" alanında durur:
// "android": { "versionCode": 4, "version": "1.3", "notes": "...", "size": 123, "sha256": "...", "parts": ["driveId", ...] }
const UPD_URL = 'https://docs.google.com/document/d/1qK_mX04PPYaFVwXq5A6_AHXFAu4WK5O8BC2s2bhJJSY/export?format=txt';
const Upd = () => JB.P().Guncelleme;
let updBusy = false, updPending = null;

async function updCheck() {
  if (!JB.isNative() || !Upd()) return { ok: false, error: 'Yalnızca telefonda çalışır' };
  const cur = await Upd().surum();
  const r = await fetch(UPD_URL + '&t=' + Date.now());
  if (!r.ok) throw new Error('HTTP ' + r.status);
  let raw = (await r.text()).replace(/^﻿/, '').replace(/[“”]/g, '"').replace(/’/g, "'");
  const info = (JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) || {}).android || null;
  const newer = !!(info && info.parts && info.parts.length && Number(info.versionCode) > cur.versionCode);
  return { ok: true, cur, info, newer };
}

async function updInstall(info) {
  if (updBusy) return;
  const g = Upd();
  if (!(await g.kurulumIzni()).izin) {
    updPending = info;
    addMsg('sys', 'Güncellemeyi kurabilmem için "Bu kaynaktan yüklemeye izin ver" seçeneğini açın, sonra uygulamaya geri dönün.');
    await g.izinAyari();
    return;
  }
  updBusy = true; updPending = null;
  addMsg('sys', `Yeni sürüm ${info.version} indiriliyor…`);
  let lastPct = -1;
  const h = await g.addListener('ilerleme', (e) => {
    if (e.pct >= lastPct + 25) { lastPct = e.pct; $('updStatus').textContent = `İndiriliyor… %${e.pct}`; }
  });
  try {
    await g.indirKur({ parts: info.parts, size: info.size || 0, sha256: info.sha256 || '' });
    $('updStatus').textContent = `Sürüm ${info.version} indirildi — kurulum ekranında "Güncelle"ye dokunun.`;
  } catch (e) {
    addMsg('sys', 'Güncelleme indirilemedi: ' + (e.message || e));
    $('updStatus').textContent = 'Güncelleme başarısız: ' + (e.message || e);
  } finally {
    updBusy = false;
    try { h.remove(); } catch (_) {}
  }
}

async function updAuto() {
  try {
    const r = await updCheck();
    if (r.ok && r.newer) {
      addMsg('sys', `Yeni sürüm var: ${r.info.version}${r.info.notes ? ' — ' + r.info.notes : ''}`);
      // ~120 MB: mobil veriyle kendiliğinden indirilmez
      let ag = '';
      try { ag = (await Upd().sistem()).ag; } catch (_) {}
      if (ag === 'Mobil veri') { addMsg('sys', 'Mobil veri kullanıldığı için indirmedim. Wi-Fi\'ye bağlanınca kendiliğinden iner; şimdi indirmek için Ayarlar › GÜNCELLEMELERİ DENETLE.'); return; }
      updInstall(r.info);
    }
  } catch (e) { console.log('[JARVIS] güncelleme denetimi başarısız', e); }
}

$('updBtn').onclick = async () => {
  const st = $('updStatus');
  st.className = 'status-line'; st.textContent = 'Denetleniyor…';
  try {
    const r = await updCheck();
    if (!r.ok) { st.textContent = r.error; return; }
    if (r.newer) { st.textContent = `Yeni sürüm ${r.info.version} bulundu.`; closeSheet('settings'); updInstall(r.info); }
    else { st.className = 'status-line ok'; st.textContent = `Sürüm ${r.cur.version} — güncel.`; }
  } catch (e) { st.className = 'status-line bad'; st.textContent = 'Güncelleme sunucusuna ulaşılamadı.'; }
};

// İzin ekranından dönünce kaldığı yerden devam et
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && updPending && !updBusy) Upd().kurulumIzni().then((r) => { if (r.izin) updInstall(updPending); });
});

async function showVersion() {
  try { if (Upd()) $('updStatus').textContent = 'Sürüm ' + (await Upd().surum()).version; } catch (_) {}
}

// ------------------------------------------------------------------ açılış
showVersion();
setTimeout(updAuto, 4000);
// v1.6: kullanıcı "konuşması bitince dinleme moduna geçsin" istedi → sohbet modunu bir kez açık konuma getir
if (!JB.store.get('mig16', false)) { const c0 = JB.cfg(); c0.follow = true; JB.saveCfg(c0); JB.store.set('mig16', true); }
// v1.9: dinleme modu sesle etkinleşsin → "Jarvis" ile uyanma bir kez açık konuma getirilir
if (!JB.store.get('mig19', false)) { const c0 = JB.cfg(); c0.wake = true; JB.saveCfg(c0); JB.store.set('mig19', true); }
// v2.6: kullanıcı yine "konuşması bitince dinleme modunda kalsın" dedi → sohbet modu bir kez daha açılır
if (!JB.store.get('mig26', false)) { const c0 = JB.cfg(); c0.follow = true; JB.saveCfg(c0); JB.store.set('mig26', true); }
// İnternetsiz model telefonda var mı (indirme bittiyse dosya burada yerine konur)
JB.yzDurum().then((d) => {
  if (!YZP() || d.var || d.indiriliyor || !JB.cfg().key || JB.cfg().yerel === false) return;
  const gun = new Date().toDateString();
  if (JB.store.get('yzHatirlat', '') === gun) return;   // günde en çok bir kez
  JB.store.set('yzHatirlat', gun);
  addMsg('sys', 'İnternetsiz cevap verebilmem için modeli bir kez indirmeniz gerekiyor: Ayarlar › İNTERNETSİZ YAPAY ZEKÂ › MODELİ İNDİR (2,3 GB, Wi-Fi).');
});
if (YZP()) {
  YZP().addListener('model', async (e) => {
    const d = await JB.yzDurum();
    if (e.var) addMsg('sys', 'İnternetsiz model hazır. Artık internet yokken de cevap verebilirim.');
    else if (!d.indiriliyor) addMsg('sys', 'İnternetsiz model indirilemedi: ' + yzHataYaz(d));
    if (!$('settings').classList.contains('hidden')) yzRefresh();
  });
}
// Yerleşik ses (Piper) açılışta hazırlanır: ilk cevapta model yükleme beklenmesin
setTimeout(() => { if (PIPER()) PIPER().hazirla().then((r) => console.log('[PIPER] hazır', r.ms, 'ms'), (e) => { piperErr = String(e.message || e); console.log('[PIPER] hazırlanamadı', piperErr); }); }, 2500);
OBD.show = () => openSheet('obd');
OBD.hide = () => closeSheet('obd');
OBD.ask = (q) => send(q);
OBD.say = (t) => { if (!S.busy) { if (listening) stopListening(); speak(t); } };
OBD.init();
MUS.open = () => openSheet('music');
MUS.init();
setState('idle');
typeIn = true;  // açılışta eski konuşma ekrana getirilmez (JARVIS yine de bağlamı hatırlar)
updateChips();
if (!JB.cfg().key) {
  addMsg('sys', 'Hoş geldiniz. Başlamak için ayarlardan ücretsiz Google Gemini API anahtarınızı girin.');
  setTimeout(() => openSheet('settings'), 600);
} else {
  if (JB.cfg().city) refreshWeather();
}
// v2.4: kullanıcı "arka planda bile cevap versin" istedi → arka planda dinleme bir kez açık konuma getirilir
if (!JB.store.get('mig24', false)) { const c0 = JB.cfg(); c0.bg = true; JB.saveCfg(c0); JB.store.set('mig24', true); }
setTimeout(bgSync, 1500);
