from __future__ import annotations

import importlib.util
import urllib.request
import ipaddress
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError

APP = Flask(__name__)
APP.wsgi_app = ProxyFix(APP.wsgi_app, x_for=1, x_proto=1)
APP.config["MAX_CONTENT_LENGTH"] = 16 * 1024
APP.config["JSON_SORT_KEYS"] = False
origins = [x.strip() for x in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if x.strip()]
CORS(APP, resources={r"/api/*": {"origins": origins, "allow_headers": ["Content-Type"]}})
MAX_DURATION = int(os.getenv("MAX_MEDIA_DURATION", "14400"))
MAX_FILE_MB = int(os.getenv("MAX_DOWNLOAD_MB", "1024"))
MAX_ACTIVE_JOBS = int(os.getenv("MAX_ACTIVE_JOBS", "3"))
JOB_TTL = int(os.getenv("JOB_TTL_SECONDS", "3600"))
DOWNLOAD_ROOT = Path(os.getenv("DOWNLOAD_DIR", tempfile.gettempdir())) / "aio-downloader"
DOWNLOAD_ROOT.mkdir(parents=True, exist_ok=True)
BGUTIL_PROVIDER_CONFIG = "bgutil-ytdlp-pot-provider-2.0.2/automatic-player-selection+curlcffi"
YOUTUBE_ACCESS_ERROR = (
    "YouTube is refusing this server's request (sign-in/anti-bot restriction). "
    "This is not caused by your link or selected quality. This downloader cannot bypass "
    "YouTube's access checks. Try another supported source, or use YouTube's official "
    "export options for content you own."
)


def is_youtube_url(raw: str) -> bool:
    host = (urlparse(raw).hostname or "").lower().rstrip(".")
    return host == "youtube.com" or host.endswith(".youtube.com") or host in {
        "youtu.be", "youtube-nocookie.com"
    } or host.endswith(".youtube-nocookie.com")

ALLOWED_HOSTS = {
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "youtube-nocookie.com",
    "instagram.com", "www.instagram.com", "instagr.am",
    "tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
    "facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.watch",
    "x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "t.co",
    "vimeo.com", "www.vimeo.com", "player.vimeo.com",
    "dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com", "dai.ly",
    "download.blender.org", "video.blender.org",
}
jobs: dict[str, dict] = {}
jobs_lock = threading.RLock()
job_cancel: dict[str, threading.Event] = {}
request_windows: dict[tuple[str, str], list[float]] = {}
rate_lock = threading.Lock()
rate_counter = 0
MAX_RATE_KEYS = 10000
RATE_KEY_TTL = 3600


def rate_limited(bucket: str, limit: int, window_seconds: int):
    global rate_counter
    now = time.monotonic()
    key = (bucket, request.remote_addr or "unknown")
    with rate_lock:
        rate_counter += 1
        if rate_counter % 128 == 0:
            stale = [item for item, stamps in request_windows.items()
                     if not stamps or now - stamps[-1] >= RATE_KEY_TTL]
            for item in stale:
                request_windows.pop(item, None)
        if key not in request_windows and len(request_windows) >= MAX_RATE_KEYS:
            oldest = min(request_windows, key=lambda item: request_windows[item][-1] if request_windows[item] else 0)
            request_windows.pop(oldest, None)
        recent = [stamp for stamp in request_windows.get(key, []) if now - stamp < window_seconds]
        if len(recent) >= limit:
            request_windows[key] = recent
            return True
        recent.append(now)
        request_windows[key] = recent
        return False


def validate_url(raw: str) -> str:
    if not isinstance(raw, str) or not raw.strip() or len(raw) > 4096:
        raise ValueError("Enter a valid media URL.")
    parsed = urlparse(raw.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Only public HTTP(S) media links are accepted.")
    try:
        port = parsed.port
    except ValueError:
        raise ValueError("The media URL contains an invalid port.")
    if port is not None and port != (443 if parsed.scheme == "https" else 80):
        raise ValueError("Custom ports are not supported.")
    host = parsed.hostname.rstrip(".").lower()
    if host not in ALLOWED_HOSTS:
        raise ValueError("This source is not currently supported.")
    try:
        addresses = {ipaddress.ip_address(item[4][0].split("%")[0]) for item in socket.getaddrinfo(host, None)}
    except (OSError, ValueError):
        raise ValueError("The source host could not be resolved.")
    if not addresses or any(not address.is_global for address in addresses):
        raise ValueError("Private or non-public network destinations are blocked.")
    return parsed.geturl()


MP3_FORMAT_SELECTOR = "bestaudio/best[height<=360]"


def video_format_selector(quality: str) -> str:
    # Both the split-stream and combined-file fallback must respect the user's maximum height.
    return f"bestvideo[height<={quality}]+bestaudio/best[height<={quality}]"


def ydl_options(**extra):
    verbose = os.getenv("YTDLP_VERBOSE", "0") == "1"
    return {
        "quiet": not verbose, "no_warnings": not verbose, "verbose": verbose, "noplaylist": True,
        "socket_timeout": 30, "retries": 3, "fragment_retries": 3,
        "extractor_retries": 3,
        "restrictfilenames": True, "ignoreerrors": False,
        "nocheckcertificate": False, "geo_bypass": False,
        "cookiefile": None, "cachedir": False,
        # Let the installed yt-dlp release choose its maintained default player
        # clients. Hard-coding mweb + web_embedded excluded newer defaults and
        # limited extraction to embeddable videos as a fallback. The BgUtil
        # provider remains available when yt-dlp selects a PO-token client.
        # No player-client profile bypasses YouTube login or IP-based checks.
        "js_runtimes": {"deno": {"path": shutil.which("deno") or "deno"}},
        "extractor_args": {
            "youtubepot-bgutilhttp": {"base_url": "http://127.0.0.1:4416"},
        },
        "ffmpeg_location": shutil.which("ffmpeg"),
        **extra,
    }


def public_info(info: dict) -> dict:
    return {
        "id": info.get("id"), "title": info.get("title") or "media",
        "extractor": info.get("extractor_key"), "duration": info.get("duration"),
        "thumbnail": info.get("thumbnail"),
        "is_playlist": bool(info.get("_type") in ("playlist", "multi_video")),
        "formats": [
            {"format_id": f.get("format_id"), "ext": f.get("ext"),
             "resolution": f.get("resolution") or f.get("format_note"),
             "filesize": f.get("filesize") or f.get("filesize_approx"),
             "has_video": f.get("vcodec") != "none", "has_audio": f.get("acodec") != "none"}
            for f in (info.get("formats") or [])
            if f.get("format_id") and (f.get("vcodec") != "none" or f.get("acodec") != "none")
        ][:80],
    }



def pytubefix_streams(url: str):
    # Secondary extractor from the user-requested MIT-licensed API project.
    # It uses the same Render network/IP; it is not an access-control bypass.
    from pytubefix import YouTube
    yt = YouTube(url)
    streams = yt.streams
    return yt, streams


def pytubefix_public_info(url: str) -> dict:
    yt, streams = pytubefix_streams(url)
    formats = []
    for stream in streams:
        resolution = getattr(stream, "resolution", None)
        formats.append({
            "format_id": str(getattr(stream, "itag", "")),
            "ext": getattr(stream, "subtype", None),
            "resolution": resolution or ("audio only" if getattr(stream, "only_audio", False) else None),
            "filesize": getattr(stream, "filesize", None),
            "has_video": bool(getattr(stream, "includes_video_track", False)),
            "has_audio": bool(getattr(stream, "includes_audio_track", False)),
        })
    return {
        "id": getattr(yt, "video_id", None),
        "title": getattr(yt, "title", None) or "media",
        "extractor": "Pytubefix",
        "duration": getattr(yt, "length", None),
        "thumbnail": getattr(yt, "thumbnail_url", None),
        "is_playlist": False,
        "formats": formats[:80],
    }


def download_with_pytubefix(url: str, folder: Path, fmt: str, quality: str, cancel: threading.Event) -> Path:
    yt, streams = pytubefix_streams(url)
    duration = getattr(yt, "length", None)
    if duration and duration > MAX_DURATION:
        raise RuntimeError("Media duration exceeds configured limit.")
    safe_title = "".join(ch if ch.isalnum() or ch in "-_ " else "_" for ch in (getattr(yt, "title", None) or "media"))[:90].strip() or "media"
    video_id = getattr(yt, "video_id", None) or uuid.uuid4().hex[:12]
    if fmt == "mp4":
        candidates = list(streams.filter(progressive=True, file_extension="mp4"))
        eligible = []
        for stream in candidates:
            raw = getattr(stream, "resolution", None) or ""
            try:
                height = int(raw.lower().replace("p", ""))
            except (TypeError, ValueError):
                continue
            if height <= int(quality):
                eligible.append((height, stream))
        if not eligible:
            raise RuntimeError("Pytubefix found no progressive MP4 stream at or below the selected quality.")
        stream = max(eligible, key=lambda item: item[0])[1]
        if cancel.is_set():
            raise RuntimeError("Download cancelled.")
        path = Path(stream.download(output_path=str(folder), filename=f"{safe_title}-{video_id}.mp4"))
    else:
        candidates = list(streams.filter(only_audio=True))
        if not candidates:
            candidates = list(streams.filter(progressive=True, file_extension="mp4"))
        if not candidates:
            raise RuntimeError("Pytubefix found no audio stream.")
        stream = max(candidates, key=lambda item: getattr(item, "abr", "") or "")
        if cancel.is_set():
            raise RuntimeError("Download cancelled.")
        source = Path(stream.download(output_path=str(folder), filename=f"{safe_title}-{video_id}-source"))
        target = folder / f"{safe_title}-{video_id}.mp3"
        command = [shutil.which("ffmpeg") or "ffmpeg", "-y", "-i", str(source), "-vn", "-b:a", f"{quality}k", str(target)]
        completed = subprocess.run(command, capture_output=True, text=True, timeout=MAX_DURATION + 300, check=False)
        if completed.returncode != 0 or not target.is_file():
            raise RuntimeError("FFmpeg could not convert the Pytubefix audio stream to MP3.")
        source.unlink(missing_ok=True)
        path = target
    if cancel.is_set():
        path.unlink(missing_ok=True)
        raise RuntimeError("Download cancelled.")
    if not path.is_file() or path.stat().st_size <= 0:
        raise RuntimeError("Pytubefix did not produce a valid output file.")
    if path.stat().st_size > MAX_FILE_MB * 1024 * 1024:
        path.unlink(missing_ok=True)
        raise RuntimeError("The processed file exceeds the configured size limit.")
    return path


def prune_jobs():
    cutoff = time.time() - JOB_TTL
    with jobs_lock:
        expired = [key for key, value in jobs.items()
                   if value.get("created", time.time()) < cutoff and key not in job_cancel]
        for key in expired:
            jobs.pop(key, None)
            shutil.rmtree(DOWNLOAD_ROOT / key, ignore_errors=True)


def bgutil_http_server_available() -> bool:
    try:
        with urllib.request.urlopen("http://127.0.0.1:4416/ping", timeout=1) as response:
            return response.status == 200
    except Exception:
        return False


@APP.get("/api/health")
def health():
    ffmpeg_available = shutil.which("ffmpeg") is not None
    ffprobe_available = shutil.which("ffprobe") is not None
    deno_available = shutil.which("deno") is not None
    ejs_available = importlib.util.find_spec("yt_dlp_ejs") is not None
    curl_cffi_available = importlib.util.find_spec("curl_cffi") is not None
    bgutil_http_available = bgutil_http_server_available()
    try:
        with tempfile.NamedTemporaryFile(prefix=".health-", dir=DOWNLOAD_ROOT, delete=True):
            download_dir_writable = True
    except OSError:
        download_dir_writable = False
    ready = all((ffmpeg_available, ffprobe_available, deno_available, ejs_available, curl_cffi_available, bgutil_http_available, download_dir_writable))
    payload = {
        "status": "ok" if ready else "degraded",
        "service": "all-in-one-downloader-api",
        "ffmpeg": ffmpeg_available,
        "ffprobe": ffprobe_available,
        "deno": deno_available,
        "yt_dlp_ejs": ejs_available,
        "curl_cffi": curl_cffi_available,
        "bgutil_http_server": bgutil_http_available,
        "youtube_po_token_provider": BGUTIL_PROVIDER_CONFIG,
        "youtube_player_clients": "yt-dlp-default",
        "download_dir_writable": download_dir_writable,
    }
    return jsonify(payload), 200 if ready else 503


@APP.post("/api/info")
def info():
    if rate_limited("info", 20, 600):
        return jsonify({"error": "Too many requests. Please wait before trying again."}), 429
    try:
        url = validate_url((request.get_json(silent=True) or {}).get("url"))
        try:
            with YoutubeDL(ydl_options(skip_download=True, extract_flat=False)) as ydl:
                data = ydl.extract_info(url, download=False)
        except Exception:
            if not is_youtube_url(url):
                raise
            data = pytubefix_public_info(url)
        if not data:
            return jsonify({"error": "No media information was returned."}), 422
        if data.get("duration") and data["duration"] > MAX_DURATION:
            return jsonify({"error": "The media exceeds the configured duration limit."}), 413
        return jsonify(public_info(data))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except DownloadError as exc:
        APP.logger.warning("Media inspection failed: %s", exc)
        message = str(exc).lower()
        if "sign in to confirm" in message or "login_required" in message or ("429" in message and is_youtube_url(url)):
            user_error = YOUTUBE_ACCESS_ERROR
        else:
            user_error = "The source could not be inspected. Check availability and permissions."
        return jsonify({"error": user_error}), 422
    except Exception:
        APP.logger.exception("Media inspection failed")
        return jsonify({"error": "Media inspection failed."}), 500


def run_download(job_id: str, url: str, fmt: str, quality: str):
    folder = DOWNLOAD_ROOT / job_id
    cancel = job_cancel[job_id]

    def hook(event):
        if cancel.is_set():
            raise DownloadError("Download cancelled.")
        with jobs_lock:
            current = jobs.get(job_id)
            if current is None:
                raise DownloadError("Download job expired.")
            if event.get("status") == "downloading":
                current.update({
                    "status": "downloading",
                    "downloaded_bytes": event.get("downloaded_bytes", 0),
                    "total_bytes": event.get("total_bytes") or event.get("total_bytes_estimate"),
                    "speed": event.get("speed"), "eta": event.get("eta"),
                })
            elif event.get("status") == "finished":
                current["status"] = "processing"

    if fmt == "mp3":
        selector = MP3_FORMAT_SELECTOR
        postprocessors = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": quality}]
    else:
        selector = video_format_selector(quality)
        postprocessors = []

    try:
        folder.mkdir(mode=0o700, parents=True, exist_ok=False)
        opts = ydl_options(
            format=selector, outtmpl=str(folder / "%(title).100B-%(id)s.%(ext)s"),
            progress_hooks=[hook], max_filesize=MAX_FILE_MB * 1024 * 1024,
            match_filter=lambda inf, *_: "Media duration exceeds configured limit"
            if inf.get("duration") and inf["duration"] > MAX_DURATION else None,
            postprocessors=postprocessors,
            merge_output_format="mp4" if fmt == "mp4" else None,
        )
        try:
            with YoutubeDL(opts) as ydl:
                code = ydl.download([url])
        except Exception as primary_error:
            if not is_youtube_url(url):
                raise
            APP.logger.warning("yt-dlp failed for YouTube; trying Pytubefix fallback: %s", primary_error)
            download_with_pytubefix(url, folder, fmt, quality, cancel)
            code = 0
        outputs = [p for p in folder.iterdir() if p.is_file() and p.stat().st_size]
        if code != 0 or not outputs:
            raise RuntimeError("The downloader did not produce a completed media file.")
        output = max(outputs, key=lambda p: p.stat().st_mtime)
        if output.stat().st_size > MAX_FILE_MB * 1024 * 1024:
            raise RuntimeError("The processed file exceeds the configured size limit.")
        if cancel.is_set():
            raise DownloadError("Download cancelled.")
        with jobs_lock:
            if job_id in jobs:
                jobs[job_id].update({"status": "complete", "filename": output.name, "size": output.stat().st_size})
    except Exception as exc:
        APP.logger.exception("Download job %s failed", job_id)
        message = str(exc).lower()
        if cancel.is_set():
            user_error = "Download cancelled."
            final_status = "cancelled"
        elif "sign in to confirm" in message or "login_required" in message or ("429" in message and is_youtube_url(url)):
            user_error = YOUTUBE_ACCESS_ERROR
            final_status = "error"
        elif "failed to extract any player response" in message or "no player response" in message:
            user_error = "YouTube did not return a playable stream to this server. This can be a temporary YouTube restriction or a server-IP limitation. Try again later or use another supported source."
            final_status = "error"
        elif "private video" in message or "video is private" in message:
            user_error = "This video is private. Only download media you can access and have permission to save."
            final_status = "error"
        elif "not available" in message or "unavailable" in message or "does not exist" in message:
            user_error = "This media is unavailable or restricted by its source."
            final_status = "error"
        elif "ffmpeg" in message or "ffprobe" in message or "postprocessing" in message:
            user_error = "The server could not process this media with FFmpeg. The technical error has been logged."
            final_status = "error"
        elif isinstance(exc, PermissionError) or "permission denied" in message:
            user_error = "The server cannot write the output file. The storage permission issue has been logged."
            final_status = "error"
        else:
            user_error = "The source could not be downloaded. It may be restricted, unsupported, or temporarily unavailable."
            final_status = "error"
        with jobs_lock:
            if job_id in jobs:
                jobs[job_id].update({"status": final_status, "error": user_error})
        shutil.rmtree(folder, ignore_errors=True)
    finally:
        with jobs_lock:
            job_cancel.pop(job_id, None)


@APP.post("/api/jobs")
def create_job():
    if rate_limited("create_job", 5, 3600):
        return jsonify({"error": "Download limit reached for this network. Please try again later."}), 429
    try:
        body = request.get_json(silent=True) or {}
        url = validate_url(body.get("url"))
        fmt = body.get("format", "mp4")
        quality = str(body.get("quality", "1080"))
        if fmt not in ("mp4", "mp3"):
            return jsonify({"error": "Choose MP4 or MP3 output."}), 400
        if fmt == "mp4" and quality not in ("144", "240", "360", "480", "720", "1080", "1440", "2160"):
            return jsonify({"error": "Unsupported video quality."}), 400
        if fmt == "mp3" and quality not in ("64", "128", "192", "256", "320"):
            return jsonify({"error": "Unsupported audio bitrate."}), 400
        prune_jobs()
        with jobs_lock:
            if len(job_cancel) >= MAX_ACTIVE_JOBS:
                return jsonify({"error": "The download service is busy. Try again shortly."}), 429
            job_id = uuid.uuid4().hex
            job_cancel[job_id] = threading.Event()
            jobs[job_id] = {"id": job_id, "status": "queued", "created": time.time()}
            threading.Thread(target=run_download, args=(job_id, url, fmt, quality), daemon=True).start()
        return jsonify({"id": job_id, "status": "queued"}), 202
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@APP.get("/api/jobs/<job_id>")
def job_status(job_id):
    if rate_limited("job_status", 120, 60):
        return jsonify({"error": "Too many progress requests. Please slow down."}), 429
    with jobs_lock:
        item = jobs.get(job_id)
        if not item:
            return jsonify({"error": "Job not found."}), 404
        return jsonify(dict(item))


@APP.post("/api/jobs/<job_id>/cancel")
def cancel_job(job_id):
    if rate_limited("cancel_job", 10, 60):
        return jsonify({"error": "Too many cancellation requests."}), 429
    with jobs_lock:
        event = job_cancel.get(job_id)
        if not event:
            return jsonify({"error": "This job is no longer active."}), 409
        event.set()
    return jsonify({"status": "cancellation_requested"}), 202


@APP.get("/api/jobs/<job_id>/file")
def download_job_file(job_id):
    if rate_limited("download_file", 5, 60):
        return jsonify({"error": "Too many file requests. Please wait."}), 429
    with jobs_lock:
        item = jobs.get(job_id)
        if not item or item.get("status") != "complete":
            return jsonify({"error": "The download is not ready."}), 409
        filename = item.get("filename", "")
    if not filename or Path(filename).name != filename:
        return jsonify({"error": "The output file is unavailable."}), 404
    folder = DOWNLOAD_ROOT / job_id
    path = folder / filename
    if not path.is_file() or path.resolve().parent != folder.resolve():
        return jsonify({"error": "The output file is unavailable."}), 404
    return send_file(path, as_attachment=True, download_name=filename, conditional=True)


if __name__ == "__main__":
    APP.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")), debug=False, threaded=True)
