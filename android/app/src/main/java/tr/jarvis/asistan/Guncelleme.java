package tr.jarvis.asistan;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/** Uygulama içi güncelleme: APK parçalarını Drive'dan indirir, sha256 ile doğrular, Android kurulum ekranını açar. */
@CapacitorPlugin(name = "Guncelleme")
public class Guncelleme extends Plugin {

    private static final String DRIVE_DL = "https://drive.usercontent.google.com/download?export=download&confirm=t&id=";
    private volatile boolean busy = false;

    @PluginMethod
    public void surum(PluginCall call) {
        try {
            Context c = getContext();
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("versionCode", Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode);
            r.put("version", pi.versionName);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    // ---------------------------------------------------------------- dinleme bip sesini susturma
    // Android ses tanıma her başlayıp bitişte "dılınk" sesi çalar; uygulama bunu kapatamaz. Dinlerken medya,
    // bildirim ve sistem ses kanallarını susturur, JARVIS konuşurken / uygulamadan çıkınca geri açarız.
    private static final int[] SUS_KANALLAR = { android.media.AudioManager.STREAM_MUSIC, android.media.AudioManager.STREAM_NOTIFICATION, android.media.AudioManager.STREAM_SYSTEM };
    // 0: hepsi açık, 1: müzik (medya) kanalı hariç kısık — MP3 çalarken şarkı susmasın, 2: hepsi kısık
    private int susMod = 0;

    private synchronized void sesKanallari(int mod) {
        if (mod == susMod) return;
        android.media.AudioManager am = (android.media.AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return;
        for (int i = 0; i < SUS_KANALLAR.length; i++) {
            boolean once = i == 0 ? susMod == 2 : susMod > 0;
            boolean simdi = i == 0 ? mod == 2 : mod > 0;
            if (once == simdi) continue;
            try {
                am.adjustStreamVolume(SUS_KANALLAR[i], simdi ? android.media.AudioManager.ADJUST_MUTE : android.media.AudioManager.ADJUST_UNMUTE, 0);
            } catch (Exception ignored) { /* "Rahatsız etmeyin" açıkken bazı kanallar değiştirilemez */ }
        }
        susMod = mod;
    }

    @Override
    public void load() {
        super.load();
        eskiApkSil();
        susMod = 2;             // önceki oturum susturulmuş halde kapandıysa sesleri geri aç
        sesKanallari(0);
    }

    @PluginMethod
    public void sustur(PluginCall call) {
        boolean acik = call.getBoolean("acik", true);
        boolean muzik = call.getBoolean("muzik", false);
        sesKanallari(!acik ? 0 : (muzik ? 1 : 2));
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        sesKanallari(0);
    }

    @Override
    protected void handleOnDestroy() {
        sesKanallari(0);
        super.handleOnDestroy();
    }

    /** Sistem bilgileri menüsü için cihaz durumu. */
    @PluginMethod
    public void sistem(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        try {
            r.put("marka", Build.MANUFACTURER);
            r.put("model", Build.MODEL);
            r.put("android", Build.VERSION.RELEASE);
            r.put("sdk", Build.VERSION.SDK_INT);
            r.put("cekirdek", Runtime.getRuntime().availableProcessors());
            r.put("calisma", android.os.SystemClock.elapsedRealtime() / 1000);

            android.content.Intent bat = c.registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (bat != null) {
                int level = bat.getIntExtra(android.os.BatteryManager.EXTRA_LEVEL, -1);
                int scale = bat.getIntExtra(android.os.BatteryManager.EXTRA_SCALE, 100);
                int st = bat.getIntExtra(android.os.BatteryManager.EXTRA_STATUS, -1);
                r.put("pil", level >= 0 ? Math.round(level * 100f / scale) : -1);
                r.put("sarj", st == android.os.BatteryManager.BATTERY_STATUS_CHARGING || st == android.os.BatteryManager.BATTERY_STATUS_FULL);
                r.put("pilSicaklik", bat.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0);
            }

            android.app.ActivityManager am = (android.app.ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            r.put("ramToplam", mi.totalMem);
            r.put("ramBos", mi.availMem);

            android.os.StatFs fs = new android.os.StatFs(android.os.Environment.getDataDirectory().getPath());
            r.put("depoToplam", fs.getTotalBytes());
            r.put("depoBos", fs.getAvailableBytes());

            String ag = "Yok";
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= 23) {
                android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
                if (nc != null) {
                    if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) ag = "Wi-Fi";
                    else if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)) ag = "Mobil veri";
                    else if (nc.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) ag = "Ethernet";
                    else ag = "Bağlı";
                }
            }
            r.put("ag", ag);

            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            r.put("surum", pi.versionName);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    private boolean izinVar() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void kurulumIzni(PluginCall call) {
        JSObject r = new JSObject();
        r.put("izin", izinVar());
        call.resolve(r);
    }

    @PluginMethod
    public void izinAyari(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    private File apkFile() {
        File dir = new File(getContext().getCacheDir(), "guncelleme");
        dir.mkdirs();
        return new File(dir, "JARVIS.apk");
    }

    /** Kurulmuş (ya da daha eski) güncelleme dosyası ~120 MB yer kaplamasın. */
    private void eskiApkSil() {
        try {
            File f = apkFile();
            if (!f.exists()) return;
            Context c = getContext();
            PackageInfo yeni = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
            PackageInfo ben = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            //noinspection ResultOfMethodCallIgnored
            if (yeni == null || yeni.versionCode <= ben.versionCode) f.delete();
        } catch (Exception ignored) { }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] b = new byte[256 * 1024];
        try (InputStream in = new java.io.FileInputStream(f)) { int n; while ((n = in.read(b)) > 0) md.update(b, 0, n); }
        StringBuilder hex = new StringBuilder();
        for (byte x : md.digest()) hex.append(String.format("%02x", x));
        return hex.toString();
    }

    /** { parts: [driveId...], size, sha256 } → indirir, doğrular, kurulumu başlatır. "ilerleme" olayı: { pct } */
    @PluginMethod
    public void indirKur(PluginCall call) {
        if (busy) { call.reject("Güncelleme zaten indiriliyor"); return; }
        JSArray parts = call.getArray("parts");
        long total = call.getLong("size", 0L);
        String want = call.getString("sha256", "");
        if (parts == null || parts.length() == 0) { call.reject("Güncelleme dosyası yok"); return; }
        busy = true;
        new Thread(() -> {
            File out = apkFile();
            try {
                // Daha önce indirilip kurulmamış aynı dosya duruyorsa yeniden indirilmez
                if (want != null && !want.isEmpty() && out.exists() && (total <= 0 || out.length() == total) && want.equalsIgnoreCase(sha256(out))) {
                    kur(out);
                    JSObject r = new JSObject();
                    r.put("ok", true);
                    call.resolve(r);
                    return;
                }
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long got = 0, last = 0;
                byte[] buf = new byte[256 * 1024];
                try (FileOutputStream f = new FileOutputStream(out)) {
                    for (int p = 0; p < parts.length(); p++) {
                        HttpURLConnection con = (HttpURLConnection) new URL(DRIVE_DL + parts.getString(p)).openConnection();
                        con.setConnectTimeout(20000);
                        con.setReadTimeout(60000);
                        con.setInstanceFollowRedirects(true);
                        int code = con.getResponseCode();
                        String ct = con.getContentType();
                        if (code != 200) throw new Exception("Drive HTTP " + code);
                        if (ct != null && ct.contains("text/html")) throw new Exception("Drive dosyayı vermedi (paylaşım ayarı)");
                        try (InputStream in = con.getInputStream()) {
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                f.write(buf, 0, n);
                                md.update(buf, 0, n);
                                got += n;
                                if (total > 0 && got - last > 500_000) {
                                    last = got;
                                    JSObject ev = new JSObject();
                                    ev.put("pct", Math.round(got * 100.0 / total));
                                    notifyListeners("ilerleme", ev);
                                }
                            }
                        } finally {
                            con.disconnect();
                        }
                    }
                }
                if (total > 0 && got != total) throw new Exception("İndirme eksik (" + got + "/" + total + " bayt)");
                StringBuilder hex = new StringBuilder();
                for (byte b : md.digest()) hex.append(String.format("%02x", b));
                if (want != null && !want.isEmpty() && !hex.toString().equalsIgnoreCase(want))
                    throw new Exception("İndirilen dosya doğrulanamadı (sha256 uyuşmuyor)");
                kur(out);
                JSObject r = new JSObject();
                r.put("ok", true);
                call.resolve(r);
            } catch (Exception e) {
                out.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                busy = false;
            }
        }).start();
    }

    private void kur(File apk) {
        Context c = getContext();
        Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(i);
    }
}
