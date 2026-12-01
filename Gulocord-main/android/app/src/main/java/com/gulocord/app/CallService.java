package com.gulocord.app;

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

/**
 * Servico em primeiro plano: mantem o app vivo (e o microfone liberado) enquanto
 * voce esta numa call e usa outro app, como um jogo. A notificacao mostra o estado
 * e tem botoes para mutar o microfone, desligar o som e sair da call.
 */
public class CallService extends Service {

    public static final String ACTION_MUTE = "com.gulocord.app.MUTE";
    public static final String ACTION_DEAF = "com.gulocord.app.DEAF";
    public static final String ACTION_LEAVE = "com.gulocord.app.LEAVE";

    public interface ActionListener {
        void onAction(String action);
    }

    public static volatile ActionListener actionListener;

    // estado mostrado na notificacao (guardado aqui para valer mesmo antes do servico ligar)
    private static volatile boolean stMuted = false;
    private static volatile boolean stDeaf = false;
    private static volatile String stName = "";
    private static volatile CallService instance;

    private static final String CHANNEL = "call";
    private static final int NOTIF_ID = 1;

    private PowerManager.WakeLock wakeLock;

    /** Chamado quando voce toca num botao da notificacao: repassa ao site. */
    public static void dispatch(String action) {
        String shortName = null;
        if (ACTION_MUTE.equals(action)) shortName = "mute";
        else if (ACTION_DEAF.equals(action)) shortName = "deaf";
        else if (ACTION_LEAVE.equals(action)) shortName = "leave";
        ActionListener l = actionListener;
        if (shortName != null && l != null) l.onAction(shortName);
    }

    /** Chamado pelo site quando muda o microfone, o som ou a call. */
    public static void update(boolean muted, boolean deaf, String name) {
        stMuted = muted;
        stDeaf = deaf;
        stName = name == null ? "" : name;
        CallService s = instance;
        if (s != null) s.refresh();
    }

    private void refresh() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            nm.notify(NOTIF_ID, buildNotification());
        } catch (Exception ignored) {
        }
    }

    private PendingIntent actionIntent(String action, int code) {
        Intent i = new Intent(this, CallActionReceiver.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(
                this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder nb = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);

        String title = stName.isEmpty() ? "Gulocord" : "Gulocord · " + stName;
        String text = "Microfone: " + (stMuted ? "mutado" : "ligado")
                + "  ·  Som: " + (stDeaf ? "desligado" : "ligado");

        nb.setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .addAction(android.R.drawable.ic_btn_speak_now,
                        stMuted ? "Desmutar" : "Mutar", actionIntent(ACTION_MUTE, 10))
                .addAction(android.R.drawable.ic_lock_silent_mode,
                        stDeaf ? "Ligar som" : "Desligar som", actionIntent(ACTION_DEAF, 11))
                .addAction(android.R.drawable.ic_menu_close_clear_cancel,
                        "Sair da call", actionIntent(ACTION_LEAVE, 12));
        return nb.build();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(
                    CHANNEL, "Call em andamento", NotificationManager.IMPORTANCE_LOW));
        }

        Notification n = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIF_ID, n);
            }
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "gulocord:call");
            wakeLock.acquire(6 * 60 * 60 * 1000L);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        instance = null;
        stMuted = false;
        stDeaf = false;
        stName = "";
        super.onDestroy();
    }
}
