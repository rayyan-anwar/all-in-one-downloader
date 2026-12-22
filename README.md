# OpenMedia Downloader

A free, responsive browser-based media preview and downloader for direct media URLs and local files.

## Features

- Preview browser-compatible direct video and audio URLs.
- Save direct media when the source permits browser access (CORS may be required).
- Preview and save local video/audio files in their original format.
- Recognize YouTube, Instagram, Facebook, TikTok, X, Vimeo and Dailymotion links; YouTube embed preview is available where the video allows embedding.
- Mobile-friendly React + TypeScript interface.

## Important limitations

This project does **not** download from every webpage. A page URL is not necessarily a media-file URL. Some providers require authentication, signed URLs, special APIs, or restrict downloads. This client-only build does not bypass DRM, login walls, paywalls, or platform download controls.

The current build saves original files; it does not transcode video to MP3, merge adaptive streams, or create resolutions that the source does not provide. Resolution selection and server-side media processing are not implemented.

Use only media you own or are authorized to download.

## Run locally

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Create a production build:

```bash
npm run build
npm run preview
```

## Tech stack

- React 19
- TypeScript
- Vite
- lucide-react

## Repository

https://github.com/rayyan-anwar/all-in-one-downloader
