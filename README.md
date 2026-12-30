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
- GitHub Pages serves the website; the separately hosted API performs downloads and conversion.
- Android: Capacitor 7 wraps the same frontend into an installable APK. The Android APK also bundles an on-device yt-dlp + FFmpeg engine for YouTube downloads; the public website continues to use the hosted API.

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
- `GET /api/jobs?page=1&per_page=10` (paginated history for the requesting client)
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

Render deploys the Docker service defined in `render.yaml`. The active API endpoint is `https://all-in-one-downloader-api-recovery.onrender.com`. CORS allows the GitHub Pages website and Capacitor's Android WebView origins. Deno plus yt-dlp-ejs and the BgUtil PO-token provider are configured for YouTube extraction. The backend leaves YouTube player-client selection to the installed yt-dlp release so its maintained default client set can evolve; the earlier hard-coded mweb/web_embedded pair unnecessarily restricted extraction. The BgUtil PO-token provider remains installed for clients that require it. This does not override YouTube sign-in or IP-based bot restrictions. FFmpeg and ffprobe are required for MP3 extraction and MP4 merging. The health endpoint checks these runtime dependencies before accepting downloads.

Render free services may sleep while idle. Jobs and files use in-memory state and temporary local storage; a service restart clears them. One Gunicorn worker is required while job state remains in memory. Media metadata is cached for five minutes; Redis is used when `REDIS_URL` is configured, with a bounded in-process fallback otherwise. Docker Compose starts a Redis 7 container automatically. Render's `REDIS_URL` is an optional secret environment variable and must point to a separately provisioned Redis-compatible service to enable shared Redis caching. Job history uses a single in-memory snapshot and pagination; the project has no SQL/ORM layer, so there are no SQL N+1 queries.

## Production verification

A normal push runs frontend unit tests, TypeScript/production build, backend security tests, Docker image build and container health smoke test. The Android web bundle is also type-checked and built in CI. The Android workflow compiles a debug APK and publishes it as a GitHub Actions artifact.

To execute the live production MP4/MP3 end-to-end workflow, push a commit whose message contains `[e2e]`. It runs after the normal CI checks and verifies PeerTube MP4/MP3 files plus a real public YouTube video inspection and MP4 download (without cookies or proxies). A YouTube sign-in/anti-bot restriction is a provider limitation, not a successful YouTube download.

The live workflow does not certify every YouTube URL, cancellation under load, 2K/4K source availability, or production-scale durability. Those require separate real-world verification and, for YouTube, an authorized access route.

## Licensing

This repository is licensed under GNU GPL-3.0 to comply with the GPL-3.0 Android downloader integration. Third-party attributions and component references are listed in `THIRD_PARTY_NOTICES.md`. If you redistribute the APK, provide the corresponding source and preserve applicable upstream notices.

## Responsible use

Only download media you own or are authorized to save. Source availability and provider terms apply. This project does not bypass DRM, paywalls, login requirements or access controls. Not every source is supported.

## Android app and APK

The website remains installable on Android as a Progressive Web App (PWA): open the site in Chrome, then choose **Install app** or **Add to Home screen**. The repository also includes a Capacitor Android build. Pushes to `main` compile an unsigned **debug APK** and attach it to the `Build Android APK` GitHub Actions run as an artifact named `all-in-one-downloader-debug-apk`.

Download the APK from GitHub → Actions → Build Android APK → latest successful run → Artifacts. Android may ask you to allow installation from the browser or file manager. This debug APK is suitable for testing and sideloading; it is not a Play Store release. A Play Store release requires a separately generated and securely stored signing key and release signing configuration.

The Android app uses the public API for non-YouTube sources. For YouTube, the APK runs yt-dlp and FFmpeg on the phone instead of the shared Render server, reducing the specific server-IP restriction that affected hosted extraction. This is not an access-control bypass: login-required, private, age-gated, region-restricted or otherwise unavailable videos may still fail. The Android engine is based on GPL-licensed yt-dlp and youtubedl-android; distribution must preserve applicable license notices and source-code obligations.

## Later releases

Other media tools are intentionally excluded from this first release.