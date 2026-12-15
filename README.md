# JARVIS Mobil

Android için Türkçe sesli asistan (Capacitor). Gemini ile çalışır; "Jarvis" diye uyanır, arka planda dinleyebilir. Piper (sherpa-onnx) ile internetsiz Türkçe ses, Qwen3 1.7B (LiteRT-LM) ile internetsiz yapay zekâ, OBD2 (ELM327), rehber/arama, müzik çalar ve ekran okuma içerir.

## Derleme

Gerekenler: Node.js, JDK 21, Android SDK (platform 37, build-tools 37).

```
npm install
powershell -ExecutionPolicy Bypass -File apk_derle.ps1
```

Çıktı: `cikti\JARVIS.apk`. Gemini API anahtarı uygulamanın Ayarlar ekranından girilir, telefonda saklanır.

## Klasörler

- `www/` – arayüz ve beyin (`app.js`, `brain.js`, `obd.js`, `rehber.js`, `muzik.js`)
- `android/app/src/main/java/` – yerel eklentiler (güncelleme, müzik, Piper, yerel model, OBD, arka plan servisi, ekran okuma)
- `android/app/src/main/assets/piper/` – Türkçe Piper ses modeli
