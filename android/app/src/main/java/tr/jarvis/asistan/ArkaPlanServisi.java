package tr.jarvis.asistan;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

/**
 * Arka planda dinleme: uygulama arka plandayken (ya da ekran kapalıyken) "Jarvis" dinlemesi ve cevaplar sürsün diye
 * bildirimli ön plan servisi. Servis yalnızca uygulamayı canlı tutar ve mikrofon iznini arka planda geçerli kılar;
 * dinleme, yapay zekâ ve seslendirme www/app.js içinde çalışmaya devam eder.
 */
public class ArkaPlanServisi extends Service {

    static final String KANAL = "jarvis_arka";
    static final int NO = 4711;
    static final String DURDUR = "tr.jarvis.asistan.ARKA_DURDUR";

    static volatile boolean calisiyor = false;
    static volatile Runnable durunca = null;     // bildirimden "Durdur" denince eklentiye haber verilir

    private PowerManager.WakeLock kilit;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && DURDUR.equals(intent.getAction())) {
            Runnable r = durunca;
            if (r != null) r.run();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NO, bildirim(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(NO, bildirim());
        } catch (Exception e) {
            // Android 14+: mikrofon izni yoksa ya da uygulama ekranda değilken başlatıldıysa izin verilmez
            calisiyor = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        calisiyor = true;
        if (kilit == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                kilit = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jarvis:arkaplan");
                kilit.setReferenceCounted(false);
                kilit.acquire();
            }
        }
        return START_NOT_STICKY;   // uygulama kapanırsa kendiliğinden yeniden başlamaz (JavaScript tarafı yoktur)
    }

    private Notification bildirim() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            NotificationChannel k = new NotificationChannel(KANAL, "Arka planda dinleme", NotificationManager.IMPORTANCE_LOW);
            k.setShowBadge(false);
            nm.createNotificationChannel(k);
        }
        int bayrak = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent ac = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pAc = PendingIntent.getActivity(this, 0, ac, bayrak);
        PendingIntent pDur = PendingIntent.getService(this, 1, new Intent(this, ArkaPlanServisi.class).setAction(DURDUR), bayrak);
        return new NotificationCompat.Builder(this, KANAL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("JARVIS dinliyor")
            .setContentText("\"Jarvis\" diye seslenebilirsiniz.")
            .setContentIntent(pAc)
            .addAction(0, "Durdur", pDur)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Uygulama son kullanılanlardan kaydırılıp kapatıldı: dinleyecek bir şey kalmadı
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        calisiyor = false;
        if (kilit != null && kilit.isHeld()) kilit.release();
        kilit = null;
        super.onDestroy();
    }
}
