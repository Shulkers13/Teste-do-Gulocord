package com.gulocord.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.Display;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Captura a tela do celular (MediaProjection) e manda quadros JPEG para o site,
 * que os transforma em video e transmite para a call.
 */
public class ScreenService extends Service {

    public interface Listener {
        void onFrame(String jpegBase64);
        void onState(String state);
    }

    public static volatile Listener listener;
    private static volatile ScreenService instance;

    private static final String CHANNEL = "screen";

    private HandlerThread thread;
    private Handler handler;
    private MediaProjection projection;
    private VirtualDisplay vd;
    private ImageReader reader;
    private DisplayManager dmgr;
    private DisplayManager.DisplayListener displayListener;

    private Image held;
    private boolean flushScheduled;
    private boolean inFlight;
    private long lastSent;
    private int edge = 1280;
    private int fps = 15;
    private int dpi = 320;
    private int capW;
    private int capH;

    /** O site avisa que terminou de desenhar o quadro anterior. */
    public static void ack() {
        final ScreenService s = instance;
        if (s == null || s.handler == null) return;
        s.handler.post(new Runnable() {
            @Override
            public void run() {
                s.inFlight = false;
                s.trySend();
            }
        });
    }

    private static void notifyState(String state) {
        Listener l = listener;
        if (l != null) l.onState(state);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        thread = new HandlerThread("gulocord-screen");
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(
                    CHANNEL, "Compartilhando a tela", NotificationManager.IMPORTANCE_LOW));
        }
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(
                this, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder nb = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        Notification n = nb
                .setContentTitle("Gulocord")
                .setContentText("Sua tela está sendo compartilhada.")
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setContentIntent(pi)
                .setOngoing(true)
                .build();

        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else {
                startForeground(2, n);
            }
        } catch (Exception e) {
            notifyState("error");
            stopSelf();
            return START_NOT_STICKY;
        }

        final int code = intent.getIntExtra("code", 0);
        final Intent data = intent.getParcelableExtra("data");
        edge = Math.max(240, intent.getIntExtra("edge", 1280));
        fps = Math.max(1, Math.min(30, intent.getIntExtra("fps", 15)));

        handler.post(new Runnable() {
            @Override
            public void run() {
                begin(code, data);
            }
        });
        return START_NOT_STICKY;
    }

    private void begin(int code, Intent data) {
        try {
            MediaProjectionManager mpm =
                    (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            projection = mpm.getMediaProjection(code, data);
            projection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    stopSelf(); // o usuario parou pelo sistema
                }
            }, handler);

            dmgr = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
            int[] size = targetSize();
            startReader(size[0], size[1]);

            displayListener = new DisplayManager.DisplayListener() {
                @Override
                public void onDisplayAdded(int displayId) {
                }

                @Override
                public void onDisplayRemoved(int displayId) {
                }

                @Override
                public void onDisplayChanged(int displayId) {
                    if (displayId != Display.DEFAULT_DISPLAY) return;
                    int[] s = targetSize();
                    if (s[0] != capW || s[1] != capH) startReader(s[0], s[1]); // girou a tela
                }
            };
            dmgr.registerDisplayListener(displayListener, handler);
            notifyState("started");
        } catch (Exception e) {
            notifyState("error");
            stopSelf();
        }
    }

    private int[] targetSize() {
        Display d = dmgr.getDisplay(Display.DEFAULT_DISPLAY);
        DisplayMetrics dm = new DisplayMetrics();
        d.getRealMetrics(dm);
        dpi = dm.densityDpi;
        float scale = Math.min(1f, (float) edge / Math.max(dm.widthPixels, dm.heightPixels));
        int w = Math.max(2, Math.round(dm.widthPixels * scale) & ~1);
        int h = Math.max(2, Math.round(dm.heightPixels * scale) & ~1);
        return new int[]{w, h};
    }

    private void startReader(int w, int h) {
        if (held != null) {
            try {
                held.close();
            } catch (Exception ignored) {
            }
            held = null;
        }
        ImageReader old = reader;
        reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2);
        reader.setOnImageAvailableListener(new ImageReader.OnImageAvailableListener() {
            @Override
            public void onImageAvailable(ImageReader r) {
                onImage(r);
            }
        }, handler);
        if (vd == null) {
            vd = projection.createVirtualDisplay("gulocord", w, h, dpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
        } else {
            vd.resize(w, h, dpi);
            vd.setSurface(reader.getSurface());
        }
        if (old != null) {
            try {
                old.close();
            } catch (Exception ignored) {
            }
        }
        capW = w;
        capH = h;
    }

    private void onImage(ImageReader r) {
        Image img;
        try {
            img = r.acquireLatestImage();
        } catch (Exception e) {
            return;
        }
        if (img == null) return;
        if (held != null) {
            try {
                held.close();
            } catch (Exception ignored) {
            }
        }
        held = img;
        trySend();
    }

    private void trySend() {
        if (held == null) return;
        long now = SystemClock.elapsedRealtime();
        long wait = 1000L / fps - (now - lastSent);
        if (inFlight && now - lastSent < 2000) wait = Math.max(wait, 50);
        if (wait > 0) {
            if (!flushScheduled) {
                flushScheduled = true;
                handler.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        flushScheduled = false;
                        trySend();
                    }
                }, wait);
            }
            return;
        }
        Image img = held;
        held = null;
        encode(img);
    }

    private void encode(Image img) {
        Bitmap full = null;
        Bitmap crop = null;
        try {
            Image.Plane p = img.getPlanes()[0];
            ByteBuffer buf = p.getBuffer();
            int ps = p.getPixelStride();
            int rs = p.getRowStride();
            int w = img.getWidth();
            int h = img.getHeight();
            int rowPadding = rs - ps * w;
            full = Bitmap.createBitmap(w + rowPadding / ps, h, Bitmap.Config.ARGB_8888);
            full.copyPixelsFromBuffer(buf);
            Bitmap out = full;
            if (rowPadding != 0) {
                crop = Bitmap.createBitmap(full, 0, 0, w, h);
                out = crop;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream(96 * 1024);
            out.compress(Bitmap.CompressFormat.JPEG, 65, bos);
            String b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            inFlight = true;
            lastSent = SystemClock.elapsedRealtime();
            Listener l = listener;
            if (l != null) l.onFrame(b64);
        } catch (Exception ignored) {
        } finally {
            try {
                img.close();
            } catch (Exception ignored) {
            }
            if (crop != null) crop.recycle();
            if (full != null) full.recycle();
        }
    }

    @Override
    public void onDestroy() {
        try {
            if (dmgr != null && displayListener != null) dmgr.unregisterDisplayListener(displayListener);
        } catch (Exception ignored) {
        }
        try {
            if (held != null) held.close();
        } catch (Exception ignored) {
        }
        held = null;
        try {
            if (vd != null) vd.release();
        } catch (Exception ignored) {
        }
        vd = null;
        try {
            if (reader != null) reader.close();
        } catch (Exception ignored) {
        }
        reader = null;
        try {
            if (projection != null) projection.stop();
        } catch (Exception ignored) {
        }
        projection = null;
        if (thread != null) thread.quitSafely();
        instance = null;
        notifyState("stopped");
        super.onDestroy();
    }
}
