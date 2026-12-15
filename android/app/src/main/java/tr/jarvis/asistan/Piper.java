package tr.jarvis.asistan;

import android.content.res.AssetManager;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineTts;
import com.k2fsa.sherpa.onnx.OfflineTtsConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig;
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Telefonun içinde çalışan Türkçe seslendirme (Piper / sherpa-onnx). İnternet, anahtar ve kota istemez.
 * Model ve sözlük APK'nın assets/piper klasöründedir; espeak-ng verisi ilk açılışta dosya sistemine kopyalanır
 * (sherpa-onnx onu dosya yolundan okur). Bütün iş tek bir arka plan iş parçacığında sırayla yapılır.
 */
@CapacitorPlugin(name = "Piper")
public class Piper extends Plugin {

    private static final String DIR = "piper";
    private static final String MODEL = DIR + "/tr_TR-fahrettin-medium.onnx";
    private static final String TOKENS = DIR + "/tokens.txt";
    private static final String DATA_SURUM = "fahrettin-1";   // espeak verisi değişirse yeniden kopyalansın

    private final ExecutorService is = Executors.newSingleThreadExecutor();
    private volatile OfflineTts tts;
    private volatile String hata;

    @PluginMethod
    public void hazirla(PluginCall call) {
        is.execute(() -> {
            try {
                long t = System.currentTimeMillis();
                hazir();
                JSObject r = new JSObject();
                r.put("ok", true);
                r.put("ms", System.currentTimeMillis() - t);
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(hataYaz(e));
            }
        });
    }

    @PluginMethod
    public void konus(PluginCall call) {
        final String metin = call.getString("text", "");
        final float hiz = call.getFloat("hiz", 1.0f);
        if (metin == null || metin.trim().isEmpty()) { call.reject("Metin boş"); return; }
        is.execute(() -> {
            try {
                long t = System.currentTimeMillis();
                hazir();
                // hız 1.0 normal, 1.1 ise konuşma ~%10 hızlanır
                GeneratedAudio a = tts.generate(metin, 0, hiz);
                float[] s = a.getSamples();
                if (s == null || s.length == 0) throw new IOException("Ses üretilemedi");
                JSObject r = new JSObject();
                r.put("wav", Base64.encodeToString(wav(s, a.getSampleRate()), Base64.NO_WRAP));
                r.put("ms", System.currentTimeMillis() - t);
                r.put("sure", s.length / (double) a.getSampleRate());
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(hataYaz(e));
            }
        });
    }

    @PluginMethod
    public void durum(PluginCall call) {
        JSObject r = new JSObject();
        r.put("hazir", tts != null);
        r.put("hata", hata);
        call.resolve(r);
    }

    private String hataYaz(Throwable e) {
        String m = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
        hata = m;
        android.util.Log.e("JARVIS-Piper", m, e);
        return m;
    }

    private void hazir() throws IOException {
        if (tts != null) return;
        File veri = new File(getContext().getFilesDir(), "piper-espeak");
        File isaret = new File(veri, ".surum");
        if (!isaret.exists() || !DATA_SURUM.equals(oku(isaret))) {
            sil(veri);
            kopyala(getContext().getAssets(), DIR + "/espeak-ng-data", new File(veri, "espeak-ng-data"));
            try (OutputStream o = new FileOutputStream(isaret)) { o.write(DATA_SURUM.getBytes("UTF-8")); }
        }
        OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
        vits.setModel(MODEL);
        vits.setTokens(TOKENS);
        vits.setDataDir(new File(veri, "espeak-ng-data").getAbsolutePath());
        vits.setNoiseScale(0.667f);
        vits.setNoiseScaleW(0.8f);
        vits.setLengthScale(1.0f);
        OfflineTtsModelConfig model = new OfflineTtsModelConfig();
        model.setVits(vits);
        model.setNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)));
        model.setProvider("cpu");
        model.setDebug(false);
        OfflineTtsConfig cfg = new OfflineTtsConfig();
        cfg.setModel(model);
        cfg.setMaxNumSentences(1);
        tts = new OfflineTts(getContext().getAssets(), cfg);
        hata = null;
    }

    private static void kopyala(AssetManager am, String yol, File hedef) throws IOException {
        String[] alt = am.list(yol);
        if (alt != null && alt.length > 0) {          // klasör
            if (!hedef.isDirectory() && !hedef.mkdirs()) throw new IOException("Klasör açılamadı: " + hedef);
            for (String a : alt) kopyala(am, yol + "/" + a, new File(hedef, a));
            return;
        }
        try (InputStream in = am.open(yol); OutputStream out = new FileOutputStream(hedef)) {
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
        }
    }

    private static String oku(File f) {
        try (InputStream in = new java.io.FileInputStream(f)) {
            byte[] b = new byte[64];
            int n = in.read(b);
            return n > 0 ? new String(b, 0, n, "UTF-8") : "";
        } catch (IOException e) { return ""; }
    }

    private static void sil(File f) {
        if (f.isDirectory()) { File[] l = f.listFiles(); if (l != null) for (File c : l) sil(c); }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** float örnekleri (-1..1) 16 bit mono WAV'a çevirir. */
    private static byte[] wav(float[] s, int hz) {
        int veri = s.length * 2;
        ByteBuffer b = ByteBuffer.allocate(44 + veri).order(ByteOrder.LITTLE_ENDIAN);
        b.put(new byte[]{'R', 'I', 'F', 'F'}).putInt(36 + veri).put(new byte[]{'W', 'A', 'V', 'E'});
        b.put(new byte[]{'f', 'm', 't', ' '}).putInt(16).putShort((short) 1).putShort((short) 1)
                .putInt(hz).putInt(hz * 2).putShort((short) 2).putShort((short) 16);
        b.put(new byte[]{'d', 'a', 't', 'a'}).putInt(veri);
        for (float v : s) {
            float k = Math.max(-1f, Math.min(1f, v));
            b.putShort((short) (k * 32767));
        }
        return b.array();
    }

    @Override
    protected void handleOnDestroy() {
        is.execute(() -> { if (tts != null) { try { tts.release(); } catch (Throwable ignored) { } tts = null; } });
        is.shutdown();
    }
}
