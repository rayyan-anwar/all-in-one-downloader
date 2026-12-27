package com.rayyananwar.allinonedownloader;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;

import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import kotlin.Unit;
import kotlin.jvm.functions.Function3;

@CapacitorPlugin(name = "NativeDownloader")
public class NativeDownloaderPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile String activeProcessId;

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null) url = "";
        url = url.trim();
        String format = call.getString("format");
        if (format == null) format = "mp4";
        String quality = call.getString("quality");
        if (quality == null) quality = "1080";
        Uri parsed = Uri.parse(url);
        String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase();
        boolean youtubeHost = host.equals("youtu.be") || host.equals("youtube.com")
                || host.endsWith(".youtube.com") || host.equals("youtube-nocookie.com")
                || host.endsWith(".youtube-nocookie.com");
        if (!("https".equalsIgnoreCase(parsed.getScheme()) || "http".equalsIgnoreCase(parsed.getScheme()))
                || !youtubeHost || parsed.getUserInfo() != null) {
            call.reject("The on-device engine currently accepts public YouTube links only.");
            return;
        }
        if (!"mp4".equals(format) && !"mp3".equals(format)) {
            call.reject("Choose MP4 or MP3 output.");
            return;
        }
        if ("mp4".equals(format) && !quality.matches("144|240|360|480|720|1080|1440|2160")) {
            call.reject("Unsupported video quality.");
            return;
        }
        if ("mp3".equals(format) && !quality.matches("64|128|192|256|320")) {
            call.reject("Unsupported audio bitrate.");
            return;
        }

        final String processId = UUID.randomUUID().toString();
        final String downloadUrl = url;
        final String downloadFormat = format;
        final String downloadQuality = quality;
        activeProcessId = processId;
        executor.execute(() -> runDownload(call, downloadUrl, downloadFormat, downloadQuality, processId));
    }

    private void runDownload(PluginCall call, String url, String format, String quality, String processId) {
        try {
            Context context = getContext();
            YoutubeDL.getInstance().init(context);
            FFmpeg.getInstance().init(context);

            File external = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (external == null) throw new IllegalStateException("Device download storage is unavailable.");
            File base = new File(external, "native-downloads/" + processId);
            if (!base.exists() && !base.mkdirs()) throw new IllegalStateException("Could not create the device download folder.");

            YoutubeDLRequest request = new YoutubeDLRequest(url);
            request.addOption("--no-playlist");
            request.addOption("--no-mtime");
            request.addOption("--newline");
            request.addOption("-o", new File(base, "%(title).100B-%(id)s.%(ext)s").getAbsolutePath());
            if ("mp3".equals(format)) {
                request.addOption("-x");
                request.addOption("--audio-format", "mp3");
                request.addOption("--audio-quality", quality + "K");
            } else {
                request.addOption("-f", "bestvideo[height<=" + quality + "]+bestaudio/best[height<=" + quality + "]");
                request.addOption("--merge-output-format", "mp4");
            }

            Function3<Float, Long, String, Unit> progressCallback = (percent, eta, line) -> {
                JSObject event = new JSObject();
                event.put("percent", percent == null ? 0 : percent.doubleValue());
                event.put("eta", eta == null ? 0 : eta.longValue());
                event.put("line", line == null ? "" : line);
                notifyListeners("progress", event);
                return Unit.INSTANCE;
            };

            YoutubeDL.getInstance().execute(request, processId, progressCallback);
            File[] files = base.listFiles((dir, name) -> !name.endsWith(".part") && !name.endsWith(".ytdl"));
            File output = null;
            if (files != null) {
                for (File file : files) {
                    if (file.isFile() && (output == null || file.lastModified() > output.lastModified())) {
                        output = file;
                    }
                }
            }
            if (output == null || output.length() == 0) {
                throw new IllegalStateException("The on-device engine did not produce a media file.");
            }

            String filename = output.getName();
            long fileSize = output.length();
            Uri savedUri = publishToDownloads(context, output);
            JSObject result = new JSObject();
            result.put("filename", filename);
            result.put("size", fileSize);
            result.put("uri", savedUri.toString());
            call.resolve(result);
        } catch (Exception error) {
            String message = error.getMessage() == null ? "The on-device download failed." : error.getMessage();
            call.reject(message);
        } finally {
            if (processId.equals(activeProcessId)) activeProcessId = null;
        }
    }

    private Uri publishToDownloads(Context context, File source) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            // On Android 7-9, keep the result in app-specific Downloads storage.
            return Uri.fromFile(source);
        }
        String mime = source.getName().toLowerCase().endsWith(".mp3") ? "audio/mpeg" : "video/mp4";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, source.getName());
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/All-in-One Downloader");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        Uri destination = context.getContentResolver().insert(collection, values);
        if (destination == null) throw new IllegalStateException("Could not create a file in the Downloads folder.");
        try (FileInputStream input = new FileInputStream(source);
             OutputStream output = context.getContentResolver().openOutputStream(destination, "w")) {
            if (output == null) throw new IllegalStateException("Could not open the Downloads file.");
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            output.flush();
        } catch (Exception error) {
            context.getContentResolver().delete(destination, null, null);
            throw error;
        }
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
        context.getContentResolver().update(destination, ready, null, null);
        source.delete();
        return destination;
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String processId = activeProcessId;
        if (processId != null) {
            try { YoutubeDL.getInstance().destroyProcessById(processId); }
            catch (Exception ignored) { }
        }
        call.resolve();
    }
}
