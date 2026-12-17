package com.salman.clinic;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.Collections;

@CapacitorPlugin(name = "VideoNative")
public class VideoNative extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void pick(PluginCall call) {
        String mode = call.getString("mode", "files");
        Intent i;
        if ("gallery".equals(mode)) {
            i = new Intent(Intent.ACTION_PICK, android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI);
            i.setType("video/*");
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("video/*");
        }
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, i, "pickDone");
    }

    @ActivityCallback
    private void pickDone(PluginCall call, ActivityResult r) {
        JSObject out = new JSObject();
        JSArray arr = new JSArray();
        try {
            if (r.getResultCode() == Activity.RESULT_OK && r.getData() != null) {
                ArrayList<Uri> us = new ArrayList<>();
                ClipData cd = r.getData().getClipData();
                if (cd != null) { for (int k = 0; k < cd.getItemCount(); k++) us.add(cd.getItemAt(k).getUri()); }
                else if (r.getData().getData() != null) us.add(r.getData().getData());
                for (Uri u : us) {
                    JSObject o = new JSObject();
                    o.put("uri", u.toString());
                    long dur = 0;
                    try {
                        MediaMetadataRetriever m = new MediaMetadataRetriever();
                        m.setDataSource(getContext(), u);
                        dur = Long.parseLong(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
                        m.release();
                    } catch (Exception e) {}
                    o.put("dur", dur);
                    arr.put(o);
                }
            }
        } catch (Exception e) {}
        out.put("items", arr);
        call.resolve(out);
    }

    @PluginMethod
    public void transcode(final PluginCall call) {
        final String us = call.getString("uri");
        final long start = call.getInt("start", 0);
        final long end = call.getInt("end", 0);
        if (us == null) { call.reject("no uri"); return; }
        main.post(new Runnable() { public void run() { doTranscode(call, us, start, end); } });
    }

    private void doTranscode(final PluginCall call, String us, long start, long end) {
        try {
            final Uri u = Uri.parse(us);
            int w = 0, h = 0, rot = 0;
            long dur = 0;
            Bitmap th = null;
            try {
                MediaMetadataRetriever m = new MediaMetadataRetriever();
                m.setDataSource(getContext(), u);
                w = Integer.parseInt(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
                h = Integer.parseInt(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
                try { rot = Integer.parseInt(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)); } catch (Exception e) {}
                dur = Long.parseLong(m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
                th = m.getFrameAtTime(Math.max(0, start) * 1000 + 300000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                m.release();
            } catch (Exception e) {}
            if (rot == 90 || rot == 270) { int t = w; w = h; h = t; }
            int shortSide = Math.min(w, h);
            int target = 480;
            ArrayList<androidx.media3.common.Effect> vfx = new ArrayList<>();
            if (shortSide > target && w > 0 && h > 0) {
                // scale so the SHORT side becomes ~480 (portrait: width 480)
                int hh = (h >= w) ? Math.round((float) target * h / w) : target;
                vfx.add(Presentation.createForHeight(hh));
            }
            MediaItem.Builder mb = new MediaItem.Builder().setUri(u);
            if (start > 0 || (end > 0 && end < dur)) {
                MediaItem.ClippingConfiguration.Builder cb = new MediaItem.ClippingConfiguration.Builder().setStartPositionMs(start);
                if (end > 0) cb.setEndPositionMs(end);
                mb.setClippingConfiguration(cb.build());
            }
            EditedMediaItem em = new EditedMediaItem.Builder(mb.build())
                .setEffects(new Effects(Collections.<androidx.media3.common.audio.AudioProcessor>emptyList(), vfx))
                .build();
            final File outF = new File(getContext().getCacheDir(), "st_" + System.currentTimeMillis() + ".mp4");
            final long segDur = (end > 0 ? Math.min(end, dur) : dur) - Math.max(0, start);
            final String thumb;
            if (th != null) {
                int tw = 128, thh = Math.max(2, Math.round(128f * th.getHeight() / th.getWidth()));
                Bitmap sm = Bitmap.createScaledBitmap(th, tw, thh, true);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                sm.compress(Bitmap.CompressFormat.JPEG, 72, bo);
                thumb = "data:image/jpeg;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
            } else thumb = "";
            DefaultEncoderFactory ef = new DefaultEncoderFactory.Builder(getContext())
                .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(650000).build())
                .build();
            final Transformer[] tr = new Transformer[1];
            tr[0] = new Transformer.Builder(getContext())
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                .setEncoderFactory(ef)
                .addListener(new Transformer.Listener() {
                    @Override public void onCompleted(Composition c, ExportResult r) {
                        JSObject o = new JSObject();
                        o.put("path", outF.getAbsolutePath());
                        o.put("size", outF.length());
                        o.put("dur", segDur);
                        o.put("thumb", thumb);
                        call.resolve(o);
                    }
                    @Override public void onError(Composition c, ExportResult r, ExportException e) {
                        call.reject("encode: " + e.getMessage());
                    }
                }).build();
            tr[0].start(em, outF.getAbsolutePath());
            final ProgressHolder ph = new ProgressHolder();
            main.postDelayed(new Runnable() {
                public void run() {
                    try {
                        int st = tr[0].getProgress(ph);
                        if (st == Transformer.PROGRESS_STATE_NOT_STARTED) return;
                        if (st != Transformer.PROGRESS_STATE_UNAVAILABLE) {
                            JSObject p = new JSObject();
                            p.put("p", ph.progress / 100.0);
                            notifyListeners("prog", p);
                        }
                        main.postDelayed(this, 400);
                    } catch (Exception e) {}
                }
            }, 400);
        } catch (Exception e) {
            call.reject("encode: " + e.getMessage());
        }
    }

    @PluginMethod
    public void cleanup(PluginCall call) {
        try { String p = call.getString("path"); if (p != null) new File(p).delete(); } catch (Exception e) {}
        call.resolve();
    }
}
