package tr.jarvis.asistan;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import org.json.JSONException;

/**
 * Ses tanıma. Hazır eklentinin (speech-recognition) yerine geçer, farkları:
 *  - Telefonun varsayılanı zayıf bir servis olsa da Google ses tanıması tercih edilir.
 *  - "Jarvis" gibi sözcükler tanıyıcıya ipucu olarak verilir (Android 13+).
 *  - Tanıyıcı her dinlemede yeniden kurulmaz: iki dinleme arasında sözün başı kaçmaz.
 *  - Sonuç gelmeden hata olursa o ana kadar anlaşılan söz (ara sonuç) atılmaz, sonuç olarak verilir.
 *  - İnternet yokken telefonun içindeki tanıma kullanılır; Türkçe paketi yoksa bu açıkça bildirilir (DIL_YOK).
 */
@CapacitorPlugin(name = "SesTanima", permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "speechRecognition") })
public class SesTanima extends Plugin {

    private static final String GOOGLE = "com.google.android.googlequicksearchbox";
    private final Handler ana = new Handler(Looper.getMainLooper());

    // Aşağıdakiler yalnızca ana iş parçacığında kullanılır
    private SpeechRecognizer tanici;
    private String taniciTuru = "";
    private PluginCall cagri;
    private int nesil = 0;                // eski dinlemenin geç gelen olayları yeni dinlemeyi etkilemesin
    private boolean googleBozuk = false;  // Google servisi bağlanamadıysa bu oturumda telefonun varsayılanı kullanılır
    private long agBozuk = 0;             // bağlantı var görünüp internete ulaşılamadıysa bir süre telefon içi tanıma
    private String kismi = "";
    private float enYuksek = -100f;
    private long sonSeviye = 0;

    @PluginMethod
    public void available(PluginCall call) {
        call.resolve(new JSObject().put("available", SpeechRecognizer.isRecognitionAvailable(getContext())));
    }

    /** language, maxResults, sozcukler: [ipucu], sabir: söz bittikten sonra beklenecek sessizlik (ms). */
    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("speechRecognition") != PermissionState.GRANTED) { call.reject("Missing permission"); return; }
        ana.post(() -> basla(call));
    }

    private void basla(PluginCall call) {
        boolean surenVar = cagri != null;
        if (surenVar) bitir("iptal");
        final int no = ++nesil;
        cagri = call;
        kismi = "";
        enYuksek = -100f;
        try {
            boolean cevrimdisi = !internetVar() || SystemClock.elapsedRealtime() < agBozuk;
            String tur = turSec(cevrimdisi);
            if (tanici == null || surenVar || !tur.equals(taniciTuru)) { kapat(); tanici = kur(tur); taniciTuru = tur; }
            tanici.setRecognitionListener(new Dinleyici(no));
            tanici.startListening(niyet(call, cevrimdisi));
        } catch (Exception e) {
            kapat();
            bitir(e.getMessage() == null ? "Client side error" : e.getMessage());
        }
    }

    private Intent niyet(PluginCall call, boolean cevrimdisi) throws JSONException {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        String dil = call.getString("language", "tr-TR");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, dil);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, dil);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, call.getInt("maxResults", 5));
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        if (cevrimdisi) i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        int sabir = call.getInt("sabir", 0);
        if (sabir > 0) {
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, (long) sabir);
            i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, (long) sabir);
        }
        JSArray s = call.getArray("sozcukler", new JSArray());
        if (Build.VERSION.SDK_INT >= 33 && s.length() > 0) {
            ArrayList<String> l = new ArrayList<>();
            for (int k = 0; k < s.length(); k++) l.add(s.getString(k));
            i.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, l);
        }
        return i;
    }

    private String turSec(boolean cevrimdisi) {
        if (cevrimdisi && Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) return "telefon";
        return !googleBozuk && googleServisi() != null ? "google" : "varsayilan";
    }

    private SpeechRecognizer kur(String tur) {
        Context c = getContext();
        if ("telefon".equals(tur) && Build.VERSION.SDK_INT >= 31) return SpeechRecognizer.createOnDeviceSpeechRecognizer(c);
        if ("google".equals(tur)) return SpeechRecognizer.createSpeechRecognizer(c, googleServisi());
        return SpeechRecognizer.createSpeechRecognizer(c);
    }

    private ComponentName googleServisi() {
        for (ResolveInfo r : getContext().getPackageManager().queryIntentServices(new Intent(RecognitionService.SERVICE_INTERFACE), 0)) {
            if (r.serviceInfo != null && GOOGLE.equals(r.serviceInfo.packageName)) return new ComponentName(r.serviceInfo.packageName, r.serviceInfo.name);
        }
        return null;
    }

    private boolean internetVar() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkCapabilities n = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return n != null && n.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) { return true; }
    }

    /** Söz bitti: o ana kadar söylenen sonuçlandırılır. */
    @PluginMethod
    public void stop(PluginCall call) {
        ana.post(() -> {
            if (tanici != null && cagri != null) { try { tanici.stopListening(); } catch (Exception ignored) { } }
            call.resolve();
        });
    }

    /** Dinleme bırakılır, sonuç beklenmez. */
    @PluginMethod
    public void iptal(PluginCall call) {
        ana.post(() -> {
            if (cagri != null) { nesil++; bitir("iptal"); kapat(); }
            call.resolve();
        });
    }

    /** İnternetsiz dinleme için Türkçe ses paketini Android'e indirtir (Android 13+). */
    @PluginMethod
    public void paketIndir(PluginCall call) {
        ana.post(() -> {
            if (Build.VERSION.SDK_INT < 33 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext())) { call.reject("YOK"); return; }
            SpeechRecognizer r = null;
            try {
                r = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR");
                r.triggerModelDownload(i);
                call.resolve();
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
            final SpeechRecognizer kapanacak = r;
            if (kapanacak != null) ana.postDelayed(kapanacak::destroy, 5000);
        });
    }

    private void kapat() {
        if (tanici == null) return;
        try { tanici.cancel(); } catch (Exception ignored) { }
        try { tanici.destroy(); } catch (Exception ignored) { }
        tanici = null;
        taniciTuru = "";
    }

    private void bitir(String hata) {
        PluginCall c = cagri;
        cagri = null;
        if (c != null) c.reject(hata);
    }

    private void sonucla(JSArray sozler, boolean yarim) {
        PluginCall c = cagri;
        cagri = null;
        if (c == null) return;
        JSObject r = new JSObject();
        r.put("matches", sozler);
        r.put("yarim", yarim);
        r.put("servis", taniciTuru);
        r.put("seviye", enYuksek);
        c.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        ana.post(() -> { nesil++; cagri = null; kapat(); });
    }

    private class Dinleyici implements RecognitionListener {
        private final int no;
        Dinleyici(int no) { this.no = no; }
        private boolean eski() { return no != nesil || cagri == null; }

        @Override public void onReadyForSpeech(Bundle p) { if (!eski()) notifyListeners("listeningState", new JSObject().put("status", "ready")); }
        @Override public void onBeginningOfSpeech() { if (!eski()) notifyListeners("listeningState", new JSObject().put("status", "started")); }
        @Override public void onEndOfSpeech() { if (!eski()) notifyListeners("listeningState", new JSObject().put("status", "stopped")); }
        @Override public void onBufferReceived(byte[] b) { }
        @Override public void onEvent(int t, Bundle p) { }

        @Override
        public void onRmsChanged(float db) {
            if (eski()) return;
            if (db > enYuksek) enYuksek = db;
            long t = SystemClock.uptimeMillis();
            if (t - sonSeviye < 100) return;
            sonSeviye = t;
            notifyListeners("seviye", new JSObject().put("db", (double) db));
        }

        @Override
        public void onPartialResults(Bundle b) {
            if (eski()) return;
            ArrayList<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (l == null || l.isEmpty() || l.get(0) == null || l.get(0).trim().isEmpty() || l.get(0).equals(kismi)) return;
            kismi = l.get(0);
            notifyListeners("kismi", new JSObject().put("metin", kismi));
        }

        @Override
        public void onResults(Bundle b) {
            if (eski()) return;
            ArrayList<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            JSArray a = new JSArray();
            if (l != null) for (String s : l) if (s != null && !s.trim().isEmpty()) a.put(s);
            if (a.length() == 0 && !kismi.isEmpty()) { a.put(kismi); sonucla(a, true); return; }
            if (a.length() == 0) { bitir("No match"); return; }
            sonucla(a, false);
        }

        @Override
        public void onError(int kod) {
            if (eski()) return;
            boolean sessiz = kod == SpeechRecognizer.ERROR_NO_MATCH || kod == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
            // Google servisine hiç bağlanılamıyorsa bundan sonra telefonun varsayılan servisi denenir
            if ("google".equals(taniciTuru) && (kod == SpeechRecognizer.ERROR_CLIENT || kod == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS || kod == 10) && enYuksek <= -100f) googleBozuk = true;
            if (kod == SpeechRecognizer.ERROR_NETWORK || kod == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) agBozuk = SystemClock.elapsedRealtime() + 30000;
            if (!sessiz) kapat();   // servis hatası: sonraki dinleme temiz bir tanıyıcıyla başlasın
            if (!kismi.isEmpty()) { JSArray a = new JSArray(); a.put(kismi); sonucla(a, true); return; }
            bitir(hataAdi(kod));
        }
    }

    private static String hataAdi(int kod) {
        switch (kod) {
            case SpeechRecognizer.ERROR_AUDIO: return "Audio recording error";
            case SpeechRecognizer.ERROR_CLIENT: return "Client side error";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "Tanıma servisi mikrofonu kullanamıyor";
            case SpeechRecognizer.ERROR_NETWORK: return "Network error";
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "Network connection slow";
            case SpeechRecognizer.ERROR_NO_MATCH: return "No match";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "RecognitionService busy";
            case SpeechRecognizer.ERROR_SERVER: return "error from server";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "No speech input";
            case 10: return "Too many requests";
            case 11: return "Server disconnected";
            case 12: case 13: return "DIL_YOK";   // dil desteklenmiyor / paketi telefonda yok
            default: return "Recognizer error " + kod;
        }
    }
}
