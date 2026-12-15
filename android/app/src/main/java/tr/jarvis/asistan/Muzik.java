package tr.jarvis.asistan;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentUris;
import android.provider.MediaStore;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import android.content.Intent;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * MP3 çalar. Web (WebView) oynatıcısı, Android ses tanıma her başladığında ses odağını kaybedip müziği
 * duraklatıyordu. Bu oynatıcı ses odağı istemez, bu yüzden "Jarvis" dinlenirken de çalmaya devam eder.
 * Şarkılar uygulamanın kendi klasörüne (files/muzik) kopyalanır.
 */
@CapacitorPlugin(name = "Muzik", permissions = {
        @Permission(alias = "muzik13", strings = { android.Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "muzikEski", strings = { android.Manifest.permission.READ_EXTERNAL_STORAGE })
})
public class Muzik extends Plugin {

    private String izinAdi() { return android.os.Build.VERSION.SDK_INT >= 33 ? "muzik13" : "muzikEski"; }

    // ---------------------------------------------------------------- telefondaki müzikleri tarama (MediaStore)
    /** Telefondaki şarkıları tarar (ilk seferde izin ister). { parcalar, izin } */
    @PluginMethod
    public void tara(PluginCall call) {
        if (getPermissionState(izinAdi()) == PermissionState.GRANTED || !call.getBoolean("izinIste", true)) taraSonuc(call);
        else requestPermissionForAlias(izinAdi(), call, "taraIzin");
    }

    @PermissionCallback
    private void taraIzin(PluginCall call) { taraSonuc(call); }

    private void taraSonuc(PluginCall call) {
        boolean izin = getPermissionState(izinAdi()) == PermissionState.GRANTED;
        JSArray a = new JSArray();
        if (izin) {
            String[] proj = { MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.DURATION };
            // Zil sesleri, bildirim sesleri ve 30 sn'den kısa kayıtlar (sesli mesajlar) alınmaz
            String sel = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.Audio.Media.DURATION + " >= 30000";
            try (Cursor c = getContext().getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, proj, sel, null,
                    MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC")) {
                while (c != null && c.moveToNext()) {
                    String title = c.getString(1), artist = c.getString(2);
                    String name = title == null ? "Şarkı" : title;
                    if (artist != null && !artist.isEmpty() && !artist.startsWith("<")) name = artist + " - " + name;
                    JSObject o = new JSObject();
                    o.put("id", "ms:" + c.getLong(0));
                    o.put("name", name);
                    o.put("size", c.getLong(3));
                    a.put(o);
                }
            } catch (Exception ignored) { }
        }
        JSObject r = new JSObject();
        r.put("izin", izin);
        r.put("parcalar", a);
        call.resolve(r);
    }

    private MediaPlayer mp;
    private String curId;
    private float vol = 1f;

    private File dir() {
        File d = new File(getContext().getFilesDir(), "muzik");
        d.mkdirs();
        return d;
    }

    private static String temiz(String s) {
        String t = s == null ? "" : s.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", " ").trim();
        if (t.length() > 120) t = t.substring(0, 120);
        return t.isEmpty() ? "sarki.mp3" : t;
    }

    /** "1733230000000_0_Ad Soyad - Şarkı.mp3" → "Ad Soyad - Şarkı" */
    private static String gorunenAd(String dosya) {
        String s = dosya.replaceFirst("^\\d+_\\d+_", "");
        int dot = s.lastIndexOf('.');
        if (dot > 0) s = s.substring(0, dot);
        s = s.replace('_', ' ').trim();
        return s.isEmpty() ? "Şarkı" : s;
    }

    // ---------------------------------------------------------------- liste
    @PluginMethod
    public void liste(PluginCall call) {
        JSArray a = new JSArray();
        File[] fs = dir().listFiles();
        if (fs != null) {
            Arrays.sort(fs, (x, y) -> x.getName().compareTo(y.getName()));
            for (File f : fs) {
                if (f.getName().endsWith(".part")) continue;
                JSObject o = new JSObject();
                o.put("id", f.getName());
                o.put("name", gorunenAd(f.getName()));
                o.put("size", f.length());
                a.put(o);
            }
        }
        JSObject r = new JSObject();
        r.put("parcalar", a);
        call.resolve(r);
    }

    @PluginMethod
    public void sec(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("audio/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, i, "secSonuc");
    }

    @ActivityCallback
    private void secSonuc(PluginCall call, ActivityResult res) {
        if (call == null) return;
        JSObject r = new JSObject();
        Intent d = res.getData();
        if (res.getResultCode() != Activity.RESULT_OK || d == null) { r.put("eklenen", 0); call.resolve(r); return; }
        List<Uri> uris = new ArrayList<>();
        ClipData cd = d.getClipData();
        if (cd != null) for (int k = 0; k < cd.getItemCount(); k++) uris.add(cd.getItemAt(k).getUri());
        else if (d.getData() != null) uris.add(d.getData());
        new Thread(() -> {
            int n = 0;
            String hata = null;
            for (Uri u : uris) {
                try {
                    File out = new File(dir(), System.currentTimeMillis() + "_" + n + "_" + temiz(adBul(u)));
                    File tmp = new File(out.getPath() + ".part");
                    try (InputStream in = getContext().getContentResolver().openInputStream(u);
                         FileOutputStream f = new FileOutputStream(tmp)) {
                        if (in == null) throw new Exception("Dosya açılamadı");
                        byte[] buf = new byte[256 * 1024];
                        int k;
                        while ((k = in.read(buf)) > 0) f.write(buf, 0, k);
                    }
                    if (!tmp.renameTo(out)) throw new Exception("Kaydedilemedi");
                    n++;
                } catch (Exception e) {
                    hata = e.getMessage();
                }
            }
            r.put("eklenen", n);
            if (hata != null) r.put("hata", hata);
            call.resolve(r);
        }).start();
    }

    private String adBul(Uri u) {
        try (Cursor c = getContext().getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) { }
        String p = u.getLastPathSegment();
        return p != null ? p : "sarki.mp3";
    }

    /** Yalnızca uygulamaya elle eklenen kopyaları siler (telefonun kendi dosyalarına dokunmaz). */
    @PluginMethod
    public void sil(PluginCall call) {
        String id = call.getString("id", "");
        if (id.equals(curId)) birak();
        if (!id.startsWith("ms:") && !id.contains("/") && !id.contains("..")) new File(dir(), id).delete();
        call.resolve();
    }

    // ---------------------------------------------------------------- çalma
    private void birak() {
        if (mp != null) {
            try { mp.release(); } catch (Exception ignored) { }
            mp = null;
        }
        curId = null;
    }

    private JSObject durumObj() {
        JSObject o = new JSObject();
        boolean on = false;
        int pos = 0, dur = 0;
        if (mp != null) {
            try { on = mp.isPlaying(); pos = mp.getCurrentPosition(); dur = mp.getDuration(); } catch (Exception ignored) { }
        }
        o.put("playing", on);
        o.put("pos", pos);
        o.put("dur", dur);
        o.put("id", curId);
        return o;
    }

    private void olay(String tip) {
        JSObject o = durumObj();
        o.put("tip", tip);
        notifyListeners("durum", o);
    }

    @PluginMethod
    public void cal(PluginCall call) {
        String id = call.getString("id", "");
        try {
            birak();
            mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            if (id.startsWith("ms:")) {
                mp.setDataSource(getContext(), ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, Long.parseLong(id.substring(3))));
            } else {
                File f = new File(dir(), id);
                if (!f.exists() || id.contains("/")) throw new Exception("Dosya bulunamadı");
                mp.setDataSource(f.getPath());
            }
            mp.setOnCompletionListener(p -> olay("bitti"));
            mp.setOnErrorListener((p, w, e) -> { olay("hata"); return true; });
            mp.prepare();
            mp.setVolume(vol, vol);
            mp.start();
            curId = id;
            olay("caliyor");
            call.resolve(durumObj());
        } catch (Exception e) {
            birak();
            call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    @PluginMethod
    public void devam(PluginCall call) {
        if (mp != null && !mp.isPlaying()) { mp.start(); olay("caliyor"); }
        call.resolve(durumObj());
    }

    @PluginMethod
    public void duraklat(PluginCall call) {
        if (mp != null && mp.isPlaying()) { mp.pause(); olay("durdu"); }
        call.resolve(durumObj());
    }

    @PluginMethod
    public void dur(PluginCall call) {
        birak();
        olay("durdu");
        call.resolve();
    }

    @PluginMethod
    public void konum(PluginCall call) {
        if (mp != null) try { mp.seekTo(call.getInt("ms", 0)); } catch (Exception ignored) { }
        call.resolve(durumObj());
    }

    @PluginMethod
    public void ses(PluginCall call) {
        vol = Math.max(0f, Math.min(1f, call.getFloat("v", 1f)));
        if (mp != null) try { mp.setVolume(vol, vol); } catch (Exception ignored) { }
        call.resolve();
    }

    @PluginMethod
    public void durum(PluginCall call) {
        call.resolve(durumObj());
    }

    @Override
    protected void handleOnDestroy() {
        birak();
        super.handleOnDestroy();
    }
}
