# All-in-One Downloader

A simple public-use downloader for media links that users own or are authorized to save.

## Visitor experience

- One link box and one Download button.
- MP4 video or MP3 audio.
- Video quality from 144p to 2160p, where available.
- MP3 bitrate from 64 to 320 kbps.
- Download progress, speed, ETA and cancel.
- A separate Download file button when processing finishes.
- No account, API token, backend settings or technical configuration in the visitor interface.

## Architecture

- Frontend: React 19, TypeScript and Vite on GitHub Pages.
- Public download API: Python 3.12+, Flask, yt-dlp with yt-dlp-ejs, Deno JavaScript runtime and FFmpeg on Render.
- GitHub Pages serves the frontend only. The separately hosted API performs downloads and conversion.

## Run locally

Requirements: Node.js 22+, Python 3.12+, FFmpeg, and Deno 2.3+ for full YouTube extraction.

```bash
npm install
npm run dev
```

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
python backend/app.py
```

The local API listens on `http://localhost:8000`. Set `VITE_API_BASE_URL` if you need to override the API address.

## Public API protections

The visitor-facing API does not require an API key. It applies per-IP limits to expensive endpoints, restricts supported source hosts, rejects non-public DNS destinations, limits media duration and file size, and caps concurrent jobs. Render's forwarded client IP is read through Werkzeug ProxyFix.

Public access means anyone can use the service, but it can also be abused or hit free-hosting limits. Current rate limits are basic first-release protections, not a substitute for a managed queue, persistent storage, WAF or production DDoS protection. Monitor Render usage and logs.

## API endpoints

- `GET /api/health`
- `POST /api/info`
- `POST /api/jobs`
- `GET /api/jobs/{id}`
- `POST /api/jobs/{id}/cancel`
- `GET /api/jobs/{id}/file`

## Deployment

### Frontend

GitHub Pages deploys from `main`:

- Website: https://rayyan-anwar.github.io/all-in-one-downloader/
- Repository: https://github.com/rayyan-anwar/all-in-one-downloader
- Actions: https://github.com/rayyan-anwar/all-in-one-downloader/actions

### Backend

Render deploys the Docker service defined in `render.yaml`. The active recovery API endpoint is `https://all-in-one-downloader-api-recovery.onrender.com`. Set `CORS_ORIGINS` to `https://rayyan-anwar.github.io`. Deno plus yt-dlp-ejs are required for full YouTube extraction. FFmpeg and ffprobe are required for MP3 extraction and MP4 merging. The health endpoint checks these runtime dependencies before accepting downloads. The frontend defaults to the current Render API URL.

Render free services may sleep while idle. Jobs and files use in-memory state and temporary local storage; a service restart clears them. One Gunicorn worker is required while job state remains in memory.

## Production verification

A normal push runs frontend unit tests, TypeScript/production build, backend security tests, Docker image build and container health smoke test.

To run the live production MP4/MP3 end-to-end checks against the active Render service, use a commit message containing `[e2e]`. The workflow verifies media inspection, completed MP4 and MP3 files, file delivery signatures, and the current YouTube response. A YouTube sign-in/anti-bot restriction is reported as a known provider limitation; it is not counted as successful YouTube media downloading.

The live workflow currently does not certify YouTube downloads, cancellation under load, 2K/4K source availability, or production-scale durability. Those require separate real-world verification and, for YouTube, an authorized access route.

## Responsible use

Only download media you own or are authorized to save. Source availability and provider terms apply. This project does not bypass DRM, paywalls, login requirements or access controls. Not every source is supported.

## Android installation

The website is installable on Android as a Progressive Web App (PWA). Open the website in Chrome, open the browser menu, and choose **Install app** or **Add to Home screen**. The app uses the same public downloader API as the website; media downloads still require an internet connection. The service worker caches the app shell and static assets for faster repeat visits, but it does not cache downloaded media or make the download API available offline.

This release is an installable web app, not a separately signed native APK. A native Android package and Play Store release are not part of this repository's current production build.

## Later releases

Other media tools are intentionally excluded from this first release.
