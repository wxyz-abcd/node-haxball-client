package com.nodehaxball.client;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Updates the app from a release APK (the in-app updater, see src/features/update/).
 * The APK is downloaded and installed with a PackageInstaller session: Android asks the user to
 * confirm, and only accepts it if it is signed with the same key.
 * (Not with ACTION_VIEW: that installer screen is translucent over this landscape-only app; when
 * the update closes the app it rotates, recreates itself, retries and reports a failed install.)
 * Install results arrive as "installStatus" events: { status: "confirm" | "failed", message }.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private final OkHttpClient client = new OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build();
    private static final String ACTION_INSTALL_STATUS = "com.nodehaxball.client.INSTALL_STATUS";
    private Call download;
    private final BroadcastReceiver statusReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(confirm);
                }
                notifyStatus("confirm", null);
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                // On success Android restarts nothing: it just closes this app. Cancelling is a failure too.
                notifyStatus(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "failed",
                    intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            }
        }
    };

    @Override
    public void load() {
        ContextCompat.registerReceiver(getContext(), statusReceiver, new IntentFilter(ACTION_INSTALL_STATUS),
            ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        try {
            getContext().unregisterReceiver(statusReceiver);
        } catch (IllegalArgumentException ignored) {
        }
    }

    /** The installed version: { versionName, versionCode }. */
    @PluginMethod
    public void getInfo(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            PackageInfo info = pm.getPackageInfo(getContext().getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionName", info.versionName);
            result.put("versionCode", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode);
            call.resolve(result);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject(e.getMessage());
        }
    }

    /** Whether the user allowed this app to install apps (Android 8+ asks once, in the settings). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", canRequestInstalls());
        call.resolve(result);
    }

    /** Opens the settings page where the user allows this app to install apps. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    /**
     * Downloads the APK at `url` (progress in "progress" events: { received, total }) and starts
     * installing it. Resolves once the installation is handed to Android (see "installStatus").
     */
    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("url is required");
            return;
        }
        if (!canRequestInstalls()) {
            call.reject("Installing apps is not allowed", "NOT_ALLOWED");
            return;
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs()) {
            call.reject("Could not create " + dir);
            return;
        }
        File apk = new File(dir, "update.apk");
        if (download != null) download.cancel();
        download = client.newCall(new Request.Builder().url(url).build());
        download.enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException e) {
                call.reject(c.isCanceled() ? "cancelled" : (e.getMessage() != null ? e.getMessage() : "Network error"));
            }

            @Override
            public void onResponse(Call c, Response response) {
                try (Response r = response) {
                    ResponseBody body = r.body();
                    if (!r.isSuccessful() || body == null) {
                        call.reject("HTTP " + r.code());
                        return;
                    }
                    long total = body.contentLength();
                    long received = 0;
                    long lastEvent = 0;
                    byte[] buffer = new byte[64 * 1024];
                    try (InputStream in = body.byteStream(); OutputStream out = new FileOutputStream(apk)) {
                        int n;
                        while ((n = in.read(buffer)) != -1) {
                            out.write(buffer, 0, n);
                            received += n;
                            long now = System.currentTimeMillis();
                            if (now - lastEvent > 150) {
                                lastEvent = now;
                                notifyProgress(received, total);
                            }
                        }
                    }
                    notifyProgress(received, total);
                    install(apk);
                    call.resolve();
                } catch (Exception e) {
                    call.reject(e.getMessage() != null ? e.getMessage() : "Download failed");
                }
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        if (download != null) download.cancel();
        call.resolve();
    }

    private boolean canRequestInstalls() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void notifyProgress(long received, long total) {
        JSObject data = new JSObject();
        data.put("received", received);
        data.put("total", total);
        notifyListeners("progress", data);
    }

    private void notifyStatus(String status, String message) {
        JSObject data = new JSObject();
        data.put("status", status);
        if (message != null) data.put("message", message);
        notifyListeners("installStatus", data);
    }

    private void install(File apk) throws IOException {
        PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getContext().getPackageName());
        params.setSize(apk.length());
        int sessionId = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(sessionId)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("update.apk", 0, apk.length())) {
                byte[] buffer = new byte[64 * 1024];
                int n;
                while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
                session.fsync(out);
            }
            Intent statusIntent = new Intent(ACTION_INSTALL_STATUS).setPackage(getContext().getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pending = PendingIntent.getBroadcast(getContext(), sessionId, statusIntent, flags);
            session.commit(pending.getIntentSender());
        } catch (IOException | RuntimeException e) {
            installer.abandonSession(sessionId);
            throw e;
        } finally {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
        }
    }
}
