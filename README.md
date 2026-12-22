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

This is the currently implemented frontend baseline, not yet the full roadmap product.

- Not every webpage is a direct media URL. Provider authentication, signed URLs, CORS, DRM, source policies and unsupported codecs can prevent playback or saving.
- Platform links are not converted into downloadable streams. Use official platform features and only content you own or are authorized to save.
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
