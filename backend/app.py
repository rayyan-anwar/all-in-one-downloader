from __future__ import annotations

import ipaddress
import os
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

from flask import Flask, jsonify, request, send_file
from flask_cors import CORS
from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError

APP = Flask(__name__)
APP.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024
CORS(APP, resources={r"/api/*": {"origins": os.getenv("CORS_ORIGINS", "http://localhost:5173").split(","), "allow_headers": ["Content-Type", "X-API-Key"]}})
APP.config["JSON_SORT_KEYS"] = False

API_TOKEN = os.getenv("API_TOKEN", "").strip()


def require_api_key():
    if API_TOKEN and not secrets.compare_digest(request.headers.get("X-API-Key", ""), API_TOKEN):
        return jsonify({"error": "A valid API key is required."}), 401
    return None


ALLOWED_HOSTS = {
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "youtube-nocookie.com",
    "instagram.com", "www.instagram.com", "tiktok.com", "www.tiktok.com", "facebook.com", "www.facebook.com", "fb.watch",
    "x.com", "www.x.com", "twitter.com", "www.twitter.com", "vimeo.com", "www.vimeo.com", "dailymotion.com", "www.dailymotion.com", "dai.ly",
}
MAX_DURATION = int(os.getenv("MAX_MEDIA_DURATION", "14400"))
MAX_FILE_MB = int(os.getenv("MAX_DOWNLOAD_MB", "1024"))
DOWNLOAD_ROOT = Path(os.getenv("DOWNLOAD_DIR", tempfile.gettempdir())) / "aio-downloader"
DOWNLOAD_ROOT.mkdir(parents=True, exist_ok=True)

jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()
job_cancel: dict[str, threading.Event] = {}


def validate_url(raw: str) -> str:
    if not isinstance(raw, str) or not raw or len(raw) > 4096:
        raise ValueError("Enter a valid media URL.")
    parsed = urlparse(raw.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Only public HTTP(S) media links are accepted.")
    host = parsed.hostname.rstrip(".").lower()
    if host not in ALLOWED_HOSTS:
        raise ValueError("This source is not currently supported.")
    try:
        addresses = {ipaddress.ip_address(item[4][0].split("%")[0]) for item in socket.getaddrinfo(host, None)}
    except (OSError, ValueError):
        raise ValueError("The source host could not be resolved.")
    if not addresses or any(not ip.is_global for ip in addresses):
        raise ValueError("Private or non-public network destinations are blocked.")
    return parsed.geturl()


def ydl_options(**extra):
    return {
        "quiet": True, "no_warnings": True, "noplaylist": True,
        "socket_timeout": 15, "retries": 2, "fragment_retries": 2,
        "restrictfilenames": True, "ignoreerrors": False,
        "nocheckcertificate": False, "geo_bypass": False,
        "cookiefile": None, "cachedir": False,
        **extra,
    }


def public_info(info: dict) -> dict:
    return {
        "id": info.get("id"),
        "title": info.get("title") or "media",
        "extractor": info.get("extractor_key"),
        "duration": info.get("duration"),
        "thumbnail": info.get("thumbnail"),
        "is_playlist": bool(info.get("_type") in ("playlist", "multi_video")),
        "formats": [
            {"format_id": f.get("format_id"), "ext": f.get("ext"),
             "resolution": f.get("resolution") or f.get("format_note"),
             "filesize": f.get("filesize") or f.get("filesize_approx"),
             "has_video": f.get("vcodec") != "none",
             "has_audio": f.get("acodec") != "none"}
            for f in (info.get("formats") or [])
            if f.get("format_id") and (f.get("vcodec") != "none" or f.get("acodec") != "none")
        ][:80],
    }


@APP.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "all-in-one-downloader-api"})


@APP.post("/api/info")
def info():
    denied = require_api_key()
    if denied: return denied
    try:
        url = validate_url((request.get_json(silent=True) or {}).get("url"))
        with YoutubeDL(ydl_options(skip_download=True, extract_flat=False)) as ydl:
            data = ydl.extract_info(url, download=False)
        if not data:
            return jsonify({"error": "No media information was returned."}), 422
        if data.get("duration") and data["duration"] > MAX_DURATION:
            return jsonify({"error": "The media exceeds the configured duration limit."}), 413
        return jsonify(public_info(data))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except DownloadError:
        return jsonify({"error": "The source could not be inspected. Check its availability and permissions."}), 422
    except Exception:
        APP.logger.exception("Media inspection failed")
        return jsonify({"error": "Media inspection failed."}), 500


def run_download(job_id: str, url: str, fmt: str, quality: str):
    folder = DOWNLOAD_ROOT / job_id
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    cancel = job_cancel[job_id]

    def hook(event):
        if cancel.is_set():
            raise DownloadError("Download cancelled.")
        if event.get("status") == "downloading":
            with jobs_lock:
                jobs[job_id].update({
                    "status": "downloading",
                    "downloaded_bytes": event.get("downloaded_bytes", 0),
                    "total_bytes": event.get("total_bytes") or event.get("total_bytes_estimate"),
                    "speed": event.get("speed"),
                    "eta": event.get("eta"),
                })
        elif event.get("status") == "finished":
            with jobs_lock:
                jobs[job_id]["status"] = "processing"

    if fmt == "mp3":
        selector = "bestaudio/best"
        postprocessors = [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": quality}]
    else:
        selector = f"bestvideo[height<={quality}]+bestaudio/best[height<={quality}]/best"
        postprocessors = []

    opts = ydl_options(
        format=selector, outtmpl=str(folder / "%(title).120B-%(id)s.%(ext)s"),
        progress_hooks=[hook], max_filesize=MAX_FILE_MB * 1024 * 1024,
        match_filter=lambda inf, *_: "Media duration exceeds configured limit" if inf.get("duration") and inf["duration"] > MAX_DURATION else None,
        postprocessors=postprocessors,
        merge_output_format="mp4" if fmt == "mp4" else None,
    )
    try:
        with YoutubeDL(opts) as ydl:
            ydl.download([url])
        outputs = [p for p in folder.iterdir() if p.is_file() and p.stat().st_size]
        if not outputs:
            raise RuntimeError("The downloader produced no output file.")
        output = max(outputs, key=lambda p: p.stat().st_mtime)
        with jobs_lock:
            jobs[job_id].update({"status": "complete", "filename": output.name, "size": output.stat().st_size})
    except Exception as exc:
        with jobs_lock:
            jobs[job_id].update({"status": "cancelled" if cancel.is_set() else "error",
                                 "error": "Download cancelled." if cancel.is_set() else str(exc)[:300]})
    finally:
        job_cancel.pop(job_id, None)


@APP.post("/api/jobs")
def create_job():
    denied = require_api_key()
    if denied: return denied
    try:
        body = request.get_json(silent=True) or {}
        url = validate_url(body.get("url"))
        fmt = body.get("format", "mp4")
        quality = str(body.get("quality", "1080"))
        if fmt not in ("mp4", "mp3"):
            return jsonify({"error": "Choose MP4 or MP3 output."}), 400
        if fmt == "mp4" and quality not in ("144", "240", "360", "480", "720", "1080", "2160"):
            return jsonify({"error": "Unsupported video quality."}), 400
        if fmt == "mp3" and quality not in ("64", "128", "192", "256", "320"):
            return jsonify({"error": "Unsupported audio bitrate."}), 400
        job_id = uuid.uuid4().hex
        cancel = threading.Event()
        with jobs_lock:
            jobs[job_id] = {"id": job_id, "status": "queued", "created": time.time()}
            job_cancel[job_id] = cancel
        threading.Thread(target=run_download, args=(job_id, url, fmt, quality), daemon=True).start()
        return jsonify({"id": job_id, "status": "queued"}), 202
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@APP.get("/api/jobs/<job_id>")
def job_status(job_id):
    denied = require_api_key()
    if denied: return denied
    with jobs_lock:
        item = jobs.get(job_id)
        if not item:
            return jsonify({"error": "Job not found."}), 404
        return jsonify(dict(item))


@APP.post("/api/jobs/<job_id>/cancel")
def cancel_job(job_id):
    denied = require_api_key()
    if denied: return denied
    with jobs_lock:
        event = job_cancel.get(job_id)
        if not event:
            return jsonify({"error": "This job is no longer active."}), 409
        event.set()
    return jsonify({"status": "cancellation_requested"}), 202


@APP.get("/api/jobs/<job_id>/file")
def download_job_file(job_id):
    denied = require_api_key()
    if denied: return denied
    with jobs_lock:
        item = jobs.get(job_id)
        if not item or item.get("status") != "complete":
            return jsonify({"error": "The download is not ready."}), 409
        filename = item.get("filename")
    path = DOWNLOAD_ROOT / job_id / filename
    if not path.is_file() or path.parent.resolve() != (DOWNLOAD_ROOT / job_id).resolve():
        return jsonify({"error": "The output file is unavailable."}), 404
    return send_file(path, as_attachment=True, download_name=filename, conditional=True)


if __name__ == "__main__":
    APP.run(host="0.0.0.0", port=int(os.getenv("PORT", "8000")), debug=False, threaded=True)
