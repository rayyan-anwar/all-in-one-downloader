import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Link2, LoaderCircle, Play, ShieldCheck, X } from 'lucide-react';

type MediaInfo = {
  id?: string;
  title: string;
  extractor?: string;
  duration?: number;
  thumbnail?: string;
  formats: Array<{ format_id: string; ext?: string; resolution?: string; filesize?: number; has_video: boolean; has_audio: boolean }>;
};
type Job = {
  id: string;
  status: 'queued' | 'downloading' | 'processing' | 'complete' | 'error' | 'cancelled';
  downloaded_bytes?: number;
  total_bytes?: number;
  speed?: number;
  eta?: number;
  filename?: string;
  size?: number;
  error?: string;
};

const DEFAULT_API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';
const VIDEO_QUALITIES = ['144', '240', '360', '480', '720', '1080', '2160'];
const AUDIO_QUALITIES = ['64', '128', '192', '256', '320'];

function bytes(value?: number) {
  if (!value || !Number.isFinite(value)) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return size.toFixed(index ? 1 : 0) + ' ' + units[index];
}
function duration(value?: number) {
  if (!value || !Number.isFinite(value)) return '—';
  const seconds = Math.floor(value);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function App() {
  const [url, setUrl] = useState('');
  const [apiBase, setApiBase] = useState(DEFAULT_API);
  const [apiKey, setApiKey] = useState('');
  const [format, setFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [quality, setQuality] = useState('1080');
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pollRef = useRef(false);

  const base = apiBase.trim().replace(/\/+$/, '');
  const headers = () => ({ ...(apiKey.trim() ? { 'X-API-Key': apiKey.trim() } : {}) });

  useEffect(() => () => { pollRef.current = false; }, []);

  async function inspect() {
    if (busy) return;
    setError(''); setNotice(''); setInfo(null); setJob(null);
    if (!base || !/^https?:\/\//i.test(base)) { setError('Enter a valid HTTP(S) API address.'); return; }
    if (!url.trim()) { setError('Paste a supported public media URL first.'); return; }
    setBusy(true);
    try {
      const response = await fetch(base + '/api/info', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers() },
        body: JSON.stringify({ url: url.trim() })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not inspect this link.');
      setInfo(data as MediaInfo);
      setNotice('Media information loaded. Select a format and quality to start downloading.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Link inspection failed. Check the API address and connection.');
    } finally { setBusy(false); }
  }

  async function startDownload() {
    if (!info || busy) return;
    setError(''); setNotice(''); setBusy(true); setJob(null);
    try {
      const response = await fetch(base + '/api/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers() },
        body: JSON.stringify({ url: url.trim(), format, quality })
      });
      const created = await response.json();
      if (!response.ok) throw new Error(created.error || 'The download could not be started.');
      const initial: Job = { id: created.id, status: 'queued' };
      setJob(initial);
      pollRef.current = true;
      while (pollRef.current) {
        await new Promise(resolve => window.setTimeout(resolve, 1200));
        const statusResponse = await fetch(base + '/api/jobs/' + encodeURIComponent(created.id), { headers: headers() });
        const current = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(current.error || 'Could not read download progress.');
        setJob(current as Job);
        if (current.status === 'error' || current.status === 'cancelled') throw new Error(current.error || 'The download did not complete.');
        if (current.status === 'complete') {
          setNotice('Your file is ready. Select Download file below to save it.');
          pollRef.current = false;
        }
      }
    } catch (err) {
      pollRef.current = false;
      setError(err instanceof Error ? err.message : 'Download failed. Check the backend and try again.');
    } finally { setBusy(false); }
  }

  async function downloadFile() {
    if (!job?.id || job.status !== 'complete' || fileBusy) return;
    setFileBusy(true); setError('');
    try {
      const response = await fetch(base + '/api/jobs/' + encodeURIComponent(job.id) + '/file', { headers: headers() });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'The file could not be retrieved. It may have expired; run the download again.');
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl; anchor.download = job.filename || 'download.' + format;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      setNotice('File saved: ' + (job.filename || 'media') + ' (' + bytes(blob.size) + ').');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File download failed.');
    } finally { setFileBusy(false); }
  }

  async function cancel() {
    if (!job?.id) return;
    pollRef.current = false;
    try {
      await fetch(base + '/api/jobs/' + encodeURIComponent(job.id) + '/cancel', { method: 'POST', headers: headers() });
      setJob(current => current ? { ...current, status: 'cancelled' } : current);
      setNotice('Cancellation requested.');
    } catch { setError('Could not contact the backend to cancel this job.'); }
    setBusy(false);
  }

  const progress = job?.total_bytes && job.downloaded_bytes
    ? Math.min(99, Math.round(job.downloaded_bytes / job.total_bytes * 100))
    : job?.status === 'complete' ? 100 : 0;

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Download size={20} /></span> All-in-One <span className="brand-light">Downloader</span></a>
        <span className="free-pill"><span /> DOWNLOAD MVP</span>
      </header>
      <section className="hero" id="top">
        <div className="eyebrow"><ShieldCheck size={15} /> SIMPLE • PRIVATE • QUALITY SELECT</div>
        <h1>Download media.<br /><span>Your quality. Your format.</span></h1>
        <p className="hero-copy">Paste a supported public media link, inspect available media, choose MP4 or MP3 and download. Use only content you own or are authorized to save.</p>
        <div className="download-panel">
          <div className="preview-heading"><span>MEDIA URL</span><span className="source-tag">SUPPORTED PUBLIC SOURCES</span></div>
          <div className="url-row">
            <div className="url-input"><Link2 size={18} /><input value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => event.key === 'Enter' && inspect()} placeholder="Paste video or media URL…" aria-label="Media URL" /></div>
            <button className="primary" onClick={inspect} disabled={busy}><Play size={16} fill="currentColor" /> {busy && !job ? 'Checking…' : 'Inspect link'}</button>
          </div>
          <details className="privacy-panel">
            <summary>Backend connection settings</summary>
            <div className="format-selector">
              <div><label htmlFor="api-url">API address</label><input id="api-url" className="compact-input" value={apiBase} onChange={event => setApiBase(event.target.value)} placeholder="https://your-api.example.com" /></div>
              <div><label htmlFor="api-key">API key (if enabled)</label><input id="api-key" className="compact-input" type="password" autoComplete="off" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="Backend API key" /></div>
            </div>
          </details>
          {error && <div className="message error"><AlertCircle size={16} />{error}</div>}
          {notice && <div className="message"><CheckCircle2 size={16} />{notice}</div>}
          {info && (
            <div className="preview-card">
              <div className="preview-heading"><span>MEDIA FOUND</span><span className="source-tag">{info.extractor || 'SOURCE'}</span></div>
              {info.thumbnail && <img src={info.thumbnail} alt="" className="media-thumbnail" referrerPolicy="no-referrer" />}
              <h3>{info.title}</h3>
              <div className="metadata-row"><span>Duration: {duration(info.duration)}</span><span>{info.formats.length} available source formats</span></div>
              <div className="format-selector">
                <div><label htmlFor="format">Download format</label><select id="format" value={format} onChange={event => { setFormat(event.target.value as 'mp4' | 'mp3'); setQuality(event.target.value === 'mp4' ? '1080' : '192'); }}><option value="mp4">MP4 video</option><option value="mp3">MP3 audio</option></select></div>
                <div><label htmlFor="quality">{format === 'mp4' ? 'Maximum video quality' : 'Audio bitrate'}</label><select id="quality" value={quality} onChange={event => setQuality(event.target.value)}>{(format === 'mp4' ? VIDEO_QUALITIES : AUDIO_QUALITIES).map(value => <option key={value} value={value}>{format === 'mp4' ? value + 'p' : value + ' kbps'}</option>)}</select></div>
              </div>
              <button className="primary" onClick={startDownload} disabled={busy}><Download size={17} /> {busy ? 'Downloading…' : 'Start download'}</button>
            </div>
          )}
          {job && (
            <div className="preview-card">
              <div className="preview-heading"><span>DOWNLOAD STATUS</span><span className="source-tag">{job.status.toUpperCase()}</span></div>
              <div className="progress-track"><div className="progress-fill" style={{ width: progress + '%' }} /></div>
              <div className="metadata-row"><span>{job.downloaded_bytes ? bytes(job.downloaded_bytes) : 'Preparing…'} / {bytes(job.total_bytes)}</span><span>{job.speed ? bytes(job.speed) + '/s' : '—'}</span><span>ETA: {job.eta ? job.eta + 's' : '—'}</span></div>
              {job.status === 'complete' && <button className="primary" onClick={downloadFile} disabled={fileBusy}><Download size={17} /> {fileBusy ? 'Preparing file…' : 'Download file'}</button>}
              {(job.status === 'queued' || job.status === 'downloading' || job.status === 'processing') && <button className="secondary" onClick={cancel}><X size={15} /> Cancel download</button>}
            </div>
          )}
        </div>
        <div className="supported"><span>FIRST RELEASE</span>{['MP4 video', 'MP3 audio', 'Quality selection', 'Live progress', 'Cancel download'].map(item => <span className="support-chip" key={item}>{item}</span>)}</div>
      </section>
      <section className="features">
        <div><div className="feature-icon"><Play size={19} /></div><h3>Inspect before download</h3><p>Check media title, source and duration before starting a job.</p></div>
        <div><div className="feature-icon"><Download size={19} /></div><h3>Choose your quality</h3><p>Download MP4 video up to the best quality available, or MP3 audio.</p></div>
        <div><div className="feature-icon"><ShieldCheck size={19} /></div><h3>Responsible use</h3><p>Only supported public links. No DRM, account, paywall or access-control bypass.</p></div>
      </section>
      <footer><p>Use only media you own or are authorized to download. Source availability, provider terms and permissions apply. The backend must be deployed separately; GitHub Pages hosts only the frontend.</p><span>ALL-IN-ONE DOWNLOADER</span></footer>
    </main>
  );
}
export default App;
