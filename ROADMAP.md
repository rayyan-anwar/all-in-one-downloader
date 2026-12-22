# All-in-One Downloader — Product & Engineering Roadmap

**Product identity:** Complete media platform  
**Privacy architecture:** Both local and optional cloud processing  
**Source of truth:** This GitHub repository  
**Repository:** https://github.com/rayyan-anwar/all-in-one-downloader

## 1. Vision

Build a free, privacy-conscious toolkit to preview, download, convert, compress, trim, and organize media that users own or are authorized to use.

The product should accept a broad range of links, but must not claim every URL is downloadable. A webpage is not necessarily a media file. Provider restrictions, DRM, authentication, expiring URLs, and unavailable source formats can prevent retrieval. Use official APIs, approved embeds, or openly accessible/authorized media endpoints. Never bypass DRM, paywalls, login controls, or platform download restrictions.

## 2. Product principles

1. GitHub-first: source, issues, roadmap, tests, releases, and deployment workflows live here.
2. Local-first privacy: process local files on-device wherever practical.
3. Cloud is opt-in: disclose uploads, retention, quotas, and deletion before processing.
4. Honest availability: offer only source-provided or genuinely converted resolutions/formats.
5. No fake quality: never label upscaled output as native 4K/8K.
6. Secure by design: prevent SSRF, malicious uploads, resource exhaustion, and unsafe downloads.
7. Responsive and accessible: mobile/desktop, keyboard support, English/Hindi.

## 3. Platform and architecture

### Frontend
- React + TypeScript + Vite.
- Installable PWA for mobile and desktop.
- GitHub Pages for the static frontend and documentation.
- Local file selection, preview, and supported browser-side processing.

### Optional cloud processing
- Python + FastAPI API, deployed separately from GitHub Pages.
- FFmpeg for probing, transcoding, trimming, compression, and audio extraction.
- Background job queue and temporary object storage for larger jobs.
- Explicit opt-in, progress/cancellation, quotas, and automatic cleanup.
- Local mode must never upload selected media.

### Source integrations
- Typed provider adapters with declared capabilities.
- Prefer official APIs, approved embeds, and authorized direct media URLs.
- No generic scraping or restriction circumvention.
- Direct links depend on CORS, range requests, content type, and source permissions.

**Deployment reality:** GitHub is the source-code workspace. GitHub Pages can host the frontend, but cannot run FastAPI, FFmpeg, or background workers. Any cloud backend must be separately hosted; its deployment configuration and instructions stay in this repository. Never commit secrets.

## 4. Feature roadmap

### v1.0 — Reliable local-first MVP
**Must have**
- Paste URL and detect source/media type.
- Direct MP4, WebM, MP3, WAV, M4A and browser-supported media preview.
- Download original direct media when source/browser permissions allow.
- Local video/audio import, preview, and original export.
- Local video-to-audio conversion (MP3 where supported by the selected processing engine).
- Local format conversion and basic compression where browser/device capabilities permit.
- Metadata: duration, dimensions, codecs, file size and MIME type when available.
- Clear errors for blocked, expired, unsupported, oversized, or non-media links.
- Responsive interface and English/Hindi language support.
- Privacy choice before any cloud upload.

**Release acceptance**
- URL validation happens before preview or retrieval.
- Unsupported links never show a false download-ready state.
- Original download preserves source bytes.
- Local mode makes no media upload.
- Output details show actual format, dimensions and bitrate.
- Quality options never exceed what is available or actually generated.
- Clean build and automated tests pass.

### v1.1 — Download manager
- Multiple-item queue and concurrency limits.
- Progress, speed, estimated time, and failure reasons.
- Pause/resume only when the server/browser supports it (e.g. HTTP range requests).
- Retry, cancel, remove, and completed history.
- Queue persistence in browser storage; no account required.

### v1.2 — Media utilities
- Video/audio trimming.
- Thumbnail and poster export.
- Subtitle/caption retrieval only when exposed by an authorized source.
- GIF creation from user-provided or authorized media.
- Batch conversion and compression.
- Metadata editing for supported local formats.

### v1.5 — Authorized source integrations
- Provider-by-provider capability matrix.
- Official API / approved embed integrations where available.
- OAuth only where required and permitted by provider terms.
- Clear per-source preview, metadata, and download capabilities.
- Playlist/batch support only where expressly permitted.

### v2.0 — Optional cloud processing
- FastAPI job API and worker queue.
- FFmpeg profiles for MP4/WebM and MP3/AAC/Opus/WAV.
- Real source-quality detection; adaptive-stream merging only for authorized inputs.
- Cloud consent, quotas, progress, cancellation, and cleanup.
- Short-lived signed download links.
- Rate limiting, abuse protection, file validation, and observability.
- No account required for basic local tools.

### v2.5 — Power-user tools
- Public API for user-owned/authorized media workflows.
- CLI client and integration examples.
- Batch job manifests and automation.
- Optional accounts/synced preferences only after privacy and security review.
- Documented provider adapter SDK and compliance tests.

### v3.0 — Intelligent media workspace
- Smart compression recommendations.
- Local-first media categorization and duplicate detection.
- Subtitle format conversion and timeline tools.
- Project-based media organization.
- Optional AI features, explicitly opt-in with clear data handling disclosures.

## 5. Screen map

1. **Home / Paste link:** URL input, source detection, privacy mode, preview.
2. **Preview:** Player, source details, available formats and permitted actions.
3. **Convert:** Output format, codec, resolution, bitrate, trim and compression.
4. **Download queue:** Active, paused, completed and failed jobs.
5. **Local tools:** Converter, compressor, trimmer, thumbnail and GIF tools.
6. **History:** Recent job metadata and clear-history control.
7. **Settings & privacy:** Local/cloud preference, language, theme, retention and privacy controls.

## 6. Key journeys

**Direct media URL:** Paste URL → validate → inspect metadata → preview → choose original download or supported conversion → save.

**Local privacy mode:** Choose file → process on device → preview result → export. Show that no file upload occurred.

**Optional cloud conversion:** Choose file → select cloud mode → review disclosure → explicitly consent → upload → monitor job → download result → delete temporary cloud copy per policy.

**Unsupported page URL:** Detect provider/page → show approved embed/open option if available → explain unsupported download → do not scrape or bypass access controls.

## 7. Data model

Keep the MVP account-free.

- **MediaSource:** URL or local file reference, source type, MIME type and capability status. Do not persist sensitive URLs unnecessarily.
- **MediaMetadata:** filename, size, duration, dimensions, codecs, bitrate and container.
- **DownloadJob:** ID, source reference, output request, status, progress, timestamps and error code.
- **ConversionJob:** input metadata, output profile, local/cloud mode, status and result metadata.
- **ProviderCapability:** provider, supported preview/metadata/download actions, integration method and policy notes.
- **UserPreferences:** theme, language and local/cloud default; store locally unless accounts are added later.

Cloud records should contain minimum operational metadata. Delete uploaded media after processing unless the user explicitly chooses a documented retention feature.

## 8. Security and privacy gates

- Block localhost, private, link-local and cloud metadata IP ranges in server-side URL fetches; re-check redirects and DNS to prevent SSRF.
- Enforce protocol, MIME, file-size, duration and processing-time limits.
- Never execute uploads or trust filenames/extensions.
- Store secrets only in deployment secret stores, never in Git or frontend bundles.
- Add rate limits, concurrency caps, abuse monitoring and safe errors.
- Use short-lived signed links for cloud outputs.
- Document retention, deletion and worker cleanup.
- Respect copyright, provider terms, privacy laws and access controls.
- Do not promise universal compatibility or unlimited free cloud compute.

## 9. Target repository structure

```
all-in-one-downloader/
  .github/workflows/
    ci.yml
    deploy.yml
  apps/web/                 # React + TypeScript frontend (migration target)
  services/api/             # FastAPI service (v2 cloud phase)
  services/worker/          # Background media jobs (v2)
  packages/shared/          # Shared schemas and capability definitions
  docs/
    ARCHITECTURE.md
    PRIVACY.md
    PROVIDER_SUPPORT.md
    SECURITY.md
  tests/
    unit/
    integration/
    e2e/
  README.md
  ROADMAP.md
```

Migrate incrementally. Do not add empty placeholder services before they are implemented.

## 10. Delivery gates

### Gate A — Baseline stability
- Confirm clean-checkout build.
- Add CI for type-check, tests and production build.
- Configure GitHub Pages and verify first successful deployment.
- Fix frontend issues before expanding features.

### Gate B — v1.0 local-first MVP
- Implement local conversion where browser support permits.
- Test valid, invalid, blocked and oversized inputs.
- Verify local mode never uploads media.
- Publish a tagged release with supported formats and limitations.

### Gate C — Download manager and utilities
- Test queue state, retries, cancellation and progress.
- Add batch operations with resource limits.
- Run desktop/mobile regression tests.

### Gate D — Authorized provider integrations
- Require documented provider permission/API basis for each adapter.
- Verify actual capabilities with integration tests.
- Explain unsupported actions instead of implying availability.

### Gate E — Cloud backend
- Deploy API and workers separately from Pages.
- Complete SSRF, upload, retention, rate-limit and security tests.
- Verify consent and deletion before public launch.

**Definition of done for every feature:** committed to GitHub, automated tests pass, docs updated, no secrets or user media committed, all UI states handled, limitations documented, and deployment verified before calling it live.

## 11. Immediate next tasks

1. Verify the current Vite project builds from a clean checkout.
2. Add GitHub Actions CI for type-check, tests and build.
3. Verify GitHub Pages settings and first successful deployment.
4. Refactor URL handling into typed source and capability modules.
5. Add robust direct-media metadata inspection and error states.
6. Implement local conversion as the first new processing capability.
7. Add regression tests before provider integrations.

## 12. Monetization

Keep core local tools free. Avoid mandatory accounts and ads for basic use. If cloud compute becomes costly, consider transparent free quotas and optional paid cloud capacity only after costs and operating limits are measured. Pricing and quotas remain undecided.

---

**Status:** Planning baseline only. This roadmap does not mean the listed features are already implemented. Track work through GitHub Issues and milestone releases.
