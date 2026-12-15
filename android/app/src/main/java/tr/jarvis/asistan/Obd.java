package tr.jarvis.asistan;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;

import androidx.core.content.ContextCompat;
import androidx.core.content.IntentCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * OBD2 modu: Bluetooth ELM327 adaptörüyle ham komut alışverişi. Klasik Bluetooth (SPP) ve Bluetooth LE desteklenir.
 * Komutların anlamı ve cevapların çözümü www/obd.js içindedir.
 */
@SuppressLint("MissingPermission")   // izinler hazirla() ile istenir
@CapacitorPlugin(name = "Obd", permissions = {
        @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "konum", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
})
public class Obd extends Plugin {

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805F9B34FB");

    private final ExecutorService is = Executors.newSingleThreadExecutor();   // bağlanma ve komutlar sırayla
    private final Object kilit = new Object();
    private final StringBuilder gelen = new StringBuilder();

    private volatile BluetoothSocket soket;
    private volatile BluetoothGatt gatt;
    private volatile BluetoothGattCharacteristic yazilan;
    private volatile boolean bagli = false;

    // ---------------------------------------------------------------- izin ve Bluetooth durumu
    private String izinAdi() { return Build.VERSION.SDK_INT >= 31 ? "bt" : "konum"; }

    private BluetoothAdapter adaptor() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    /** Bluetooth izni ister ve Bluetooth kapalıysa açma penceresini gösterir. Hata: IZIN / KAPALI / YOK */
    @PluginMethod
    public void hazirla(PluginCall call) {
        if (getPermissionState(izinAdi()) == PermissionState.GRANTED) hazirlaSon(call);
        else requestPermissionForAlias(izinAdi(), call, "btIzin");
    }

    @PermissionCallback
    private void btIzin(PluginCall call) {
        if (getPermissionState(izinAdi()) == PermissionState.GRANTED) hazirlaSon(call);
        else call.reject("IZIN");
    }

    private void hazirlaSon(PluginCall call) {
        BluetoothAdapter a = adaptor();
        if (a == null) { call.reject("YOK"); return; }
        if (!a.isEnabled()) {
            try { getActivity().startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)); } catch (Exception ignored) { }
            call.reject("KAPALI");
            return;
        }
        call.resolve();
    }

    // ---------------------------------------------------------------- cihaz listesi
    /** { tara } → { cihazlar: [{ ad, adres, ble, esli }] }. tara=true ise ~10 sn çevre taranır. */
    @PluginMethod
    public void cihazlar(PluginCall call) {
        boolean tara = call.getBoolean("tara", false);
        new Thread(() -> {
            try {
                BluetoothAdapter a = adaptor();
                Map<String, JSObject> l = new LinkedHashMap<>();
                for (BluetoothDevice d : a.getBondedDevices()) ekle(l, d, d.getType() == BluetoothDevice.DEVICE_TYPE_LE, true);
                if (tara) cevreyiTara(a, l);
                JSArray arr = new JSArray();
                synchronized (l) { for (JSObject o : l.values()) arr.put(o); }
                JSObject r = new JSObject();
                r.put("cihazlar", arr);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Cihazlar listelenemedi: " + e.getMessage());
            }
        }).start();
    }

    private void ekle(Map<String, JSObject> l, BluetoothDevice d, boolean ble, boolean esli) {
        String ad = d.getName();
        if (ad == null || ad.trim().isEmpty()) return;        // adsız cihazlar listeyi kalabalıklaştırır
        synchronized (l) {
            JSObject var = l.get(d.getAddress());
            if (var != null) {
                if (!ble && !var.optBoolean("esli")) var.put("ble", false);   // iki türü de varsa klasik bağlantı tercih edilir
                return;
            }
            JSObject o = new JSObject();
            o.put("ad", ad);
            o.put("adres", d.getAddress());
            o.put("ble", ble);
            o.put("esli", esli);
            l.put(d.getAddress(), o);
        }
    }

    private void cevreyiTara(BluetoothAdapter a, Map<String, JSObject> l) throws InterruptedException {
        BroadcastReceiver alici = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                BluetoothDevice d = IntentCompat.getParcelableExtra(i, BluetoothDevice.EXTRA_DEVICE, BluetoothDevice.class);
                if (d != null) ekle(l, d, d.getType() == BluetoothDevice.DEVICE_TYPE_LE, false);
            }
        };
        ScanCallback le = new ScanCallback() {
            @Override
            public void onScanResult(int tip, ScanResult r) { ekle(l, r.getDevice(), true, false); }
        };
        ContextCompat.registerReceiver(getContext(), alici, new IntentFilter(BluetoothDevice.ACTION_FOUND), ContextCompat.RECEIVER_EXPORTED);
        BluetoothLeScanner s = a.getBluetoothLeScanner();
        try {
            a.startDiscovery();
            if (s != null) s.startScan(le);
            Thread.sleep(10000);
        } finally {
            try { if (s != null) s.stopScan(le); } catch (Exception ignored) { }
            try { a.cancelDiscovery(); } catch (Exception ignored) { }
            try { getContext().unregisterReceiver(alici); } catch (Exception ignored) { }
        }
    }

    // ---------------------------------------------------------------- bağlantı
    /** { adres, ble } */
    @PluginMethod
    public void baglan(PluginCall call) {
        is.execute(() -> {
            kapat();
            try {
                BluetoothAdapter a = adaptor();
                BluetoothDevice d = a.getRemoteDevice(call.getString("adres", ""));
                a.cancelDiscovery();
                if (call.getBoolean("ble", false)) bleBaglan(d); else klasikBaglan(d);
                bagli = true;
                call.resolve();
            } catch (Exception e) {
                kapat();
                call.reject("BAGLANTI: " + e.getMessage());
            }
        });
    }

    private void klasikBaglan(BluetoothDevice d) throws IOException {
        IOException son = null;
        // Ucuz ELM327 kopyaları güvenli / güvensiz soketin yalnızca birini kabul edebiliyor
        for (int deneme = 0; deneme < 2; deneme++) {
            BluetoothSocket s = deneme == 0 ? d.createRfcommSocketToServiceRecord(SPP) : d.createInsecureRfcommSocketToServiceRecord(SPP);
            try {
                s.connect();
                soket = s;
                InputStream in = s.getInputStream();
                new Thread(() -> {
                    byte[] b = new byte[512];
                    try {
                        int n;
                        while ((n = in.read(b)) >= 0) al(b, n);
                    } catch (IOException ignored) { }
                    if (soket == s) koptu();
                }).start();
                return;
            } catch (IOException e) {
                son = e;
                try { s.close(); } catch (IOException ignored) { }
            }
        }
        throw son;
    }

    private void bleBaglan(BluetoothDevice d) throws Exception {
        CountDownLatch hazir = new CountDownLatch(1);
        String[] hata = { null };
        BluetoothGatt g = d.connectGatt(getContext(), false, new BluetoothGattCallback() {
            @Override
            public void onConnectionStateChange(BluetoothGatt g, int durum, int yeni) {
                if (yeni == BluetoothProfile.STATE_CONNECTED) g.discoverServices();
                else if (yeni == BluetoothProfile.STATE_DISCONNECTED) {
                    if (hazir.getCount() > 0) { hata[0] = "cihaz bağlantıyı kabul etmedi (" + durum + ")"; hazir.countDown(); }
                    else if (gatt == g) koptu();
                }
            }

            @Override
            public void onServicesDiscovered(BluetoothGatt g, int durum) {
                BluetoothGattCharacteristic[] ch = seriHat(g);
                BluetoothGattDescriptor ds = ch == null ? null : ch[0].getDescriptor(CCCD);
                if (ds == null) { hata[0] = "cihazda OBD veri hattı bulunamadı"; hazir.countDown(); return; }
                yazilan = ch[1];
                g.setCharacteristicNotification(ch[0], true);
                boolean notify = (ch[0].getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0;
                ds.setValue(notify ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.ENABLE_INDICATION_VALUE);
                if (!g.writeDescriptor(ds)) { hata[0] = "bildirim açılamadı"; hazir.countDown(); }
            }

            @Override
            public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor x, int durum) {
                if (durum != BluetoothGatt.GATT_SUCCESS) hata[0] = "bildirim açılamadı (" + durum + ")";
                hazir.countDown();
            }

            // API 33 altında eski, üstünde yeni geri çağrı gelir; yeni olanın varsayılanı eskisini çağırır
            @Override
            public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
                byte[] v = c.getValue();
                if (v != null) al(v, v.length);
            }
        }, BluetoothDevice.TRANSPORT_LE);
        gatt = g;
        if (!hazir.await(15, TimeUnit.SECONDS)) throw new IOException("zaman aşımı");
        if (hata[0] != null) throw new IOException(hata[0]);
    }

    /** { bildirim, yazma }: bilinen OBD servisleri öncelikli, yoksa standart olmayan ve iki yönü de olan ilk servis. */
    private static BluetoothGattCharacteristic[] seriHat(BluetoothGatt g) {
        BluetoothGattCharacteristic[] yedek = null;
        for (BluetoothGattService s : g.getServices()) {
            String u = s.getUuid().toString().toLowerCase();
            boolean bilinen = u.startsWith("0000fff0") || u.startsWith("0000ffe0") || u.startsWith("000018f0") || u.startsWith("e7810a71");
            if (!bilinen && u.startsWith("000018")) continue;  // pil, cihaz bilgisi vb.
            BluetoothGattCharacteristic oku = null, yaz = null;
            for (BluetoothGattCharacteristic c : s.getCharacteristics()) {
                int p = c.getProperties();
                if (oku == null && (p & (BluetoothGattCharacteristic.PROPERTY_NOTIFY | BluetoothGattCharacteristic.PROPERTY_INDICATE)) != 0) oku = c;
                if ((p & (BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)) != 0
                        && (yaz == null || yaz == oku)) yaz = c;
            }
            if (oku == null || yaz == null) continue;
            BluetoothGattCharacteristic[] r = { oku, yaz };
            if (bilinen) return r;
            if (yedek == null) yedek = r;
        }
        return yedek;
    }

    private void al(byte[] b, int n) {
        synchronized (kilit) {
            gelen.append(new String(b, 0, n, StandardCharsets.US_ASCII));
            kilit.notifyAll();
        }
    }

    private void koptu() {
        boolean vardi = bagli;
        kapat();
        if (vardi) notifyListeners("koptu", new JSObject());
    }

    private void kapat() {
        bagli = false;
        BluetoothSocket s = soket;
        BluetoothGatt g = gatt;
        soket = null; gatt = null; yazilan = null;
        if (s != null) try { s.close(); } catch (IOException ignored) { }
        if (g != null) { g.disconnect(); g.close(); }
        synchronized (kilit) { gelen.setLength(0); kilit.notifyAll(); }
    }

    @PluginMethod
    public void kes(PluginCall call) {
        kapat();
        call.resolve();
    }

    // ---------------------------------------------------------------- komut
    /** { k, ms } → { c }: komutu gönderir, ELM327 ">" gönderene kadar gelen metni döner. Hata: KOPTU / ZAMAN */
    @PluginMethod
    public void komut(PluginCall call) {
        is.execute(() -> {
            if (!bagli) { call.reject("KOPTU"); return; }
            try {
                synchronized (kilit) { gelen.setLength(0); }
                gonder(call.getString("k", "") + "\r");
                String c = bekle(call.getInt("ms", 3000));
                if (c == null) {
                    if (!bagli) { call.reject("KOPTU"); return; }
                    gonder(" ");                   // süren komutu keser; geç gelen cevap sonrakine karışmasın
                    bekle(800);
                    call.reject("ZAMAN");
                    return;
                }
                JSObject r = new JSObject();
                r.put("c", c);
                call.resolve(r);
            } catch (Exception e) {
                koptu();
                call.reject("KOPTU");
            }
        });
    }

    private void gonder(String s) throws IOException {
        byte[] b = s.getBytes(StandardCharsets.US_ASCII);
        BluetoothSocket k = soket;
        BluetoothGatt g = gatt;
        BluetoothGattCharacteristic c = yazilan;
        if (k != null) { k.getOutputStream().write(b); k.getOutputStream().flush(); return; }
        if (g == null || c == null) throw new IOException("bağlı değil");
        boolean cevapsiz = (c.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE) == 0;
        c.setWriteType(cevapsiz ? BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE : BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
        c.setValue(b);                             // komutlar 20 baytı geçmez
        for (int i = 0; i < 10; i++) {
            if (g.writeCharacteristic(c)) return;
            try { Thread.sleep(50); } catch (InterruptedException e) { break; }   // önceki yazma bitmemiş olabilir
        }
        throw new IOException("yazılamadı");
    }

    private String bekle(int ms) throws InterruptedException {
        long son = System.currentTimeMillis() + ms;
        synchronized (kilit) {
            while (true) {
                int i = gelen.indexOf(">");
                if (i >= 0) return gelen.substring(0, i).replace("\0", "");
                long kalan = son - System.currentTimeMillis();
                if (kalan <= 0 || !bagli) return null;
                kilit.wait(kalan);
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        kapat();
        is.shutdownNow();
    }
}
