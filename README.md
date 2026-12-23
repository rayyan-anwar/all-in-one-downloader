# All-in-One Downloader

A focused first release for downloading authorized public media links. The first launch deliberately includes only URL inspection, MP4 video downloads, MP3 audio downloads, quality selection, progress and cancellation. Additional tools will be added in later tested updates.

## First-release features

- Paste a supported public media URL and inspect its title, source and duration.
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

The API listens on `http://localhost:8000`. Set the frontend API address in the UI's connection settings or build with `VITE_API_BASE_URL`.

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

- Frontend: https://rayyan-anwar.github.io/all-in-one-downloader/
- Repository: https://github.com/rayyan-anwar/all-in-one-downloader
- Actions: https://github.com/rayyan-anwar/all-in-one-downloader/actions

The Pages deployment does not deploy the Python API. Configure a separate Python/Docker host and point the frontend to it.

## Responsible use

Only download media you own or are authorized to save. Source availability, provider terms and permissions apply. This project does not bypass DRM, account authentication, paywalls or access controls. Not every public webpage is supported.

## Later updates

Conversion, compression, trimming, GIF export, batch processing, subtitle tools and other media utilities are intentionally outside the first release. They will be considered after the downloader is tested and stable.
