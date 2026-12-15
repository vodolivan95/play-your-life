package life.playyourlife.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.ViewGroup;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String SITE = "https://vodolivan95.github.io";
    private static final String BASE = "/play-your-life/";
    private static final String HOME = SITE + BASE;
    private static final int WINDOW_BACKGROUND = Color.rgb(7, 13, 32);
    private WebView web;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(WINDOW_BACKGROUND);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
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
        web.loadUrl(path != null && isApp(Uri.parse(path)) ? path : HOME);
    }

    private static boolean isHttps(Uri url) {
        return "https".equals(url.getScheme()) && (url.getPort() == -1 || url.getPort() == 443);
    }

    private static boolean isApp(Uri url) {
        String path = url.getPath();
        return isHttps(url) && "vodolivan95.github.io".equals(url.getHost()) && path != null && path.startsWith(BASE);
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
        String current = web.getUrl();
        if (current != null && isApp(Uri.parse(current))) {
            web.evaluateJavascript("window.dispatchEvent(new Event('pyl-app-resume'))", null);
        }
    }

    @Override protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("page", web.getUrl());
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
        if (web.getParent() instanceof ViewGroup parent) parent.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
