package com.nodehaxball.client;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.widget.Toast;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Saves files the page "downloads" (replays, clips, stadiums...), which the WebView itself ignores.
 * They go to Download/Node Haxball Client, where the user finds them in the Files app.
 * See src/platform/android/downloads.js.
 */
@CapacitorPlugin(name = "Files")
public class FilesPlugin extends Plugin {
    private static final String FOLDER = "Node Haxball Client";

    /**
     * { fileName, mimeType, data (base64), notice } -> { location }: where it was saved.
     * notice: the (translated) message Android shows afterwards; "{location}" becomes the location.
     */
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String fileName = call.getString("fileName");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String notice = call.getString("notice", "Saved: {location}");
        if (fileName == null || data == null) {
            call.reject("fileName and data are required");
            return;
        }
        fileName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            String location = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? saveWithMediaStore(fileName, mimeType, bytes)
                : saveToAppFolder(fileName, bytes);
            String message = notice.replace("{location}", location);
            getActivity().runOnUiThread(() -> Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show());
            JSObject result = new JSObject();
            result.put("location", location);
            call.resolve(result);
        } catch (IOException | IllegalArgumentException e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not save the file");
        }
    }

    // Android 10+: the public Downloads folder, without any permission.
    private String saveWithMediaStore(String fileName, String mimeType, byte[] bytes) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Could not create " + fileName);
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IOException("Could not write " + fileName);
            out.write(bytes);
        } catch (IOException e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        return Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/" + fileName;
    }

    // Android 8-9: the public folder needs a storage permission, so the app's own Download folder
    // (Android/data/<app>/files/Download), which file managers show too.
    private String saveToAppFolder(String fileName, byte[] bytes) throws IOException {
        File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = new File(getContext().getFilesDir(), Environment.DIRECTORY_DOWNLOADS);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Could not create " + dir);
        File file = new File(dir, fileName);
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        return file.getAbsolutePath();
    }
}
