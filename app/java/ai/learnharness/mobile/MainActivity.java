package ai.learnharness.mobile;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {

    private static final int REQ_SPEECH = 1001;
    private static final int REQ_FILE_CHOOSER = 1002;
    // Public search/tutorial sites often refuse the app's short UA or block it
    // as "unusual"; browser-like headers keep 360/Bing and article pages usable.
    private static final String BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
    private WebView web;
    private ValueCallback<Uri[]> filePathCallback;
    private SharedPreferences prefs;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> live = new ConcurrentHashMap<>();
    private String speechCallId = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("lh_store", Context.MODE_PRIVATE);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // The UI only ever loads android_asset pages. Do not expose arbitrary
        // file:// URLs, local file reads from scripts, or universal CORS.
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setBackgroundColor(isDark() ? 0xFF101012 : 0xFFF7F5F0);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    try { filePathCallback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                filePathCallback = callback;
                Intent intent;
                try {
                    intent = params.createIntent();
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择学习资料"), REQ_FILE_CHOOSER);
                } catch (Exception e) {
                    filePathCallback = null;
                    try { callback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);

        applySystemBars(isDark());
        web.loadUrl("file:///android_asset/www/index.html");
    }

    private boolean isDark() {
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private void applySystemBars(boolean dark) {
        Window w = getWindow();
        int bg = dark ? 0xFF101012 : 0xFFF7F5F0;
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(bg);
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
        if (!dark) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        w.getDecorView().setSystemUiVisibility(flags);
    }

    /** Only the bundled asset pages may load in-app; everything else is handed
     *  to the system browser (and only for safe, user-recognisable schemes). */
    private boolean handleUrl(String url) {
        if (url == null) return true;
        if (url.startsWith("file:///android_asset/")) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)
                || "mailto".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
                Toast.makeText(this, "没有可以打开链接的应用", Toast.LENGTH_SHORT).show();
            }
        }
        return true;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // The activity handles uiMode itself, so tell the web UI to re-resolve
        // "follow system" instead of waiting for an app restart.
        js("window.__lhSystemTheme && window.__lhSystemTheme(" + (isDark() ? "true" : "false") + ")");
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        // Also re-sync after coming back from the system settings, in case the
        // configuration change happened while this activity was stopped.
        js("window.__lhSystemTheme && window.__lhSystemTheme(" + (isDark() ? "true" : "false") + ")");
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        // Closing the activity must not leave the executor, sockets, or the
        // WebView around (each request holds a connection in `live`).
        pool.shutdownNow();
        for (HttpURLConnection c : live.values()) {
            try { c.disconnect(); } catch (Exception ignored) {}
        }
        live.clear();
        if (web != null) {
            try { web.removeJavascriptInterface("Android"); } catch (Exception ignored) {}
            try { web.destroy(); } catch (Exception ignored) {}
            web = null;
        }
        super.onDestroy();
    }

    private void superBack() {
        super.onBackPressed();
    }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(window.__lhBack ? String(window.__lhBack()) : 'false')", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                boolean handled = value != null && value.contains("true");
                if (!handled) superBack();
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> cb = filePathCallback;
            filePathCallback = null;
            if (cb == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) results[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            cb.onReceiveValue(results);
            return;
        }
        if (requestCode == REQ_SPEECH) {
            String id = speechCallId;
            speechCallId = null;
            if (id == null) return;
            String text = "";
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (list != null && !list.isEmpty()) text = list.get(0);
            }
            emitSpeech(id, text);
        }
    }

    private void js(final String code) {
        if (web == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                try { web.evaluateJavascript(code, null); } catch (Exception ignored) {}
            }
        });
    }

    private void emitDelta(String id, String text) {
        js("window.__lhDelta(" + JSONObject.quote(id) + "," + JSONObject.quote(text) + ")");
    }

    private void emitDone(String id, String full) {
        js("window.__lhDone(" + JSONObject.quote(id) + "," + JSONObject.quote(full) + ")");
    }

    private void emitError(String id, String msg) {
        js("window.__lhError(" + JSONObject.quote(id) + "," + JSONObject.quote(msg) + ")");
    }

    private void emitSpeech(String id, String text) {
        js("window.__lhSpeech(" + JSONObject.quote(id) + "," + JSONObject.quote(text) + ",true)");
    }

    /* ------------------------------------------------------------------ */

    public class Bridge {

        @JavascriptInterface
        public String load(String key) {
            return prefs.getString(key, "");
        }

        @JavascriptInterface
        public void save(String key, String value) {
            prefs.edit().putString(key, value).apply();
        }

        @JavascriptInterface
        public String version() {
            // Single source of truth: the manifest version, so the UI, the
            // bridge and the APK can never drift apart again.
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName == null ? "" : info.versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean isDark() {
            return MainActivity.this.isDark();
        }

        @JavascriptInterface
        public void setBars(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    applySystemBars(dark);
                    if (web != null) web.setBackgroundColor(dark ? 0xFF101012 : 0xFFF7F5F0);
                }
            });
        }

        @JavascriptInterface
        public void toast(final String text) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Toast.makeText(MainActivity.this, text, Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("LearnHarness", text));
        }

        @JavascriptInterface
        public void abort(String callId) {
            HttpURLConnection c = live.remove(callId);
            if (c != null) {
                try { c.disconnect(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void chat(String payloadJson, String callId) {
            final String id = callId;
            final String payload = payloadJson;
            pool.execute(new Runnable() {
                @Override public void run() { streamChat(payload, id); }
            });
        }

        @JavascriptInterface
        public void speak(final String callId) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    speechCallId = callId;
                    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
                    i.putExtra(RecognizerIntent.EXTRA_PROMPT, "说出你的想法");
                    i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
                    if (i.resolveActivity(getPackageManager()) == null) {
                        speechCallId = null;
                        emitSpeech(callId, "");
                        Toast.makeText(MainActivity.this, "这台设备没有可用的语音识别服务", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    try { startActivityForResult(i, REQ_SPEECH); }
                    catch (Exception e) { speechCallId = null; emitSpeech(callId, ""); }
                }
            });
        }

        @JavascriptInterface
        public void httpGet(final String url, final String callId) {
            pool.execute(new Runnable() {
                @Override public void run() { fetchText(url, callId, false); }
            });
        }

        @JavascriptInterface
        public void webGet(final String url, final String callId) {
            pool.execute(new Runnable() {
                @Override public void run() { fetchText(url, callId, true); }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Uri uri = Uri.parse(url);
                    String scheme = uri.getScheme();
                    if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)
                            && !"mailto".equalsIgnoreCase(scheme)) return;
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, uri);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "没有可以打开链接的应用", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }
    }

    /* ------------------------------------------------------------------ */

    private void fetchText(String url, String callId, boolean browserLike) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            live.put(callId, conn);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            if (browserLike) {
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
                conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8");
                conn.setRequestProperty("User-Agent", BROWSER_UA);
            } else {
                conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                conn.setRequestProperty("User-Agent", "LearnHarness-Android/1.5");
            }
            int code = conn.getResponseCode();
            InputStream in = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            String body = readAll(in);
            if (body.length() > 800000) body = body.substring(0, 800000);
            js("window.__lhHttp(" + JSONObject.quote(callId) + "," + code + "," + JSONObject.quote(body) + ")");
        } catch (Exception e) {
            String m = e.getMessage();
            if (m == null) m = e.getClass().getSimpleName();
            js("window.__lhHttpError(" + JSONObject.quote(callId) + "," + JSONObject.quote(m) + ")");
        } finally {
            live.remove(callId);
            if (conn != null) { try { conn.disconnect(); } catch (Exception ignored) {} }
        }
    }

    private void streamChat(String payloadJson, String callId) {
        HttpURLConnection conn = null;
        try {
            JSONObject p = new JSONObject(payloadJson);
            String url = p.getString("url");
            String apiKey = p.optString("apiKey", "");
            String body = p.getJSONObject("body").toString();

            conn = (HttpURLConnection) new URL(url).openConnection();
            live.put(callId, conn);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(180000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Accept", "text/event-stream");
            conn.setRequestProperty("User-Agent", "LearnHarness-Android/1.5");
            if (apiKey != null && apiKey.length() > 0) {
                conn.setRequestProperty("Authorization", "Bearer " + apiKey);
            }

            OutputStream os = conn.getOutputStream();
            os.write(body.getBytes("UTF-8"));
            os.flush();
            os.close();

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                String msg = readAll(conn.getErrorStream());
                if (msg == null || msg.length() == 0) msg = "HTTP " + code;
                emitError(callId, "HTTP " + code + " · " + shorten(msg));
                live.remove(callId);
                try { conn.disconnect(); } catch (Exception ignored) {}
                return;
            }

            InputStream in = conn.getInputStream();
            BufferedReader reader = new BufferedReader(new InputStreamReader(in, "UTF-8"), 8192);
            StringBuilder full = new StringBuilder();
            StringBuilder pending = new StringBuilder();
            StringBuilder raw = new StringBuilder();
            long lastFlush = SystemClock.uptimeMillis();
            boolean sawSse = false;
            boolean sawReasoning = false;

            String line;
            while ((line = reader.readLine()) != null) {
                if (live.get(callId) == null) break; // aborted
                String t = line.trim();
                if (t.length() == 0) continue;
                if (!t.startsWith("data:")) {
                    raw.append(line);
                    continue;
                }
                sawSse = true;
                String data = t.substring(5).trim();
                if (data.equals("[DONE]")) break;
                if (data.length() == 0) continue;
                try {
                    JSONObject j = new JSONObject(data);
                    if (j.has("error")) {
                        emitError(callId, shorten(j.getJSONObject("error").optString("message", "服务商返回错误")));
                        live.remove(callId);
                        conn.disconnect();
                        return;
                    }
                    JSONArray choices = j.optJSONArray("choices");
                    if (choices == null || choices.length() == 0) continue;
                    JSONObject ch = choices.getJSONObject(0);
                    JSONObject delta = ch.optJSONObject("delta");
                    String piece = null;
                    if (delta != null) {
                        if (delta.has("reasoning_content") && !delta.isNull("reasoning_content")
                                && delta.getString("reasoning_content").length() > 0) {
                            sawReasoning = true;
                        }
                        if (delta.has("content") && !delta.isNull("content")) piece = delta.getString("content");
                    } else {
                        JSONObject message = ch.optJSONObject("message");
                        if (message != null && message.has("reasoning_content") && !message.isNull("reasoning_content")
                                && message.getString("reasoning_content").length() > 0) {
                            sawReasoning = true;
                        }
                        if (message != null && message.has("content") && !message.isNull("content")) {
                            piece = message.getString("content");
                        }
                    }
                    if (piece != null && piece.length() > 0) {
                        full.append(piece);
                        pending.append(piece);
                        long now = SystemClock.uptimeMillis();
                        if (pending.length() >= 220 || now - lastFlush > 55) {
                            emitDelta(callId, pending.toString());
                            pending.setLength(0);
                            lastFlush = now;
                        }
                    }
                } catch (Exception parseErr) {
                    // ignore malformed keep-alive chunks
                }
            }
            reader.close();

            if (!sawSse) {
                // provider ignored stream=true and returned a whole JSON body
                String whole = raw.toString().trim();
                if (whole.length() == 0) {
                    emitError(callId, "服务商返回了空响应");
                    live.remove(callId);
                    return;
                }
                try {
                    JSONObject j = new JSONObject(whole);
                    if (j.has("error")) {
                        emitError(callId, shorten(j.getJSONObject("error").optString("message", "服务商返回错误")));
                        live.remove(callId);
                        return;
                    }
                    JSONArray choices = j.getJSONArray("choices");
                    String content = choices.getJSONObject(0).getJSONObject("message").optString("content", "");
                    full.append(content);
                    pending.append(content);
                } catch (Exception e) {
                    emitError(callId, "无法解析响应：" + shorten(whole));
                    live.remove(callId);
                    return;
                }
            }

            if (pending.length() > 0) emitDelta(callId, pending.toString());
            if (full.length() == 0) {
                if (sawReasoning) {
                    emitError(callId, "模型只返回了思考过程，没有正文（可在设置里关闭深度思考，或改用 deepseek-flash）");
                } else {
                    emitError(callId, "模型没有返回内容（可能是模型名不对，或该模型不支持 Chat Completions）");
                }
            } else {
                emitDone(callId, full.toString());
            }
            live.remove(callId);
            try { conn.disconnect(); } catch (Exception ignored) {}
        } catch (Exception e) {
            String m = e.getMessage();
            if (m == null) m = e.getClass().getSimpleName();
            if (m.contains("abort") || m.contains("closed") || m.contains("Socket closed")) {
                emitDone(callId, "");
            } else {
                emitError(callId, "请求失败：" + m);
            }
            live.remove(callId);
            if (conn != null) { try { conn.disconnect(); } catch (Exception ignored) {} }
        }
    }

    private static String readAll(InputStream is) {
        if (is == null) return "";
        try {
            BufferedReader r = new BufferedReader(new InputStreamReader(is, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String l;
            while ((l = r.readLine()) != null) sb.append(l).append('\n');
            r.close();
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String shorten(String s) {
        if (s == null) return "";
        s = s.replaceAll("\\s+", " ").trim();
        return s.length() > 300 ? s.substring(0, 300) + "…" : s;
    }
}
