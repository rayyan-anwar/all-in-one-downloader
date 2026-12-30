import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type Plugin, type PluginListenerHandle } from '@capacitor/core';
import { AlertCircle, CheckCircle2, Download, Link2, ShieldCheck, X } from 'lucide-react';
import { RaindropShader } from './components/ui/raindrop-shader';

type Job = {
  id: string; status: 'queued' | 'downloading' | 'processing' | 'complete' | 'error' | 'cancelled';
  progress?: number; localUri?: string;
  downloaded_bytes?: number; total_bytes?: number; speed?: number; eta?: number;
  filename?: string; size?: number; error?: string; created?: number;
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'https://all-in-one-downloader-api-recovery.onrender.com').replace(/\/+$/, '');
const VIDEO_QUALITIES = ['144', '240', '360', '480', '720', '1080', '1440', '2160'];
const AUDIO_QUALITIES = ['64', '128', '192', '256', '320'];

type MediaInfo = { title?: string; extractor?: string; duration?: number; thumbnail?: string; sourceUrl: string };
type NativeProgress = { percent?: number; eta?: number; line?: string };
interface NativeDownloaderPlugin extends Plugin {
  download(options: { url: string; format: 'mp4' | 'mp3'; quality: string }): Promise<{ filename: string; size: number; uri: string }>;
  cancel(): Promise<void>;
}
const NativeDownloader = registerPlugin<NativeDownloaderPlugin>('NativeDownloader');

function bytes(value?: number) {
  if (value == null || !Number.isFinite(value)) return '—';
  const units = ['B', 'KB', 'MB', 'GB']; let size = value; let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return size.toFixed(index ? 1 : 0) + ' ' + units[index];
}
function isYouTubeUrl(raw: string) {
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase().replace(/\.$/, '');
    return host === 'youtube.com' || host.endsWith('.youtube.com') ||
      host === 'youtu.be' || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
  } catch { return false; }
}

async function readJson(response: Response) {
  return response.json().catch(() => ({} as Record<string, unknown>));
}

function App() {
  const [url, setUrl] = useState('');
  const [debouncedUrl, setDebouncedUrl] = useState('');
  const [history, setHistory] = useState<Job[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [format, setFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [quality, setQuality] = useState('1080');
  const [job, setJob] = useState<Job | null>(null);
  const [mediaInfo, setMediaInfo] = useState<MediaInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pollRef = useRef(false);

  async function apiFetch(path: string, init: RequestInit = {}) {
    try { return await fetch(API_BASE + path, init); }
    catch { throw new Error('Downloader server is waking up or temporarily unavailable. Wait a moment and try again.'); }
  }

  async function loadHistory(page = 1, append = false) {
    if (historyBusy) return;
    setHistoryBusy(true);
    try {
      const response = await apiFetch('/api/jobs?page=' + page + '&per_page=5');
      const data = await readJson(response) as { items?: Job[]; pages?: number };
      if (!response.ok) return;
      setHistory(current => append ? [...current, ...(data.items || [])] : (data.items || []));
      setHistoryPage(page);
      setHistoryHasMore(page < (data.pages || 0));
    } catch {
      // History is optional; the core downloader remains usable if the API is waking up.
    } finally {
      setHistoryBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedUrl(url.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [url]);

  useEffect(() => {
    void loadHistory(1, false);
    return () => { pollRef.current = false; };
  }, []);

  async function startDownload() {
    if (busy || url.trim() !== debouncedUrl) return;
    setError(''); setNotice(''); setJob(null);
    if (!url.trim()) { setError('Paste a video or audio link first.'); return; }
    try {
      const parsed = new URL(url.trim());
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
    } catch { setError('Enter a valid public link beginning with https://.'); return; }
    const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    setBusy(true);
    try {
      if (nativeAndroid && isYouTubeUrl(url.trim())) {
        const nativeId = 'native-' + Date.now();
        setJob({ id: nativeId, status: 'downloading', progress: 0 });
        let progressListener: PluginListenerHandle | undefined;
        try {
          progressListener = await NativeDownloader.addListener('progress', (event: NativeProgress) => {
            setJob(current => current?.id === nativeId ? { ...current, status: 'downloading', progress: Math.max(0, Math.min(100, Math.round(event.percent ?? 0))), eta: event.eta } : current);
          });
          const saved = await NativeDownloader.download({ url: url.trim(), format, quality });
          setJob({ id: nativeId, status: 'complete', progress: 100, filename: saved.filename, size: saved.size, localUri: saved.uri });
          setNotice(saved.uri.startsWith('content://') ? 'Download saved on this device: Downloads/All-in-One Downloader.' : 'Download saved in the app-specific Downloads folder.');
        } finally { await progressListener?.remove(); }
        return;
      }
      // Inspect first, then let the user confirm format and quality before conversion.
      if (!mediaInfo || mediaInfo.sourceUrl !== url.trim()) {
        const infoResponse = await apiFetch('/api/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim() }) });
        const infoData = await readJson(infoResponse) as { title?: string; extractor?: string; duration?: number; thumbnail?: string; error?: string };
        if (!infoResponse.ok) throw new Error(infoData.error || 'This source could not be inspected.');
        setMediaInfo({ ...infoData, sourceUrl: url.trim() });
        setNotice('Media found. Confirm the format and quality, then select Convert & Download.');
        return;
      }
      const health = await apiFetch('/api/health');
      const healthData = await readJson(health) as { ffmpeg?: boolean; ffprobe?: boolean; deno?: boolean; yt_dlp_ejs?: boolean };
      if (!health.ok || healthData.ffmpeg === false || healthData.ffprobe === false || healthData.deno === false || healthData.yt_dlp_ejs === false) throw new Error('Conversion service is temporarily unavailable. Please try again.');
      const response = await apiFetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: url.trim(), format, quality }) });
      const created = await readJson(response) as { id?: string; error?: string };
      if (!response.ok || !created.id) throw new Error(created.error || (response.status === 429 ? 'Too many requests. Please try again later.' : 'The conversion could not be started.'));
      setJob({ id: created.id, status: 'queued' }); pollRef.current = true;
      while (pollRef.current) {
        await new Promise(resolve => window.setTimeout(resolve, 1200));
        if (!pollRef.current) break;
        const statusResponse = await apiFetch('/api/jobs/' + encodeURIComponent(created.id));
        const current = await readJson(statusResponse) as Job & { error?: string };
        if (!statusResponse.ok) throw new Error(current.error || 'Could not read conversion progress.');
        setJob(current);
        if (current.status === 'error' || current.status === 'cancelled') throw new Error(current.error || 'The conversion did not complete.');
        if (current.status === 'complete') { setNotice('Your converted file is ready. Select Download file to save it.'); pollRef.current = false; void loadHistory(1, false); }
      }
    } catch (err) {
      pollRef.current = false;
      const message = err instanceof Error ? err.message : 'Download failed. Please try again.';
      setJob(current => current?.id.startsWith('native-') ? { ...current, status: 'error', error: message } : current);
      setError(message);
    } finally { setBusy(false); }
  }

  async function downloadFile() {
    if (!job?.id || job.status !== 'complete' || fileBusy) return;
    if (job.localUri) { setNotice(job.localUri.startsWith('content://') ? 'This file is already saved in Downloads/All-in-One Downloader.' : 'This file is already saved in the app-specific Downloads folder.'); return; }
    setFileBusy(true); setError('');
    try {
      const path = '/api/jobs/' + encodeURIComponent(job.id) + '/file';
      const check = await apiFetch(path, { method: 'HEAD' });
      if (!check.ok) {
        const data = await readJson(check) as { error?: string };
        throw new Error(data.error || 'The file is no longer available. Run the download again.');
      }
      const anchor = document.createElement('a');
      anchor.href = API_BASE + path;
      anchor.rel = 'noopener';
      anchor.download = job.filename || 'download.' + format;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setNotice('Your file download has started. The browser will save the processed media.');
    } catch (err) { setError(err instanceof Error ? err.message : 'File download failed.'); }
    finally { setFileBusy(false); }
  }

  async function cancel() {
    if (!job?.id) return;
    pollRef.current = false;
    try {
      if (job.id.startsWith('native-')) {
        await NativeDownloader.cancel();
        setJob(current => current ? { ...current, status: 'cancelled' } : current);
        setNotice('Cancellation requested.');
        setBusy(false);
        return;
      }
      const response = await apiFetch('/api/jobs/' + encodeURIComponent(job.id) + '/cancel', { method: 'POST' });
      if (!response.ok) throw new Error();
      setJob(current => current ? { ...current, status: 'cancelled' } : current);
      setNotice('Cancellation requested.');
    } catch { setError('Could not cancel this download. Please try again.'); }
    finally { setBusy(false); }
  }

  const progress = job?.progress != null ? Math.min(100, Math.round(job.progress)) : job?.total_bytes && job.downloaded_bytes != null
    ? Math.min(99, Math.round(job.downloaded_bytes / job.total_bytes * 100))
    : job?.status === 'complete' ? 100 : 0;

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark" aria-hidden="true"><svg viewBox="0 0 128 128" role="img"><defs><linearGradient id="brandGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff0bd"/><stop offset=".48" stopColor="#dca64e"/><stop offset="1" stopColor="#a96722"/></linearGradient></defs><path d="M22 49c9-15 23-15 38 0l8 8c15 15 29 15 38 0 8-11 2-24-9-26-8-2-15 2-24 11L55 61c-10 10-18 13-26 9-11-5-14-14-7-21Z" fill="none" stroke="url(#brandGold)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/><path d="M64 77v25m-11-11 11 11 11-11" fill="none" stroke="url(#brandGold)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/></svg></span><span className="brand-name">All-in-One <span className="brand-light">Downloader</span></span></a>
        <span className="free-pill"><span /> FREE DOWNLOADER</span>
      </header>
      <section className="hero-stage" id="top">
        <RaindropShader
          src="https://assets.aceternity.com/components/window.webp"
          poster="https://assets.aceternity.com/components/window-still.webp"
          backdropBlur={30}
          className="hero-rain-surface"
        >
          <div className="hero">
        <div className="eyebrow"><ShieldCheck size={15} /> SIMPLE MEDIA DOWNLOADER</div>
        <h1>Download your media</h1>
        <p className="hero-copy">Paste a supported public video link, choose your format and quality, then download.</p>
        <div className="download-panel">
          <div className="url-row">
            <div className="url-input"><Link2 size={18} /><input value={url} onChange={event => { setUrl(event.target.value); setMediaInfo(null); setJob(null); setNotice(''); }} onKeyDown={event => event.key === 'Enter' && !busy && startDownload()} placeholder="Paste video link here…" aria-label="Video or audio URL" autoComplete="url" /></div>
            <button className="primary" onClick={startDownload} disabled={busy || url.trim() !== debouncedUrl}><Download size={17} /> {busy ? (mediaInfo ? 'Converting…' : 'Checking link…') : url.trim() !== debouncedUrl ? 'Preparing link…' : (mediaInfo ? 'Convert & Download' : 'Get media')}</button>
          </div>
          {mediaInfo && <div className="media-preview">
            {mediaInfo.thumbnail && <img className="media-thumb" src={mediaInfo.thumbnail} alt="Media thumbnail" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
            <div className="media-details">
              <span className="media-kicker">MEDIA FOUND</span>
              <strong>{mediaInfo.title || 'Media ready to convert'}</strong>
              <span>{mediaInfo.extractor || 'Supported source'}{mediaInfo.duration ? ' · ' + Math.floor(mediaInfo.duration / 60) + ':' + String(mediaInfo.duration % 60).padStart(2, '0') : ''}</span>
            </div>
            <button className="text-button" type="button" onClick={() => { setMediaInfo(null); setJob(null); setNotice('Paste a different link to inspect another media file.'); }}>Change link</button>
          </div>}
          <div className="format-selector">
            <div><label htmlFor="format">Format</label><select id="format" value={format} onChange={event => { const next = event.target.value as 'mp4' | 'mp3'; setFormat(next); setQuality(next === 'mp4' ? '1080' : '192'); }}><option value="mp4">MP4 video</option><option value="mp3">MP3 audio</option></select></div>
            <div><label htmlFor="quality">{format === 'mp4' ? 'Video quality' : 'Audio bitrate'}</label><select id="quality" value={quality} onChange={event => setQuality(event.target.value)}>{(format === 'mp4' ? VIDEO_QUALITIES : AUDIO_QUALITIES).map(value => <option key={value} value={value}>{format === 'mp4' ? (value === '1440' ? '2K (1440p)' : value === '2160' ? '4K (2160p)' : value + 'p') : value + ' kbps'}</option>)}</select></div>
          </div>
          {error && <div className="message error" role="alert"><AlertCircle size={16} />{error}</div>}
          {notice && <div className="message" role="status"><CheckCircle2 size={16} />{notice}</div>}
          {job && <div className="preview-card" aria-live="polite">
            <div className="preview-heading"><span>DOWNLOAD STATUS</span><span className="source-tag">{job.status.toUpperCase()}</span></div>
            <div className="progress-track"><div className="progress-fill" style={{ width: progress + '%' }} /></div>
            <div className="metadata-row"><span>{job.progress != null ? Math.round(job.progress) + '%' : (job.downloaded_bytes ? bytes(job.downloaded_bytes) : 'Preparing…') + ' / ' + bytes(job.total_bytes)}</span><span>{job.speed ? bytes(job.speed) + '/s' : 'Speed: —'}</span><span>ETA: {job.eta != null ? job.eta + 's' : '—'}</span></div>
            {job.status === 'complete' && !job.localUri && <button className="primary" onClick={downloadFile} disabled={fileBusy}><Download size={17} /> {fileBusy ? 'Checking file…' : 'Download file'}</button>}
            {(job.status === 'queued' || job.status === 'downloading' || job.status === 'processing') && <button className="secondary" onClick={cancel}><X size={15} /> Cancel download</button>}
          </div>}
        </div>
        <div className="supported"><span>AVAILABLE FORMATS</span><span className="support-chip">MP4 video</span><span className="support-chip">MP3 audio</span><span className="support-chip">Up to 4K*</span></div>
        <p className="fine-print">*Quality depends on the original source. Only download media you own or have permission to save. Some websites or links may not be supported.</p>
          </div>
        </RaindropShader>
      </section>
      <section className="history-panel" aria-label="Recent downloads">
        <div className="history-heading">
          <div><h2>Recent downloads</h2><p>Only jobs created from this connection are shown.</p></div>
          <button className="text-button" type="button" onClick={() => void loadHistory(1, false)} disabled={historyBusy}>{historyBusy ? 'Refreshing…' : 'Refresh'}</button>
        </div>
        {history.length === 0 ? <p className="history-empty">No recent downloads yet.</p> : <ul className="history-list">
          {history.map(item => <li key={item.id}>
            <span className="history-file">{item.filename || ('Download ' + item.id.slice(0, 8))}</span>
            <span className="history-status">{item.status}</span>
            {item.size ? <span className="history-size">{bytes(item.size)}</span> : null}
          </li>)}
        </ul>}
        {historyHasMore && <button className="secondary history-more" type="button" onClick={() => void loadHistory(historyPage + 1, true)} disabled={historyBusy}>{historyBusy ? 'Loading…' : 'Load more'}</button>}
      </section>
      <footer><p>Free public downloader. No account or API key required. Downloads are processed temporarily and may be removed when the server restarts or expires the job.</p><span>ALL-IN-ONE DOWNLOADER</span></footer>
    </main>
  );
}
export default App;
