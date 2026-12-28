package life.playyourlife.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.function.BiConsumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// Публичный клиент. Адреса, разрешение и client ID не поступают из WebView или входящего Intent.
final class OneDriveLogin {
    static final String ACTION = "life.playyourlife.android.ONEDRIVE_RETURN";
    static final String RETURN = "life.playyourlife.android://oauth/onedrive";
    private static final String BASE = "https://login.microsoftonline.com/consumers/oauth2/v2.0/";
    private static final String SCOPE = "https://graph.microsoft.com/Files.ReadWrite offline_access";
    private final Activity host;
    private final BiConsumer<OneDriveLogin, String> deliver;
    private final String state = random(), verifier = random();
    private final long until = SystemClock.elapsedRealtime() + 180000;
    private boolean consumed;
    final String token;

    OneDriveLogin(Activity host, String token, BiConsumer<OneDriveLogin, String> deliver) {
        this.host = host;
        this.token = token;
        this.deliver = deliver;
    }
    private static String encode(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.NO_PADDING | Base64.NO_WRAP | Base64.URL_SAFE);
    }
    private static String random() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return encode(bytes);
    }
    static boolean validReturn(Uri data) {
        return data != null && data.isHierarchical() && data.getFragment() == null && data.toString().length() < 16384
            && RETURN.equals(data.buildUpon().clearQuery().build().toString());
    }
    private Uri.Builder common(Uri.Builder url) {
        return url.appendQueryParameter("client_id", BuildConfig.ONEDRIVE_CLIENT)
            .appendQueryParameter("scope", SCOPE).appendQueryParameter("redirect_uri", RETURN);
    }
    void start() {
        if (BuildConfig.ONEDRIVE_CLIENT.isEmpty()) { finish(null); return; }
        try {
            String challenge = encode(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
            Uri url = common(Uri.parse(BASE + "authorize").buildUpon()).appendQueryParameter("state", state)
                .appendQueryParameter("response_type", "code").appendQueryParameter("response_mode", "query")
                .appendQueryParameter("code_challenge", challenge).appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("prompt", "select_account").build();
            host.startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Exception error) { finish(null); }
    }
    void accept(Uri data) {
        if (consumed || !validReturn(data) || data.getQueryParameters("state").size() != 1
                || !state.equals(data.getQueryParameter("state"))) return;
        consumed = true;
        String code = data.getQueryParameter("code");
        if (SystemClock.elapsedRealtime() >= until || data.getQueryParameter("error") != null
                || code == null || code.isEmpty() || data.getQueryParameters("code").size() != 1) {
            finish(null);
            return;
        }
        new Thread(() -> {
            try { finish(exchange(code)); }
            catch (Exception error) { finish(null); }
        }, "pyl-onedrive").start();
    }
    private JSONObject exchange(String code) throws Exception {
        byte[] body = common(new Uri.Builder()).appendQueryParameter("grant_type", "authorization_code")
            .appendQueryParameter("code_verifier", verifier).appendQueryParameter("code", code)
            .build().getEncodedQuery().getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection http = (HttpsURLConnection) new URL(BASE + "token").openConnection();
        try {
            http.setInstanceFollowRedirects(false);
            http.setUseCaches(false);
            http.setConnectTimeout(15000);
            http.setReadTimeout(15000);
            http.setRequestMethod("POST");
            http.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            http.setDoOutput(true);
            try (var out = http.getOutputStream()) { out.write(body); }
            if (http.getResponseCode() != 200) return null;
            try (var stream = http.getInputStream(); var bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = stream.read(buffer)) != -1;) {
                    if (bytes.size() + n > 65536) return null;
                    bytes.write(buffer, 0, n);
                }
                JSONObject response = new JSONObject(bytes.toString("UTF-8"));
                JSONObject result = new JSONObject().put("access_token", response.getString("access_token"))
                    .put("scope", response.getString("scope")).put("expires_in", response.getLong("expires_in"));
                if (response.has("refresh_token")) result.put("refresh_token", response.getString("refresh_token"));
                return result;
            }
        } finally { http.disconnect(); }
    }
    private void finish(JSONObject result) {
        host.runOnUiThread(() -> {
            String value = result == null || SystemClock.elapsedRealtime() >= until ? "null" : result.toString();
            deliver.accept(this, "{\"type\":\"onedrive-result\",\"token\":" + JSONObject.quote(token) + ",\"result\":" + value + "}");
        });
    }
}
