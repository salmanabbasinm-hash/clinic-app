package com.salman.cms;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.content.ContentValues;
import android.provider.MediaStore;
import android.util.Base64;

@CapacitorPlugin(name = "CmsNative")
public class CmsNative extends Plugin {

    @PluginMethod
    public void saveFile(PluginCall call) {
        try {
            String b64 = call.getString("data");
            String name = call.getString("name");
            if (name == null || name.length() == 0) name = "file.zip";
            String mime = call.getString("mime");
            if (mime == null || mime.length() == 0) mime = "application/zip";
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri u = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                OutputStream o = getContext().getContentResolver().openOutputStream(u);
                o.write(data);
                o.close();
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                dir.mkdirs();
                FileOutputStream o = new FileOutputStream(new File(dir, name));
                o.write(data);
                o.close();
            }
            JSObject r = new JSObject();
            r.put("ok", true);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("saveFile: " + e);
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean ok = true;
        if (Build.VERSION.SDK_INT >= 26) ok = getContext().getPackageManager().canRequestPackageInstalls();
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void askInstall(PluginCall call) {
        try {
            Intent i = new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("askInstall: " + e);
        }
    }

    private long savedId() {
        return getContext().getSharedPreferences("upd", Context.MODE_PRIVATE).getLong("id", -1);
    }

    private void saveId(long id) {
        getContext().getSharedPreferences("upd", Context.MODE_PRIVATE).edit().putLong("id", id).apply();
    }

    private Cursor queryId(long id) {
        if (id < 0) return null;
        DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        Cursor c = dm.query(new DownloadManager.Query().setFilterById(id));
        if (c != null && c.moveToFirst()) return c;
        if (c != null) c.close();
        return null;
    }

    @PluginMethod
    public void startUpdate(PluginCall call) {
        try {
            String url = call.getString("url");
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            long old = savedId();
            Cursor c = queryId(old);
            if (c != null) {
                int st = c.getInt(c.getColumnIndex(DownloadManager.COLUMN_STATUS));
                c.close();
                if (st == DownloadManager.STATUS_RUNNING || st == DownloadManager.STATUS_PENDING || st == DownloadManager.STATUS_PAUSED) {
                    call.resolve();
                    return;
                }
                dm.remove(old);
            }
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle("CMS update");
            r.setDescription("CMS.apk");
            r.setMimeType("application/vnd.android.package-archive");
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setAllowedOverMetered(true);
            r.setAllowedOverRoaming(true);
            r.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, "CMS-update.apk");
            File f = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "CMS-update.apk");
            if (f.exists()) f.delete();
            saveId(dm.enqueue(r));
            call.resolve();
        } catch (Exception e) {
            call.reject("startUpdate: " + e);
        }
    }

    @PluginMethod
    public void updateStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("state", "idle");
        r.put("pct", 0);
        try {
            Cursor c = queryId(savedId());
            if (c != null) {
                int st = c.getInt(c.getColumnIndex(DownloadManager.COLUMN_STATUS));
                long got = c.getLong(c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long tot = c.getLong(c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                c.close();
                int pct = tot > 0 ? (int) (got * 100 / tot) : 0;
                r.put("pct", pct);
                if (st == DownloadManager.STATUS_SUCCESSFUL) r.put("state", "done");
                else if (st == DownloadManager.STATUS_FAILED) r.put("state", "err");
                else if (st == DownloadManager.STATUS_PAUSED) r.put("state", "paused");
                else r.put("state", "run");
            }
        } catch (Exception e) {
            r.put("state", "err");
        }
        call.resolve(r);
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        try {
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            Uri u = dm.getUriForDownloadedFile(savedId());
            if (u == null) throw new Exception("file missing");
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(u, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("installApk: " + e);
        }
    }
}
