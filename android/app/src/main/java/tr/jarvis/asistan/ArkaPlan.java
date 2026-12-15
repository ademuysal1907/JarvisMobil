package tr.jarvis.asistan;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Arka planda dinleme servisini başlatır / durdurur. Olay: "durdu" (bildirimdeki Durdur'a basıldı). */
@CapacitorPlugin(name = "ArkaPlan")
public class ArkaPlan extends Plugin {

    @Override
    public void load() {
        super.load();
        ArkaPlanServisi.durunca = () -> notifyListeners("durdu", new JSObject());
    }

    @PluginMethod
    public void baslat(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.reject("IZIN");
            return;
        }
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), ArkaPlanServisi.class));
            call.resolve();
        } catch (Exception e) {
            call.reject("BASLAMADI: " + e.getMessage());
        }
    }

    @PluginMethod
    public void durdur(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ArkaPlanServisi.class));
        call.resolve();
    }

    @PluginMethod
    public void durum(PluginCall call) {
        JSObject r = new JSObject();
        r.put("acik", ArkaPlanServisi.calisiyor);
        call.resolve(r);
    }

    /** Sohbet/dinleme sürerken ekran kapanmasın (WebView'deki wakeLock her telefonda çalışmıyor). */
    @PluginMethod
    public void ekran(PluginCall call) {
        final boolean acik = Boolean.TRUE.equals(call.getBoolean("acik", false));
        if (getActivity() == null) { call.resolve(); return; }
        getActivity().runOnUiThread(() -> {
            if (acik) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        getContext().stopService(new Intent(getContext(), ArkaPlanServisi.class));
        super.handleOnDestroy();
    }
}
