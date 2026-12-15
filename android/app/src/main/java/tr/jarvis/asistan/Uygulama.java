package tr.jarvis.asistan;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Telefonda yüklü uygulamaları listeler ve açar ("WhatsApp'ı aç"). */
@CapacitorPlugin(name = "Uygulama")
public class Uygulama extends Plugin {

    @PluginMethod
    public void liste(PluginCall call) {
        new Thread(() -> {
            try {
                PackageManager pm = getContext().getPackageManager();
                Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> l = pm.queryIntentActivities(i, 0);
                String self = getContext().getPackageName();
                Set<String> seen = new HashSet<>();
                JSArray a = new JSArray();
                for (ResolveInfo r : l) {
                    String p = r.activityInfo.packageName;
                    if (p.equals(self) || !seen.add(p)) continue;
                    JSObject o = new JSObject();
                    o.put("paket", p);
                    o.put("ad", String.valueOf(r.loadLabel(pm)));
                    a.put(o);
                }
                JSObject res = new JSObject();
                res.put("uygulamalar", a);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        }).start();
    }

    // ---------------------------------------------------------------- ekran okuma
    @PluginMethod
    public void ekranIzni(PluginCall call) {
        JSObject r = new JSObject();
        r.put("acik", EkranOkuyucu.ornek != null);
        r.put("goruntu", Build.VERSION.SDK_INT >= 30);
        call.resolve(r);
    }

    @PluginMethod
    public void ekranAyari(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** Android 13+: Play Store dışından kurulan uygulamada "Kısıtlı ayarlara izin ver" bu ekranın ⋮ menüsündedir. */
    @PluginMethod
    public void uygulamaBilgisi(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    /** JARVIS'e dönmeden önce bakılan son uygulamanın ekran yazıları. */
    @PluginMethod
    public void ekranOku(PluginCall call) {
        if (EkranOkuyucu.ornek == null) { call.reject("IZIN"); return; }
        JSObject s = EkranOkuyucu.sonEkran;
        call.resolve(s != null ? s : new JSObject());
    }

    /** { paket, bekle(sn), goruntu } → uygulamayı açar, yüklenmesini bekler, yazıları (+ ekran görüntüsü) alır, JARVIS'e geri döner. */
    @PluginMethod
    public void uygulamaOku(PluginCall call) {
        EkranOkuyucu sv = EkranOkuyucu.ornek;
        if (sv == null) { call.reject("IZIN"); return; }
        String paket = call.getString("paket", "");
        int bekle = Math.max(2, Math.min(20, call.getInt("bekle", 4)));
        boolean goruntu = call.getBoolean("goruntu", true);
        Intent li = getContext().getPackageManager().getLaunchIntentForPackage(paket);
        if (li == null) { call.reject("Bu uygulama açılamıyor"); return; }
        li.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        new Thread(() -> {
            JSObject sonuc = null;
            try {
                getContext().startActivity(li);
                long t0 = System.currentTimeMillis(), bitis = t0 + bekle * 1000L;
                // Uygulama öne gelene ve istenen süre dolana kadar bekle (en fazla +6 sn öne gelmesi için)
                while (true) {
                    Thread.sleep(400);
                    JSObject s = sv.oku(true);
                    boolean onde = s != null && paket.equals(s.getString("paket"));
                    if (onde) sonuc = s;
                    long now = System.currentTimeMillis();
                    if (onde && now >= bitis) break;
                    if (now > bitis + 6000) break;
                }
                if (sonuc != null) {
                    EkranOkuyucu.sonEkran = sonuc;
                    if (goruntu) {
                        String img = sv.ekranGoruntusu();
                        if (img != null) sonuc.put("goruntu", img);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                // JARVIS'i öne getir (erişilebilirlik hizmeti arka plandan etkinlik başlatabilir)
                try {
                    Intent geri = new Intent(sv, MainActivity.class);
                    geri.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                    sv.startActivity(geri);
                } catch (Exception ignored) { }
            }
            if (sonuc == null) call.reject("Uygulama açılmadı ya da ekranı okunamadı");
            else call.resolve(sonuc);
        }).start();
    }

    @PluginMethod
    public void ac(PluginCall call) {
        String p = call.getString("paket", "");
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(p);
        if (i == null) { call.reject("Bu uygulama açılamıyor"); return; }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
