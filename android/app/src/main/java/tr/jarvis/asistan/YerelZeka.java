package tr.jarvis.asistan;

import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.StatFs;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Content;
import com.google.ai.edge.litertlm.Contents;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.Message;
import com.google.ai.edge.litertlm.SamplerConfig;
import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * İnternetsiz yapay zekâ: Gemma 4 E2B (Apache 2.0) telefonda LiteRT-LM ile çalışır.
 * v2.8-2.9'daki Qwen3 1.7B, bilgisayarda denenince Türkçede yanlış cevap verdiği görülüp bırakıldı (başkent "İstanbul", 15x400 = 60.000).
 * Model (~2,3 GB) bir kez indirilir (Android indirme yöneticisi: arka planda sürer, kopan bağlantıda devam eder),
 * uygulamanın kendi klasöründe durur. Yükleme ve cevap üretimi tek bir arka plan iş parçacığında sırayla yapılır.
 */
@CapacitorPlugin(name = "YerelZeka")
public class YerelZeka extends Plugin {

    static final String URL = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/c6a1202a829ddd234650c1adaebfa7215c935c8b/gemma-4-E2B-it.litertlm";
    static final String AD = "gemma4_e2b.litertlm";
    static final long BOYUT = 2_481_831_936L;   // tam boyut (adres belirli bir sürüme sabit): eksik/bozuk dosya buradan anlaşılır
    static final String[] ESKILER = { "qwen3_4b.litertlm", "qwen3_1.7b.litertlm" };   // önceki modeller: yer kaplamasın diye silinir

    private final ExecutorService is = Executors.newSingleThreadExecutor();
    private volatile Engine motor;
    private volatile Conversation aktif;
    private volatile String arka = "";
    private volatile String hata;
    private volatile boolean durduruldu = false;

    private SharedPreferences ayar() { return getContext().getSharedPreferences("yerel_zeka", Context.MODE_PRIVATE); }
    private File klasor() { File d = new File(getContext().getExternalFilesDir(null), "model"); d.mkdirs(); return d; }
    private File model() { return new File(klasor(), AD); }
    private File gecici() { return new File(klasor(), AD + ".indiriliyor"); }
    private DownloadManager dm() { return (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE); }

    @Override
    public void load() {
        // Önceki modeller ya da yarım kalan indirmeleri varsa kaldırılır
        for (String ad : ESKILER) try {
            File eski = new File(klasor(), ad), eskiGecici = new File(klasor(), ad + ".indiriliyor");
            if (eski.exists() || eskiGecici.exists()) {
                long id = ayar().getLong("indirme", -1);
                if (id >= 0 && !gecici().exists()) { try { dm().remove(id); } catch (Exception ignored) { } ayar().edit().remove("indirme").apply(); }
                //noinspection ResultOfMethodCallIgnored
                eski.delete();
                //noinspection ResultOfMethodCallIgnored
                eskiGecici.delete();
                onbellekSil();
                ayar().edit().remove("gpu_bozuk").apply();   // yeni model GPU'da yeniden denensin
            }
        } catch (Exception ignored) { }
    }

    @PluginMethod
    public void durum(PluginCall call) {
        JSObject r = new JSObject();
        indirmeyiBitir();
        File m = model();
        r.put("var", m.exists());
        r.put("boyut", m.exists() ? m.length() : 0);
        r.put("yuklu", motor != null);
        r.put("arka", arka);
        r.put("hata", hata);
        r.put("bos", bosAlan());
        long id = ayar().getLong("indirme", -1);
        r.put("indiriliyor", false);
        if (id >= 0 && !m.exists()) {
            try (Cursor c = dm().query(new DownloadManager.Query().setFilterById(id))) {
                if (c != null && c.moveToFirst()) {
                    int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    long inen = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    long top = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    int neden = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    r.put("indiriliyor", st == DownloadManager.STATUS_RUNNING || st == DownloadManager.STATUS_PENDING || st == DownloadManager.STATUS_PAUSED);
                    r.put("duraklatildi", st == DownloadManager.STATUS_PAUSED);
                    r.put("basarisiz", st == DownloadManager.STATUS_FAILED);
                    r.put("neden", neden);
                    r.put("inen", inen);
                    r.put("toplam", top > 0 ? top : BOYUT);
                }
            } catch (Exception e) { r.put("hata", e.getMessage()); }
        }
        call.resolve(r);
    }

    private long bosAlan() {
        try { return new StatFs(klasor().getAbsolutePath()).getAvailableBytes(); } catch (Exception e) { return -1; }
    }

    /** İndirme bittiyse geçici dosyayı modele çevirir. */
    private void indirmeyiBitir() {
        long id = ayar().getLong("indirme", -1);
        if (id < 0) return;
        try (Cursor c = dm().query(new DownloadManager.Query().setFilterById(id))) {
            if (c != null && c.moveToFirst() && c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL) {
                File g = gecici();
                if (g.exists() && g.length() == BOYUT && g.renameTo(model())) ayar().edit().remove("indirme").apply();
            }
        } catch (Exception ignored) { }
    }

    @PluginMethod
    public void indir(PluginCall call) {
        if (model().exists()) { call.resolve(); return; }
        if (bosAlan() >= 0 && bosAlan() < BOYUT + 1_200_000_000L) { call.reject("YER: Telefonda en az 3,5 GB boş alan gerekli"); return; }
        long eski = ayar().getLong("indirme", -1);
        if (eski >= 0) { try { dm().remove(eski); } catch (Exception ignored) { } }
        //noinspection ResultOfMethodCallIgnored
        gecici().delete();
        boolean mobil = Boolean.TRUE.equals(call.getBoolean("mobilVeri", false));
        DownloadManager.Request q = new DownloadManager.Request(Uri.parse(URL))
                .setTitle("JARVIS internetsiz yapay zekâ")
                .setDescription("Gemma 4 E2B modeli (~2,3 GB)")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setAllowedOverMetered(mobil)
                .setAllowedOverRoaming(false)
                .setDestinationInExternalFilesDir(getContext(), null, "model/" + AD + ".indiriliyor");
        long id = dm().enqueue(q);
        ayar().edit().putLong("indirme", id).apply();
        call.resolve();
    }

    @PluginMethod
    public void iptal(PluginCall call) {
        long id = ayar().getLong("indirme", -1);
        if (id >= 0) { try { dm().remove(id); } catch (Exception ignored) { } }
        ayar().edit().remove("indirme").apply();
        //noinspection ResultOfMethodCallIgnored
        gecici().delete();
        call.resolve();
    }

    @PluginMethod
    public void sil(PluginCall call) {
        is.execute(() -> {
            kapatIc();
            //noinspection ResultOfMethodCallIgnored
            model().delete();
            onbellekSil();
            call.resolve();
        });
    }

    /** Modeli belleğe yükler (ilk seferde 10-30 sn sürebilir). */
    @PluginMethod
    public void yukle(PluginCall call) {
        is.execute(() -> {
            try {
                long t = System.currentTimeMillis();
                hazir();
                JSObject r = new JSObject();
                r.put("ms", System.currentTimeMillis() - t);
                r.put("arka", arka);
                call.resolve(r);
            } catch (Throwable e) { call.reject(hataYaz(e)); }
        });
    }

    @PluginMethod
    public void kapat(PluginCall call) {
        is.execute(() -> { kapatIc(); call.resolve(); });
    }

    /** sistem: yönerge, gecmis: [{rol:'user'|'model', metin}], soru: son mesaj. */
    @PluginMethod
    public void sor(PluginCall call) {
        final String soru = call.getString("soru", "");
        final String sistem = call.getString("sistem", "");
        final JSArray gecmis = call.getArray("gecmis", new JSArray());
        if (soru == null || soru.trim().isEmpty()) { call.reject("Soru boş"); return; }
        is.execute(() -> {
            Conversation c = null;
            try {
                long t = System.currentTimeMillis();
                durduruldu = false;
                hazir();
                List<Message> ilk = new ArrayList<>();
                for (int i = 0; i < gecmis.length(); i++) {
                    JSONObject o = gecmis.getJSONObject(i);
                    String metin = o.optString("metin", "");
                    if (metin.isEmpty()) continue;
                    ilk.add("model".equals(o.optString("rol")) ? Message.Companion.model(metin) : Message.Companion.user(metin));
                }
                Map<String, Object> bag = new HashMap<>();
                bag.put("enable_thinking", false);   // "düşünme" kapalı, doğrudan cevap
                String ham;
                try {
                    c = motor.createConversation(ayarla(sistem, ilk));
                    aktif = c;
                    ham = metin(c.sendMessage(soru, bag));
                    if ("GPU".equals(arka)) ayar().edit().putBoolean("gpu_bozuk", false).apply();   // ekran kartı gerçekten cevap üretti
                } catch (Throwable g) {
                    // Model ekran kartına yüklenip cevap üretirken hata verebiliyor: aynı soru bir kez işlemciyle denenir
                    if (!"GPU".equals(arka) || durduruldu) throw g;
                    android.util.Log.w("JARVIS-Zeka", "GPU cevap üretemedi, işlemciye geçiliyor", g);
                    aktif = null;
                    if (c != null) { try { c.close(); } catch (Throwable ignored) { } c = null; }
                    kapatIc();
                    ayar().edit().putBoolean("gpu_bozuk", true).commit();
                    hazir();
                    c = motor.createConversation(ayarla(sistem, ilk));
                    aktif = c;
                    ham = metin(c.sendMessage(soru, bag));
                }
                String cevap = ham.replaceAll("(?s)<think>.*?</think>", "").replace("<think>", "").trim();
                JSObject r = new JSObject();
                r.put("cevap", cevap);
                r.put("ms", System.currentTimeMillis() - t);
                r.put("arka", arka);
                call.resolve(r);
            } catch (Throwable e) {
                call.reject(hataYaz(e));
            } finally {
                aktif = null;
                if (c != null) { try { c.close(); } catch (Throwable ignored) { } }
            }
        });
    }

    @PluginMethod
    public void durdur(PluginCall call) {
        Conversation c = aktif;
        durduruldu = true;
        if (c != null) { try { c.cancelProcess(); } catch (Throwable ignored) { } }
        call.resolve();
    }

    /** Düşük rastgelelik: küçük model hesapta ve genel bilgide daha az şaşırır. */
    private static ConversationConfig ayarla(String sistem, List<Message> ilk) {
        return new ConversationConfig(Contents.Companion.of(sistem), ilk, new ArrayList<>(), new SamplerConfig(40, 0.9, 0.3, 0));
    }

    /** Modelin hızlı açılması için tuttuğu ek dosyalar (~0,9 GB); model silinince onlar da silinir. */
    private File onbellek() { return new File(getContext().getCacheDir(), "litertlm"); }
    private void onbellekSil() {
        File[] l = onbellek().listFiles();
        if (l != null) for (File f : l) //noinspection ResultOfMethodCallIgnored
            f.delete();
    }

    private static String metin(Message m) {
        StringBuilder sb = new StringBuilder();
        for (Content x : m.getContents().getContents()) if (x instanceof Content.Text) sb.append(((Content.Text) x).getText());
        return sb.toString();
    }

    private void hazir() throws Exception {
        if (motor != null) return;
        File m = model();
        if (!m.exists()) throw new IllegalStateException("Model indirilmemiş");
        if (m.length() != BOYUT) {
            //noinspection ResultOfMethodCallIgnored
            m.delete();
            throw new IllegalStateException("Model dosyası eksik inmiş, silindi. Yeniden indirin");
        }
        onbellek().mkdirs();
        String onbellek = onbellek().getAbsolutePath();
        SharedPreferences a = ayar();
        // GPU denemesi uygulamayı çökertirse (bazı sürücülerde olur) bir dahaki sefere doğrudan işlemci kullanılır
        boolean gpuDene = !a.getBoolean("gpu_bozuk", false);
        if (gpuDene) {
            a.edit().putBoolean("gpu_bozuk", true).commit();
            try {
                Engine e = new Engine(new EngineConfig(m.getAbsolutePath(), new Backend.GPU(), null, null, 2048, null, onbellek));
                e.initialize();
                motor = e;
                arka = "GPU";
                // İşaret ilk cevap üretilince kalkar: bazı telefonlar yüklemede değil, cevap üretirken çöküyor
                hata = null;
                return;
            } catch (Throwable t) {
                android.util.Log.w("JARVIS-Zeka", "GPU olmadı, işlemciye geçiliyor", t);
                // GPU düzgünce hata verdi (çökmedi): işaret kalsın, işlemci kullanılsın
            }
        }
        Engine e = new Engine(new EngineConfig(m.getAbsolutePath(), new Backend.CPU(), null, null, 2048, null, onbellek));
        e.initialize();
        motor = e;
        arka = "CPU";
        hata = null;
    }

    private void kapatIc() {
        Engine e = motor;
        motor = null;
        arka = "";
        if (e != null) { try { e.close(); } catch (Throwable ignored) { } }
    }

    private String hataYaz(Throwable e) {
        String m = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
        if (e instanceof UnsatisfiedLinkError) m = "Bu telefonun işlemcisi desteklenmiyor (64 bit gerekli)";
        if (e instanceof OutOfMemoryError) m = "Bellek yetmedi";
        hata = m;
        android.util.Log.e("JARVIS-Zeka", m, e);
        return m;
    }

    @Override
    protected void handleOnDestroy() {
        is.execute(this::kapatIc);
        is.shutdown();
    }
}
