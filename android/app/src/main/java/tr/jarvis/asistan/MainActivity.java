package tr.jarvis.asistan;

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(Guncelleme.class);
        registerPlugin(Muzik.class);
        registerPlugin(Uygulama.class);
        registerPlugin(Rehber.class);
        registerPlugin(Obd.class);
        registerPlugin(ArkaPlan.class);
        registerPlugin(Piper.class);
        registerPlugin(YerelZeka.class);
        registerPlugin(SesTanima.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Geri tuşu: açık pencere (ayarlar, müzik, OBD…) varsa onu kapatır, yoksa uygulamayı kapatmadan arka plana alır
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView w = getBridge() == null ? null : getBridge().getWebView();
                if (w == null) { moveTaskToBack(true); return; }
                w.evaluateJavascript("!!(window.jarvisGeri && window.jarvisGeri())", v -> { if (!"true".equals(v)) moveTaskToBack(true); });
            }
        });
        // Arka planda dinleme: uygulama görünmezken de sayfa (JavaScript) öncelikli kalsın, sistem onu kapatmasın
        try {
            WebView w = getBridge().getWebView();
            if (Build.VERSION.SDK_INT >= 26 && w != null) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        } catch (Exception ignored) { }
    }
}
