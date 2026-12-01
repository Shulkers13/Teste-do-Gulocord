package com.gulocord.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;

public class MainActivity extends Activity {
    private static final int REQ_WEB_PERMS = 1;
    private static final int REQ_NOTIF = 2;
    private static final int REQ_FILE = 3;
    private static final int REQ_SCREEN = 4;

    private WebView web;
    private PermissionRequest pendingWebPermission;
    private ValueCallback<Uri[]> fileCallback;
    private int pendingEdge = 1280;
    private int pendingFps = 15;

    private String appHost() {
        return Uri.parse(getString(R.string.app_url)).getHost();
    }

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.addJavascriptInterface(new Bridge(), "GulocordNative");

        CallService.actionListener = new CallService.ActionListener() {
            @Override
            public void onAction(final String action) {
                runOnUiThread(() -> {
                    if (web != null) {
                        web.evaluateJavascript("window.__gCallAction&&window.__gCallAction('" + action + "')", null);
                    }
                });
            }
        };

        ScreenService.listener = new ScreenService.Listener() {
            @Override
            public void onFrame(final String jpegBase64) {
                runOnUiThread(() -> {
                    if (web != null) {
                        web.evaluateJavascript("window.__gFrame&&window.__gFrame('" + jpegBase64 + "')", null);
                    }
                });
            }

            @Override
            public void onState(final String state) {
                jsState(state);
            }
        };

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if ("blob".equals(scheme) || "data".equals(scheme)) return true; // nao sair do app
                if (u.getHost() != null && u.getHost().equals(appHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    Uri origin = request.getOrigin();
                    if (origin == null || origin.getHost() == null || !origin.getHost().equals(appHost())) {
                        request.deny();
                        return;
                    }
                    ArrayList<String> need = new ArrayList<>();
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && !has(Manifest.permission.RECORD_AUDIO)) {
                            need.add(Manifest.permission.RECORD_AUDIO);
                        }
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && !has(Manifest.permission.CAMERA)) {
                            need.add(Manifest.permission.CAMERA);
                        }
                    }
                    if (need.isEmpty()) {
                        request.grant(request.getResources());
                    } else {
                        pendingWebPermission = request;
                        requestPermissions(need.toArray(new String[0]), REQ_WEB_PERMS);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
        }

        web.loadUrl(getString(R.string.app_url));
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_WEB_PERMS || pendingWebPermission == null) return;

        ArrayList<String> ok = new ArrayList<>();
        for (String r : pendingWebPermission.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && has(Manifest.permission.RECORD_AUDIO)) ok.add(r);
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && has(Manifest.permission.CAMERA)) ok.add(r);
        }
        if (ok.isEmpty()) pendingWebPermission.deny();
        else pendingWebPermission.grant(ok.toArray(new String[0]));
        pendingWebPermission = null;
    }

    private void jsState(final String state) {
        runOnUiThread(() -> {
            if (web != null) {
                web.evaluateJavascript("window.__gScreenState&&window.__gScreenState('" + state + "')", null);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_SCREEN) {
            if (resultCode == RESULT_OK && data != null) {
                Intent i = new Intent(this, ScreenService.class);
                i.putExtra("code", resultCode);
                i.putExtra("data", data);
                i.putExtra("edge", pendingEdge);
                i.putExtra("fps", pendingFps);
                try {
                    if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                    else startService(i);
                } catch (Exception e) {
                    jsState("error");
                }
            } else {
                jsState("denied");
            }
            return;
        }
        if (requestCode == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        moveTaskToBack(true); // nao fecha: a call continua
    }

    @Override
    protected void onDestroy() {
        ScreenService.listener = null;
        CallService.actionListener = null;
        stopService(new Intent(this, ScreenService.class));
        stopService(new Intent(this, CallService.class));
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** Ponte chamada pelo site: call, compartilhamento de tela. */
    private class Bridge {
        @JavascriptInterface
        public void startScreenShare(final int edge, final int fps) {
            runOnUiThread(() -> {
                pendingEdge = edge;
                pendingFps = fps;
                try {
                    MediaProjectionManager m =
                            (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
                    startActivityForResult(m.createScreenCaptureIntent(), REQ_SCREEN);
                } catch (Exception e) {
                    jsState("error");
                }
            });
        }

        @JavascriptInterface
        public void stopScreenShare() {
            runOnUiThread(() -> stopService(new Intent(MainActivity.this, ScreenService.class)));
        }

        @JavascriptInterface
        public void frameAck() {
            ScreenService.ack();
        }

        @JavascriptInterface
        public void setCallState(final boolean muted, final boolean deaf, final String name) {
            runOnUiThread(() -> CallService.update(muted, deaf, name));
        }

        @JavascriptInterface
        public void setInCall(final boolean on) {
            runOnUiThread(() -> {
                Intent i = new Intent(MainActivity.this, CallService.class);
                try {
                    if (on) {
                        if (!has(Manifest.permission.RECORD_AUDIO)) return;
                        if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
                        else startService(i);
                    } else {
                        stopService(i);
                    }
                } catch (Exception ignored) {
                }
            });
        }
    }
}
