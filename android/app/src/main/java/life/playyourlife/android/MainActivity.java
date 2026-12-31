package life.playyourlife.android;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.os.PowerManager;
import android.view.WindowInsets;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.MimeTypeMap;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Collections;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String SITE = "https://playyourlife.ru";
    private static final String BASE = "/";
    private static final String HOME = SITE + BASE;
    private static final int WINDOW_BACKGROUND = Color.rgb(7, 13, 32);
    private static final int EXPORT_DOCUMENT = 1;
    private static final int NOTIFICATION_PERMISSION = 2;
    private static final int PICK_MATERIAL = 3;
    private static final int SAVE_MATERIAL = 4;
    private static final int TASK_DICTATION = 5;
    private String dictationToken;
    private ValueCallback<Uri[]> pendingFile;
    private ByteArrayOutputStream material;
    private String materialName;
    private String materialToken;
    private int materialSize;
    private boolean choosingDestination;
    private WebView web;
    private WebMessagePort nativePort;
    private OneDriveLogin oneDrive;
    private Bundle pendingShare;
    private String pendingExport;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(WINDOW_BACKGROUND);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) settings.setSafeBrowsingEnabled(true);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                String url = view.getUrl();
                if (url == null || !isApp(Uri.parse(url)) || pendingFile != null) return false;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                String[] types = params.getAcceptTypes();
                if (types.length == 1 && types[0].contains("/")) picker.setType(types[0]);
                pendingFile = callback;
                try { startActivityForResult(picker, PICK_MATERIAL); }
                catch (ActivityNotFoundException | SecurityException error) {
                    finishPicker(null);
                    Toast.makeText(MainActivity.this, "Не удалось открыть выбор файла", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                finishPicker(null);
                closeChannel();
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (url.equals(view.getUrl()) && isApp(Uri.parse(url))) connectChannel();
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!request.getMethod().equals("GET") || !isApp(request.getUrl())) return null;
                return bundledResponse(request.getUrl());
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (isApp(url)) {
                    String from = view.getUrl();
                    if (from != null && !isApp(Uri.parse(from))) {
                        view.loadUrl(url.toString());
                        return true;
                    }
                    return false;
                }
                if (isTickTick(url) || isZenMoney(url)
                        || isBridgeCallback(url, BuildConfig.TICKTICK_BRIDGE)
                        || isBridgeCallback(url, BuildConfig.ZENMONEY_BRIDGE)) return false;
                if (isHttps(url)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (ActivityNotFoundException ignored) {
                        Toast.makeText(MainActivity.this, "Не найден браузер для этой ссылки", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
        });
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(WINDOW_BACKGROUND);
        content.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            // Сужаем область самого WebView, чтобы position:fixed оставался внутри системных панелей.
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                var bars = insets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                var keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(content);
        content.requestApplyInsets();
        String path = saved == null ? null : saved.getString("page");
        pendingShare = saved == null ? readShare(getIntent()) : saved.getBundle("share");
        if (saved == null) new TaskScheduler(this).accept(getIntent());
        String route = reminderRoute(getIntent());
        if (route == null && "quick-add".equals(getIntent().getStringExtra("pyl_widget_action"))) route = "#tasks";
        web.loadUrl(route != null ? HOME + route : path != null && isApp(Uri.parse(path)) ? path : HOME);
    }

    private static String reminderRoute(Intent intent) {
        Uri data = intent.getData();
        if (data == null || !"pyl-reminder".equals(data.getScheme()) || !"open".equals(data.getAuthority())) return null;
        String route = intent.getStringExtra(ReminderReceiver.ROUTE);
        return ReminderReceiver.validRoute(route) ? route : null;
    }

    private static Bundle readShare(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction()) || !"text/plain".equals(intent.getType())) return null;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null || text.toString().trim().isEmpty()) return null;
        Bundle share = new Bundle();
        share.putString("text", clip(text.toString(), 2000));
        share.putString("subject", clip(intent.getStringExtra(Intent.EXTRA_SUBJECT), 100));
        return share;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (OneDriveLogin.ACTION.equals(intent.getAction())) {
            if (oneDrive != null) oneDrive.accept(intent.getData());
            return;
        }
        setIntent(intent);
        new TaskScheduler(this).accept(intent);
        Bundle share = readShare(intent);
        if (share != null) {
            pendingShare = share;
            deliverShare();
        }
        String route = reminderRoute(intent);
        if (route != null) web.loadUrl(HOME + route);
    }

    private static String clip(String value, int limit) {
        if (value == null || value.length() <= limit) return value == null ? "" : value;
        int end = Character.isHighSurrogate(value.charAt(limit - 1)) ? limit - 1 : limit;
        return value.substring(0, end);
    }

    private void connectChannel() {
        closeChannel();
        WebMessagePort[] channels = web.createWebMessageChannel();
        nativePort = channels[0];
        nativePort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (port == nativePort) handleMessage(message.getData());
            }
        });
        web.postWebMessage(new WebMessage("pyl-native-v1", new WebMessagePort[] { channels[1] }), Uri.parse(SITE));
        deliverPermission(true);
        deliverShare();
    }

    private void finishPicker(Intent result) {
        ValueCallback<Uri[]> callback = pendingFile;
        pendingFile = null;
        if (callback == null) return;
        String url = web.getUrl();
        if (result == null || url == null || !isApp(Uri.parse(url))) {
            callback.onReceiveValue(null);
            return;
        }
        var clip = result.getClipData();
        int count = clip == null ? 1 : clip.getItemCount();
        if (count < 1 || count > 50) {
            Toast.makeText(this, "Можно выбрать до 50 файлов", Toast.LENGTH_SHORT).show();
            callback.onReceiveValue(null);
            return;
        }
        Uri[] files = new Uri[count];
        for (int i = 0; i < count; i++) {
            Uri uri = clip == null ? result.getData() : clip.getItemAt(i).getUri();
            if (uri == null || !"content".equals(uri.getScheme())) {
                callback.onReceiveValue(null);
                return;
            }
            files[i] = uri;
        }
        callback.onReceiveValue(files);
    }

    private void closeChannel() {
        oneDrive = null;
        material = null;
        if (nativePort != null) { nativePort.close(); nativePort = null; }
    }

    private void deliverShare() {
        if (pendingShare == null || nativePort == null) return;
        nativePort.postMessage(new WebMessage("{\"type\":\"share\",\"subject\":" + JSONObject.quote(pendingShare.getString("subject")) +
            ",\"text\":" + JSONObject.quote(pendingShare.getString("text")) + "}"));
    }

    private void deliverPermission(boolean initial) {
        if (nativePort == null) return;
        String value = ReminderReceiver.permitted(this) ? "granted" : initial && Build.VERSION.SDK_INT >= 33 ? "default" : "denied";
        var taskChannel = TaskScheduler.channel(this);
        boolean enabled = taskChannel.getImportance() != android.app.NotificationManager.IMPORTANCE_NONE;
        boolean headsUp = taskChannel.getImportance() >= android.app.NotificationManager.IMPORTANCE_HIGH;
        boolean sound = taskChannel.getSound() != null;
        boolean vibrate = taskChannel.shouldVibrate();
        nativePort.postMessage(new WebMessage("{\"dnd\":" + TaskScheduler.dndAccess(this)
            + ",\"overlay\":" + Settings.canDrawOverlays(this)
            + ",\"enabled\":" + enabled + ",\"headsUp\":" + headsUp + ",\"sound\":" + sound + ",\"vibrate\":" + vibrate + ",\"exact\":" + TaskScheduler.exact(this)
            + ",\"battery\":" + batteryOptimizationIgnored() + ",\"type\":\"permission\",\"initial\":" + initial + ",\"value\":\"" + value + "\"}"));
    }

    private boolean batteryOptimizationIgnored() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager manager = getSystemService(PowerManager.class);
        return manager == null || manager.isIgnoringBatteryOptimizations(getPackageName());
    }

    void sendAlarms(String json) {
        if (nativePort != null) nativePort.postMessage(new WebMessage(json));
    }

    private void alarmSettings(String page) {
        if ("diagnostics".equals(page)) {
            try { sendAlarms(new TaskScheduler(this).diagnostics().toString()); }
            catch (org.json.JSONException ignored) { }
            return;
        }
        if ("probe".equals(page)) { TaskScheduler.scheduleProbe(this); return; }
        if ("dnd".equals(page)) {
            if (Build.VERSION.SDK_INT >= 23) {
                try { startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)); }
                catch (ActivityNotFoundException | SecurityException error) { Toast.makeText(this, "Откройте доступ к режиму «Не беспокоить» в настройках Android", Toast.LENGTH_LONG).show(); }
            }
            return;
        }
        Uri app = Uri.parse("package:" + getPackageName());
        Intent target;
        if ("overlay".equals(page)) target = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, app);
        else if ("exact".equals(page) && Build.VERSION.SDK_INT >= 31)
            target = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app);
        else if ("battery".equals(page) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
            target = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app);
        else if ("important-channel".equals(page))
            target = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, TaskScheduler.importantChannel(this).getId());
        else if ("channel".equals(page)) target = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
            .putExtra(Settings.EXTRA_CHANNEL_ID, TaskScheduler.CHANNEL);
        else return;
        try { startActivity(target); }
        catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this, "Откройте настройки приложения в Android", Toast.LENGTH_LONG).show();
        }
    }

    private void handleMessage(String data) {
        if (data == null || data.length() > 5_000_000) return;
        try {
            JSONObject message = new JSONObject(data);
            switch (message.optString("type")) {
                case "onedrive-start" -> {
                    String token = message.getString("token");
                    if (!token.matches("[a-f0-9-]{36}") || nativePort == null || web.getUrl() == null
                            || !isApp(Uri.parse(web.getUrl()))) return;
                    WebMessagePort channel = nativePort;
                    oneDrive = new OneDriveLogin(this, token, (login, reply) -> {
                        if (oneDrive != login || nativePort != channel) return;
                        oneDrive = null;
                        if (web.getUrl() != null && isApp(Uri.parse(web.getUrl())))
                            channel.postMessage(new WebMessage(reply));
                    });
                    oneDrive.start();
                }
                case "onedrive-cancel" -> {
                    if (oneDrive != null && oneDrive.token.equals(message.optString("token"))) oneDrive = null;
                }
                case "task-dictation" -> {
                    if (dictationToken != null) return;
                    dictationToken = clip(message.getString("token"), 64);
                    Intent speech = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "ru-RU")
                        .putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Название задачи");
                    try { startActivityForResult(speech, TASK_DICTATION); }
                    catch (ActivityNotFoundException | SecurityException error) { finishDictation("", true); }
                }
                case "share-accepted" -> pendingShare = null;
                case "request-permission" -> {
                    if (Build.VERSION.SDK_INT >= 33 && !ReminderReceiver.permitted(this))
                        requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATION_PERMISSION);
                    else deliverPermission(false);
                }
                case "reminder" -> ReminderReceiver.send(this, clip(message.optString("title"), 120),
                    clip(message.optString("text"), 250), message.optString("hash"), clip(message.optString("tag"), 180));
                case "alarm-owner" -> {
                    var scheduler = new TaskScheduler(this);
                    String owner = message.getString("owner");
                    if (owner.isEmpty() && scheduler.hasGuestCommand()) sendAlarms("{\"type\":\"guest-reminder\"}");
                    else scheduler.selectOwner(owner);
                }
                case "alarm-retry" -> new TaskScheduler(this).retry(message.getString("token"));
                case "alarm-sync" -> new TaskScheduler(this).sync(message.getString("owner"), message.getJSONArray("items"));
                case "alarm-resolve" -> new TaskScheduler(this).resolve(message.getString("token"), message.getInt("minutes"));
                case "alarm-settings" -> alarmSettings(message.getString("page"));
                case "export" -> createDocument(message);
                case "material-start", "material-part" -> receiveMaterial(message);
                default -> { }
            }
        } catch (JSONException ignored) { /* Malformed messages require no action. */ }
    }

    // Порции до 192 КиБ, чтобы не передавать файл целиком одним сообщением WebView.
    private void receiveMaterial(JSONObject message) throws JSONException {
        if (choosingDestination || nativePort == null) return;
        String token = message.getString("token");
        if (!token.matches("[a-f0-9-]{36}")) return;
        if ("material-start".equals(message.getString("type"))) {
            int size = message.getInt("size");
            if (size < 0 || size > 20 * 1024 * 1024) return;
            materialSize = size;
            material = new ByteArrayOutputStream(size);
            materialName = clip(message.getString("name"), 200);
            materialToken = token;
        } else {
            if (material == null || !token.equals(materialToken) || material.size() != message.getInt("offset")) return;
            String part = message.getString("data");
            if (part.isEmpty() || part.length() > 262144) return;
            try {
                byte[] chunk = android.util.Base64.decode(part, android.util.Base64.DEFAULT);
                if (chunk.length == 0 || material.size() + chunk.length > materialSize) return;
                material.write(chunk, 0, chunk.length);
            } catch (IllegalArgumentException error) { material = null; return; }
        }
        if (material.size() < materialSize) {
            nativePort.postMessage(new WebMessage(new JSONObject().put("type", "material-next")
                .put("token", token).put("offset", material.size()).toString()));
            return;
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, materialName);
        choosingDestination = true;
        try { startActivityForResult(picker, SAVE_MATERIAL); }
        catch (ActivityNotFoundException | SecurityException error) {
            material = null;
            choosingDestination = false;
            Toast.makeText(this, "Не удалось открыть выбор папки", Toast.LENGTH_SHORT).show();
        }
    }

    private void saveMaterial(Uri destination) {
        choosingDestination = false;
        var bytes = material;
        material = null;
        if (bytes == null || destination == null || !"content".equals(destination.getScheme())) return;
        new Thread(() -> {
            try (var stream = getContentResolver().openOutputStream(destination)) {
                if (stream == null) throw new IOException("Output unavailable");
                bytes.writeTo(stream);
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> Toast.makeText(this, "Не удалось сохранить файл", Toast.LENGTH_SHORT).show());
                return;
            }
            runOnUiThread(() -> Toast.makeText(this, "Файл сохранён", Toast.LENGTH_SHORT).show());
        }, "material-export").start();
    }

    private void createDocument(JSONObject message) {
        if (pendingExport != null) return;
        String mime = message.optString("mime").split(";", 2)[0];
        if (!mime.matches("text/(plain|markdown|html)|application/json")) return;
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime).putExtra(Intent.EXTRA_TITLE, clip(message.optString("name"), 120));
        pendingExport = message.optString("text");
        try { startActivityForResult(picker, EXPORT_DOCUMENT); }
        catch (ActivityNotFoundException error) {
            pendingExport = null;
            Toast.makeText(this, "Не удалось открыть приложение для выбора файла", Toast.LENGTH_SHORT).show();
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == NOTIFICATION_PERMISSION) {
            deliverPermission(false);
            new TaskScheduler(this).refresh();
        }
    }

    private void finishDictation(String text, boolean unavailable) {
        if (dictationToken == null) return;
        String token = dictationToken;
        dictationToken = null;
        if (nativePort != null) nativePort.postMessage(new WebMessage("{\"type\":\"task-dictation\",\"token\":"
            + JSONObject.quote(token) + ",\"text\":" + JSONObject.quote(text) + ",\"unavailable\":" + unavailable + "}"));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == TASK_DICTATION) {
            var results = result == RESULT_OK && data != null
                ? data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS) : null;
            finishDictation(results == null || results.isEmpty() ? "" : results.get(0), false);
            return;
        }
        if (code == PICK_MATERIAL) { finishPicker(result == RESULT_OK ? data : null); return; }
        if (code == SAVE_MATERIAL) { saveMaterial(result == RESULT_OK && data != null ? data.getData() : null); return; }
        if (code != EXPORT_DOCUMENT) return;
        String text = pendingExport;
        pendingExport = null;
        if (text == null || result != RESULT_OK || data == null || data.getData() == null) return;
        try (var stream = getContentResolver().openOutputStream(data.getData())) {
            if (stream == null) throw new IOException("Output unavailable");
            stream.write(text.getBytes(StandardCharsets.UTF_8));
            Toast.makeText(this, "Файл сохранён", Toast.LENGTH_SHORT).show();
        } catch (IOException | SecurityException error) {
            Toast.makeText(this, "Не удалось сохранить файл", Toast.LENGTH_SHORT).show();
        }
    }

    private static boolean isHttps(Uri url) {
        return "https".equals(url.getScheme()) && (url.getPort() == -1 || url.getPort() == 443);
    }

    private static boolean isApp(Uri url) {
        String path = url.getPath();
        return isHttps(url) && "playyourlife.ru".equals(url.getHost()) && path != null && path.startsWith(BASE);
    }

    private static boolean isTickTick(Uri url) {
        return isHttps(url) && ("ticktick.com".equals(url.getHost()) || "www.ticktick.com".equals(url.getHost()));
    }

    private static boolean isZenMoney(Uri url) {
        return isHttps(url) && !BuildConfig.ZENMONEY_BRIDGE.isEmpty()
                && ("api.zenmoney.ru".equals(url.getHost()) || "zenmoney.ru".equals(url.getHost())
                    || "www.zenmoney.ru".equals(url.getHost()) || "my.zenmoney.ru".equals(url.getHost()));
    }

    private static boolean isBridgeCallback(Uri url, String bridge) {
        return !bridge.isEmpty()
            && isHttps(url)
            && bridge.equals("https://" + url.getHost())
            && "/callback".equals(url.getPath());
    }

    private WebResourceResponse bundledResponse(Uri url) {
        // Используем origin сайта, чтобы сохранить действующие правила Firebase и TickTick.
        // WebView раздаёт только файлы из APK в пределах пути этого приложения.
        String path = url.getPath().substring(BASE.length());
        if (path.isEmpty()) path = "index.html";
        if (!path.matches("[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*")) return missing();
        for (String segment : path.split("/")) if (segment.equals(".") || segment.equals("..")) return missing();

        try {
            String extension = path.substring(path.lastIndexOf('.') + 1);
            String type = switch (extension) {
                case "js", "mjs" -> "text/javascript";
                case "webmanifest" -> "application/manifest+json";
                case "woff2" -> "font/woff2";
                case "dict" -> "text/plain";
                default -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
            };
            if (type == null) type = "application/octet-stream";
            String encoding = type.startsWith("text/") || type.startsWith("application/json") ? "UTF-8" : null;
            return new WebResourceResponse(type, encoding, getAssets().open(path));
        } catch (IOException ignored) {
            return missing();
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        deliverPermission(true);
        TaskScheduler.resume(this);
        String current = web.getUrl();
        if (current != null && isApp(Uri.parse(current))) {
            web.evaluateJavascript("window.dispatchEvent(new Event('pyl-app-resume'))", null);
        }
    }

    @Override protected void onPause() {
        TaskScheduler.pause(this);
        web.onPause();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("page", web.getUrl());
        out.putBundle("share", pendingShare);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        String current = web.getUrl();
        if (current != null && isApp(Uri.parse(current))) {
            web.evaluateJavascript("!window.dispatchEvent(new Event('pyl-android-back',{cancelable:true}))", handled -> {
                if (!isFinishing() && !isDestroyed() && !"true".equals(handled)) goBackOrExit();
            });
            return;
        }
        goBackOrExit();
    }

    @SuppressWarnings("deprecation")
    private void goBackOrExit() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        finishPicker(null);
        closeChannel();
        if (web.getParent() instanceof ViewGroup parent) parent.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
