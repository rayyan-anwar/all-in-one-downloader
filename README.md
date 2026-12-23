# All-in-One Downloader

A focused first release for downloading authorized public media links. The first launch deliberately includes only direct URL submission, MP4 video downloads, MP3 audio downloads, quality selection, progress and cancellation. Additional tools will be added in later tested updates.

## First-release features

- Paste a supported public media URL and start a download directly; no separate inspection step is required.
- Download video as MP4 with a maximum quality selection from 144p to 2160p (subject to source availability).
- Download audio as MP3 with a selectable bitrate from 64 to 320 kbps.
- Show download state, byte progress, transfer speed and ETA when supplied by the source.
- Cancel an active download.
- Restrict supported source hosts, block non-public DNS results, limit media duration and file size, and cap concurrent jobs.
- Optional API key protection and configurable CORS origins.

## Architecture

- Frontend: React 19, TypeScript and Vite.
- Download API: Python 3.12+, Flask and yt-dlp.
- Media processing: FFmpeg on the API host (required for MP3 extraction and MP4 merging).
- GitHub Pages hosts the static frontend only. It cannot run the Python downloader. A separately hosted API is required for actual URL extraction and downloads.

## Run the frontend

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run dev
```

Production checks:

```bash
npm test
npm run build
```

## Run the API locally

Requirements: Python 3.12+, FFmpeg and a supported source URL.

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
python backend/app.py
```

The API listens on `http://localhost:8000`. For local testing, enter that address in **Backend connection settings**. The deployed website does not use `localhost`.

Before exposing the API publicly:
1. Set a long random `API_TOKEN`.
2. Set `CORS_ORIGINS` to the exact HTTPS frontend origin.
3. Use HTTPS and a reverse proxy with request rate limits.
4. Set sensible `MAX_DOWNLOAD_MB`, `MAX_MEDIA_DURATION` and `MAX_ACTIVE_JOBS` values.
5. Keep the API key on the backend; never put it in a `VITE_*` variable or commit it.

## Docker

```bash
cp .env.example .env
# Replace API_TOKEN with a long random secret and set CORS_ORIGINS.
docker compose up --build
```

The API exposes:
- `GET /api/health`
- `POST /api/info`
- `POST /api/jobs`
- `GET /api/jobs/{id}`
- `POST /api/jobs/{id}/cancel`
- `GET /api/jobs/{id}/file`

All endpoints except health require `X-API-Key` when `API_TOKEN` is configured.

## Deployment

### 1. Frontend

GitHub Pages deploys automatically from `main`:

- Website: https://rayyan-anwar.github.io/all-in-one-downloader/
- Repository: https://github.com/rayyan-anwar/all-in-one-downloader
- Actions: https://github.com/rayyan-anwar/all-in-one-downloader/actions

### 2. Backend API (required for URL downloads)

GitHub Pages cannot run Python, yt-dlp or FFmpeg. This repository includes `render.yaml` for a Render Docker deployment.

1. Sign in to Render and choose **New → Blueprint**.
2. Connect this GitHub repository and deploy the `render.yaml` blueprint. The API service is created with a generated API token and the correct GitHub Pages CORS origin.
3. Wait for the service health check to pass. Copy the service URL shown on the Render service page.
4. Open the website, expand **Backend connection settings**, paste the API URL, then copy the generated `API_TOKEN` from the Render service **Environment** page into the API key field. The website keeps this key only in the current browser session; it is not embedded in the public frontend.
5. Paste an authorized media URL and start the download.

The API key is not embedded in the public frontend build. It must be entered in the browser session. Free hosting may sleep when idle, so the first request can take longer. The API uses in-memory jobs and temporary local storage; a service restart clears active jobs and completed files. Do not treat this free-tier deployment as durable storage.

If the site reports a connection error, verify `/api/health` on the API URL, the exact `CORS_ORIGINS` value (`https://rayyan-anwar.github.io`), and the API URL/key entered in the website. A `localhost` address only works when the API is running on the same computer.

## Responsible use

Only download media you own or are authorized to save. Source availability, provider terms and permissions apply. This project does not bypass DRM, account authentication, paywalls or access controls. Not every public webpage is supported.

## Later updates

Conversion, compression, trimming, GIF export, batch processing, subtitle tools and other media utilities are intentionally outside the first release. They will be considered after the downloader is tested and stable.
