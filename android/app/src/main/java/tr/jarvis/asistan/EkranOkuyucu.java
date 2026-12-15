package tr.jarvis.asistan;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Ekran okuma (Erişilebilirlik hizmeti). Kullanıcı ayarlardan açarsa çalışır.
 * - O an öndeki uygulamanın ekranındaki yazıları toplar (şifre alanları hariç).
 * - Android 11+ ekran görüntüsü alabilir: Car Scanner gibi göstergeleri çizimle gösteren uygulamalar için.
 * - JARVIS dışındaki son uygulamanın yazılarını bellekte tutar ("az önce baktığım ekranı oku").
 */
public class EkranOkuyucu extends AccessibilityService {

    static volatile EkranOkuyucu ornek;
    static volatile JSObject sonEkran;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Set<String> atla = new HashSet<>();
    private boolean planli = false;

    private final Runnable yakala = () -> {
        planli = false;
        try {
            JSObject s = oku(false);
            if (s != null && s.getString("metin", "").length() > 0) sonEkran = s;
        } catch (Exception ignored) { }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        ornek = this;
        atla.add(getPackageName());
        atla.add("com.android.systemui");
        // Ana ekran (başlatıcı) uygulamaları: son ekran olarak saklanmasın
        try {
            Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
            for (ResolveInfo r : getPackageManager().queryIntentActivities(home, 0)) atla.add(r.activityInfo.packageName);
        } catch (Exception ignored) { }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent e) {
        CharSequence p = e.getPackageName();
        if (p == null || atla.contains(p.toString()) || planli) return;
        planli = true;                       // en fazla 1,2 sn'de bir okunur
        h.postDelayed(yakala, 1200);
    }

    @Override
    public void onInterrupt() { }

    @Override
    public void onDestroy() {
        if (ornek == this) ornek = null;
        super.onDestroy();
    }

    @Override
    public boolean onUnbind(Intent intent) {
        if (ornek == this) ornek = null;
        return super.onUnbind(intent);
    }

    boolean jarvisMi(String paket) { return getPackageName().equals(paket); }

    /** Öndeki pencereyi okur. jarvisDahil=false ise JARVIS/ana ekran/sistem arayüzü için null döner. */
    JSObject oku(boolean jarvisDahil) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return null;
        CharSequence pk = root.getPackageName();
        String paket = pk == null ? "" : pk.toString();
        if (!jarvisDahil && atla.contains(paket)) return null;
        Set<String> parcalar = new LinkedHashSet<>();
        int[] sayac = { 0 };
        topla(root, parcalar, sayac, 0);
        StringBuilder sb = new StringBuilder();
        for (String s : parcalar) {
            if (sb.length() + s.length() > 12000) break;
            sb.append(s).append('\n');
        }
        JSObject o = new JSObject();
        o.put("paket", paket);
        o.put("ad", etiket(paket));
        o.put("metin", sb.toString().trim());
        o.put("zaman", System.currentTimeMillis());
        return o;
    }

    private void topla(AccessibilityNodeInfo n, Set<String> out, int[] sayac, int derinlik) {
        if (n == null || sayac[0]++ > 4000 || derinlik > 60) return;
        if (!n.isVisibleToUser()) return;
        if (n.isPassword()) return;          // şifre alanları okunmaz
        CharSequence t = n.getText();
        if (t == null || t.length() == 0) t = n.getContentDescription();
        if (t != null) {
            String s = t.toString().replaceAll("\\s+", " ").trim();
            if (!s.isEmpty() && s.length() < 2000) out.add(s);
        }
        for (int i = 0; i < n.getChildCount(); i++) topla(n.getChild(i), out, sayac, derinlik + 1);
    }

    String etiket(String paket) {
        try {
            PackageManager pm = getPackageManager();
            return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(paket, 0)));
        } catch (Exception e) {
            return paket;
        }
    }

    /** Ekran görüntüsü (Android 11+): JPEG data URL ya da null. Ana iş parçacığında çağırmayın. */
    String ekranGoruntusu() {
        if (Build.VERSION.SDK_INT < 30) return null;
        final String[] sonuc = { null };
        final CountDownLatch bitti = new CountDownLatch(1);
        try {
            takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
                @Override
                public void onSuccess(ScreenshotResult r) {
                    try {
                        HardwareBuffer hb = r.getHardwareBuffer();
                        Bitmap hw = Bitmap.wrapHardwareBuffer(hb, r.getColorSpace());
                        hb.close();
                        if (hw != null) {
                            Bitmap bmp = hw.copy(Bitmap.Config.ARGB_8888, false);
                            int w = bmp.getWidth(), hgt = bmp.getHeight();
                            float k = Math.min(1f, 1280f / Math.max(w, hgt));
                            Bitmap kucuk = k < 1f ? Bitmap.createScaledBitmap(bmp, Math.round(w * k), Math.round(hgt * k), true) : bmp;
                            ByteArrayOutputStream bo = new ByteArrayOutputStream();
                            kucuk.compress(Bitmap.CompressFormat.JPEG, 75, bo);
                            sonuc[0] = "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
                        }
                    } catch (Exception ignored) { }
                    bitti.countDown();
                }

                @Override
                public void onFailure(int code) { bitti.countDown(); }
            });
            bitti.await(4, TimeUnit.SECONDS);
        } catch (Exception ignored) { }
        return sonuc[0];
    }
}
