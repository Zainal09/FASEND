package com.zeesend.app;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends Activity {
    private static final String BASE = "https://zeesend.local/";
    private static final int PICK = 1, PERM = 2, NOTIFY = 3;
    private static final String CHANNEL = "pesan";
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pending;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF09090F);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(p.createIntent(), PICK);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    public void run() { handlePermission(request); }
                });
            }
        });
        createChannel();
        web.addJavascriptInterface(new Bridge(), "Native"); // halaman hanya dari aset aplikasi
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return true; // aplikasi tidak pernah berpindah ke halaman lain
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                openFrom(getIntent());
            }
        });
        setContentView(web);
        web.loadDataWithBaseURL(BASE, readAsset("index.html"), "text/html", "utf-8", null);
    }

    // NotificationChannel dibuat lewat refleksi karena build memakai android.jar API 23
    private void createChannel() {
        try {
            Class<?> type = Class.forName("android.app.NotificationChannel");
            Object channel = type.getConstructor(String.class, CharSequence.class, int.class)
                    .newInstance(CHANNEL, "Pesan baru", 4);
            NotificationManager.class.getMethod("createNotificationChannel", type).invoke(notifications(), channel);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    private NotificationManager notifications() {
        return (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private class Bridge {
        @JavascriptInterface
        public void ask() {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (Build.VERSION.SDK_INT >= 33) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, NOTIFY);
                    }
                }
            });
        }

        @JavascriptInterface
        public void notify(String chat, String topic, String title, String text) {
            Intent open = new Intent(MainActivity.this, MainActivity.class)
                    .putExtra("chat", chat).putExtra("topic", topic)
                    .setData(Uri.parse("fasend:" + chat));
            PendingIntent tap = PendingIntent.getActivity(MainActivity.this, 0, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | 0x04000000 /* FLAG_IMMUTABLE */);
            try {
                Notification.Builder b = Notification.Builder.class.getConstructor(Context.class, String.class)
                        .newInstance(MainActivity.this, CHANNEL);
                b.setSmallIcon(getApplicationInfo().icon).setContentTitle(title).setContentText(text)
                        .setContentIntent(tap).setAutoCancel(true);
                notifications().notify(chat, 0, b.build());
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        }

        @JavascriptInterface
        public void cancel(String chat) {
            notifications().cancel(chat, 0);
        }

        @JavascriptInterface
        public void clear() {
            notifications().cancelAll();
        }
    }

    private void openFrom(Intent intent) {
        String chat = intent.getStringExtra("chat"), topic = intent.getStringExtra("topic");
        if (chat == null || topic == null) return;
        intent.removeExtra("chat");
        web.evaluateJavascript("openFrom(" + JSONObject.quote(chat) + "," + JSONObject.quote(topic) + ")", null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        setIntent(intent);
        openFrom(intent);
    }

    private String permissionFor(String resource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        return null;
    }

    private void handlePermission(PermissionRequest request) {
        String wanted = permissionFor(request.getResources()[0]);
        if (wanted == null || !BASE.startsWith(request.getOrigin().toString())) {
            request.deny();
            return;
        }
        if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(wanted) == PackageManager.PERMISSION_GRANTED) {
            request.grant(request.getResources());
        } else {
            pending = request;
            requestPermissions(new String[]{wanted}, PERM);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != PERM || pending == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) pending.grant(pending.getResources());
        else pending.deny();
        pending = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileCallback = null;
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("goBack()", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    private String readAsset(String name) {
        try {
            InputStream in = getAssets().open(name);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return out.toString("UTF-8");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
