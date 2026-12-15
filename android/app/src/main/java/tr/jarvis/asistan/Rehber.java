package tr.jarvis.asistan;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Phone;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Rehber, arama ve mesaj ("annemi ara", "Ali'ye WhatsApp'tan geliyorum yaz"). */
@CapacitorPlugin(name = "Rehber", permissions = {
        @Permission(alias = "rehber", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "arama", strings = { Manifest.permission.CALL_PHONE })
})
public class Rehber extends Plugin {

    // ---------------------------------------------------------------- rehber
    /** { kisiler: [{ id, ad, numara, cep, varsayilan }] } — izin yoksa ister, verilmezse "IZIN" hatası. */
    @PluginMethod
    public void kisiler(PluginCall call) {
        if (getPermissionState("rehber") == PermissionState.GRANTED) kisileriOku(call);
        else requestPermissionForAlias("rehber", call, "rehberIzin");
    }

    @PermissionCallback
    private void rehberIzin(PluginCall call) {
        if (getPermissionState("rehber") == PermissionState.GRANTED) kisileriOku(call);
        else call.reject("IZIN");
    }

    private void kisileriOku(PluginCall call) {
        new Thread(() -> {
            String[] alan = { Phone.CONTACT_ID, Phone.DISPLAY_NAME, Phone.NUMBER, Phone.TYPE, Phone.IS_SUPER_PRIMARY };
            JSArray a = new JSArray();
            try (Cursor c = getContext().getContentResolver().query(Phone.CONTENT_URI, alan, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    String ad = c.getString(1), no = c.getString(2);
                    if (ad == null || no == null) continue;
                    JSObject o = new JSObject();
                    o.put("id", c.getLong(0));
                    o.put("ad", ad);
                    o.put("numara", no);
                    o.put("cep", c.getInt(3) == Phone.TYPE_MOBILE);
                    o.put("varsayilan", c.getInt(4) != 0);
                    a.put(o);
                }
            } catch (Exception e) {
                call.reject(e.getMessage());
                return;
            }
            JSObject r = new JSObject();
            r.put("kisiler", a);
            call.resolve(r);
        }).start();
    }

    // ---------------------------------------------------------------- arama
    /** { numara } → doğrudan arar; arama izni yoksa tuş takımını açar. Sonuç: { arandi } */
    @PluginMethod
    public void ara(PluginCall call) {
        if (getPermissionState("arama") == PermissionState.GRANTED) aramaYap(call);
        else requestPermissionForAlias("arama", call, "aramaIzin");
    }

    @PermissionCallback
    private void aramaIzin(PluginCall call) { aramaYap(call); }

    private void aramaYap(PluginCall call) {
        boolean izin = getPermissionState("arama") == PermissionState.GRANTED;
        Uri u = Uri.fromParts("tel", call.getString("numara", ""), null);
        try {
            getActivity().startActivity(new Intent(izin ? Intent.ACTION_CALL : Intent.ACTION_DIAL, u));
            JSObject r = new JSObject();
            r.put("arandi", izin);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Arama başlatılamadı: " + e.getMessage());
        }
    }

    // ---------------------------------------------------------------- mesaj
    /** { numara (uluslararası, yalnızca rakam), metin } → WhatsApp sohbetini mesaj yazılmış olarak açar; gönderme tuşuna kullanıcı basar. */
    @PluginMethod
    public void whatsapp(PluginCall call) {
        Uri u = Uri.parse("https://wa.me/" + call.getString("numara", "") + "?text=" + Uri.encode(call.getString("metin", "")));
        for (String paket : new String[] { "com.whatsapp", "com.whatsapp.w4b" }) {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, u).setPackage(paket));
                call.resolve();
                return;
            } catch (ActivityNotFoundException ignored) { }
        }
        call.reject("WhatsApp bu telefonda yüklü değil");
    }

    /** { numara, metin } → SMS ekranını doldurulmuş olarak açar; gönderme tuşuna kullanıcı basar. */
    @PluginMethod
    public void sms(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", call.getString("numara", ""), null));
            i.putExtra("sms_body", call.getString("metin", ""));
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("SMS ekranı açılamadı: " + e.getMessage());
        }
    }
}
