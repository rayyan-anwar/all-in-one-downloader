# All-in-One Downloader

A privacy-first media workspace for previewing and saving authorized direct media links and local audio/video files.

## Current working features

- Validate HTTP(S) URLs and recognize common public media-platform links.
- Recognize YouTube links for privacy-enhanced embedded preview when the video permits embedding.
- Recognize Instagram, Facebook, TikTok, X, Vimeo and Dailymotion links for official-page navigation; no restricted stream extraction.
- Preview browser-compatible direct MP4, WebM, MOV, MP3, WAV, M4A and other supported media.
- Import local audio/video files up to 512 MB, drag and drop, and preview without uploading.
- Download original media when browser access and source CORS permissions allow.
- Convert accessible media in-browser with FFmpeg to MP4, WebM, animated GIF, MP3, M4A or WAV.
- Select video output height (Original, 144p, 240p, 360p, 480p, 720p or 1080p) without upscaling.
- Select MP3/M4A audio bitrate (64, 128, 192, 256 or 320 kbps).
- Stream direct downloads with progress, cancellation, a 512 MB safety cap and useful error handling.
- Display available file size, duration and video dimensions.
- Export a JPG thumbnail from the currently selected frame of a playable video when browser canvas permissions allow.
- Trim video/GIF conversions using start and optional end times; validated ranges are passed to FFmpeg.
- Apply higher-quality, balanced or smaller-file compression profiles to MP4/WebM output.
- Queue up to 20 local files for sequential batch conversion; each output downloads separately, shared trim/compression settings apply, and failed files remain queued for retry.
- Keep up to eight recent download/conversion records in browser local storage, with a clear-history control; media files themselves are never stored in history.
- Reject localhost and common private-network IP ranges in pasted URLs.

## Important limitations

The project now contains the original React frontend plus a self-written Python download API foundation. Backend downloads require the self-hosted API to be running; they are not provided by GitHub Pages alone. The full roadmap is still in progress.

- Not every webpage is a direct media URL. Provider authentication, signed URLs, CORS, DRM, source policies and unsupported codecs can prevent playback or saving.
- Platform download jobs are available through the optional self-hosted yt-dlp API for supported public sources. Source availability, provider terms and permissions still apply. No DRM, account, paywall or access-control bypass is provided.
- Conversion is limited to browser-supported FFmpeg codecs and source files under 256 MB; large conversions need substantial device memory and can fail on low-memory devices.
- Direct-link conversion requires source CORS access. YouTube and social-platform previews do not expose a downloadable source stream in this app.
- Subtitle editing, subtitle burn-in, batch ZIP packaging and pause/resume are not implemented yet. Batch conversion runs sequentially, downloads each output separately and supports retrying failed files. GIF export is available as a basic silent looping conversion profile.
- Cloud mode is not available in this deployment. Local files remain in the browser; no cloud upload is performed.
- GitHub Pages hosts the static frontend only. A separately hosted and secured API/worker service is required for cloud processing.

## Run locally

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev
```

Production build and preview:

```bash
npm run build
npm run preview
```

Run automated tests:

```bash
npm test
```

## Deployment

GitHub Actions builds and deploys the frontend to GitHub Pages on pushes to `main`.

- Live site: https://rayyan-anwar.github.io/all-in-one-downloader/
- Actions: https://github.com/rayyan-anwar/all-in-one-downloader/actions

## Technology

- React 19 + TypeScript
- Vite
- lucide-react
- Vitest
- FFmpeg.wasm (`@ffmpeg/core` 0.12.10, GPL-2.0-or-later core build)

## Privacy and responsible use

Local files are processed in the browser in this version. The app does not upload selected files. Only use media you own or have permission to download. No DRM, login, paywall or platform restriction bypass is provided.

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for the complete product scope, security requirements and target architecture.

## Third-party media engine notice

The browser conversion engine loads the FFmpeg WebAssembly core `@ffmpeg/core` 0.12.10 from the unpkg CDN. That core build is distributed under GPL-2.0-or-later and includes external codec libraries. Its corresponding build sources are available from the [ffmpeg.wasm core repository](https://github.com/ffmpegwasm/ffmpeg.wasm-core) and [FFmpeg source repository](https://github.com/FFmpeg/FFmpeg). Review the applicable licenses before redistributing or modifying the media engine.

## Run the self-hosted download API

Requirements: Python 3.12+ and FFmpeg installed on the host.

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
python backend/app.py
```

The API listens on `http://localhost:8000`. Set `CORS_ORIGINS` to the exact frontend origin and configure a long random `API_TOKEN` before exposing the service. The frontend asks for that token when starting a backend download. Keep the real token in the backend environment only; never put it in a `VITE_*` variable or commit it.

Docker:

```bash
cp .env.example .env
# Edit .env and replace API_TOKEN with a long random secret.
docker compose up --build
```

For a deployed frontend, set `VITE_API_BASE_URL` to the HTTPS URL of your secured API at build time. Set the API's `CORS_ORIGINS` to the exact deployed frontend origin. Use a reverse proxy with HTTPS and request-rate limits.

API endpoints: `GET /api/health`, `POST /api/info`, `POST /api/jobs`, `GET /api/jobs/{id}`, `POST /api/jobs/{id}/cancel`, and `GET /api/jobs/{id}/file`. Except health, endpoints require `X-API-Key` when `API_TOKEN` is configured.
