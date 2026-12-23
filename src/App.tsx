import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, Link2, Play, FileVideo, Music2, ShieldCheck, AlertCircle,
  Upload, ExternalLink, CheckCircle2, FileAudio, X, Clock, HardDrive,
  Globe2, LoaderCircle
} from 'lucide-react';
import { formatBytes, isAllowedLocalMedia, isAudioMediaFile, parseMediaLink, safeFilename, parseTimeInput, type ParsedMediaLink } from './lib/media';
import { convertMedia, type OutputFormat, type OutputQuality, type AudioBitrate, type CompressionPreset } from './lib/transcode';
import { loadActivity, saveActivity, type Activity } from './lib/activity';

const MAX_FILE_BYTES = 512 * 1024 * 1024;

async function readResponseBlob(response: Response, maxBytes: number, onProgress?: (value: number) => void): Promise<Blob> {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) throw new Error('The source file exceeds the browser processing size limit.');
  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  if (!response.body) {
    const blob = await response.blob();
    if (blob.size > maxBytes) throw new Error('The source file exceeds the browser processing size limit.');
    onProgress?.(100);
    return blob;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel();
        throw new Error('The source file exceeded the browser processing size limit.');
      }
      chunks.push(value);
      if (contentLength > 0) onProgress?.(Math.min(99, Math.round(received / contentLength * 100)));
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress?.(100);
  return new Blob([merged.buffer], { type: contentType });
}

function App() {
  const [url, setUrl] = useState('');
  const [parsed, setParsed] = useState<ParsedMediaLink | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [converting, setConverting] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('mp4');
  const [outputQuality, setOutputQuality] = useState<OutputQuality>('original');
  const [audioBitrate, setAudioBitrate] = useState<AudioBitrate>('192');
  const [trimStart, setTrimStart] = useState('0');
  const [trimEnd, setTrimEnd] = useState('');
  const [compression, setCompression] = useState<CompressionPreset>('balanced');
  const [conversionProgress, setConversionProgress] = useState(0);
  const [progress, setProgress] = useState(0);
  const [mediaInfo, setMediaInfo] = useState<{ duration?: number; width?: number; height?: number }>({});
  const [dragging, setDragging] = useState(false);
  const [activity, setActivity] = useState<Activity[]>(() => loadActivity());
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState(0);
  const [batchFailedFiles, setBatchFailedFiles] = useState<File[]>([]);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const [serverBusy, setServerBusy] = useState(false);
  const [serverProgress, setServerProgress] = useState(0);
  const [serverJobId, setServerJobId] = useState('');
  const [serverFormat, setServerFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [serverApiKey, setServerApiKey] = useState('');
  const [serverApiBase, setServerApiBase] = useState(import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000');
  const [serverQuality, setServerQuality] = useState('1080');
  const API_BASE = serverApiBase.trim().endsWith('/') ? serverApiBase.trim().slice(0, -1) : serverApiBase.trim();
  const [mode, setMode] = useState<'url' | 'file'>('url');
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef('');

  const mediaKind = useMemo(() => {
    if (file && isAudioMediaFile(file)) return 'audio';
    if (parsed?.kind === 'direct' && parsed.mediaKind === 'audio') return 'audio';
    return 'video';
  }, [file, parsed]);

  useEffect(() => () => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    abortRef.current?.abort();
  }, []);

  useEffect(() => {
    saveActivity(activity);
  }, [activity]);

  function clearCurrentMedia() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = '';
    }
    abortRef.current?.abort();
    abortRef.current = null;
    setMediaUrl('');
    setFile(null);
    setParsed(null);
    setMediaInfo({});
    setProgress(0);
  }

  function inspectUrl() {
    setError('');
    setStatus('');
    clearCurrentMedia();
    try {
      const result = parseMediaLink(url);
      setParsed(result);
      setOutputFormat(result.kind === 'direct' && result.mediaKind === 'audio' ? 'mp3' : 'mp4');
      if (result.kind === 'platform') {
        setStatus(result.platform + ' link recognized. Only official embeds or platform pages are used; restricted streams are not extracted.');
      } else if (result.mediaKind === 'unknown') {
        setStatus('This is a webpage or an unrecognized media URL, not a confirmed direct media file. Open the source page or use a direct media-file URL.');
      } else {
        setMediaUrl(result.originalUrl);
        setStatus('Direct ' + result.mediaKind + ' link detected. Playback and saving depend on the source server.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The URL could not be checked.');
    }
  }

  function loadLocalFile(selected: File) {
    setError('');
    setStatus('');
    clearCurrentMedia();
    if (!isAllowedLocalMedia(selected, MAX_FILE_BYTES)) {
      setError('Choose a valid audio or video file smaller than 512 MB. The file stays on this device.');
      return;
    }
    const objectUrl = URL.createObjectURL(selected);
    objectUrlRef.current = objectUrl;
    setFile(selected);
    setOutputFormat(isAudioMediaFile(selected) ? 'mp3' : 'mp4');
    setParsed(null);
    setMediaUrl(objectUrl);
    setMode('file');
    setStatus('Local file ready. It is previewed on this device and is not uploaded.');
  }

  function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (selected) loadLocalFile(selected);
    event.target.value = '';
  }

  async function downloadMedia() {
    if (!mediaUrl || busy) return;
    setBusy(true);
    setError('');
    setProgress(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const fallback = mediaKind === 'audio' ? 'audio-file' : 'video-file';
      const filename = file?.name || safeFilename(mediaUrl, fallback);
      let blob: Blob;
      if (mediaUrl.startsWith('blob:')) {
        if (!file) throw new Error('The selected local file is no longer available. Select it again.');
        blob = file;
      } else {
        const response = await fetch(mediaUrl, { mode: 'cors', signal: controller.signal });
        if (!response.ok) throw new Error('The source server returned HTTP ' + response.status + '.');
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('text/html')) throw new Error('The source returned a webpage instead of a media file.');
        const total = Number(response.headers.get('content-length') || 0);
        if (total > MAX_FILE_BYTES) throw new Error('The media file is larger than the 512 MB browser-download limit.');
        blob = await readResponseBlob(response, MAX_FILE_BYTES, setProgress);
      }
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
      setStatus('Download started: ' + filename);
      setActivity(items => [{ id: Date.now(), name: filename, detail: formatBytes(blob.size) + ' • Downloaded', time: new Date().toLocaleTimeString() }, ...items].slice(0, 8));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('Download cancelled.');
      } else {
        setError((err instanceof Error ? err.message : 'Download failed.') + ' If the source blocks browser access, open its official page and use its permitted download option.');
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function convertAndDownload() {
    if (!mediaUrl || converting || busy) return;
    setConverting(true);
    setError('');
    setConversionProgress(0);
    try {
      let sourceBlob: Blob;
      let sourceName = file?.name || safeFilename(mediaUrl, mediaKind === 'audio' ? 'audio-source' : 'video-source');
      if (file && mediaUrl.startsWith('blob:')) {
        sourceBlob = file;
      } else {
        const response = await fetch(mediaUrl);
        if (!response.ok) throw new Error('The source server returned HTTP ' + response.status + '.');
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('text/html')) throw new Error('The source returned a webpage, not a media file.');
        sourceBlob = await readResponseBlob(response, 256 * 1024 * 1024);
      }
      const sourceFile = new File([sourceBlob], sourceName, { type: sourceBlob.type || file?.type || 'application/octet-stream' });
      const startSeconds = parseTimeInput(trimStart) ?? 0;
      const endSeconds = parseTimeInput(trimEnd);
      if (endSeconds !== undefined && endSeconds <= startSeconds) throw new Error('Trim end must be later than trim start.');
      if (mediaInfo.duration !== undefined && startSeconds >= mediaInfo.duration) throw new Error('Trim start must be before the media duration.');
      if (mediaInfo.duration !== undefined && endSeconds !== undefined && endSeconds > mediaInfo.duration) throw new Error('Trim end cannot exceed the media duration.');
      const result = await convertMedia(sourceFile, outputFormat, outputQuality, audioBitrate, setConversionProgress, { startSeconds, endSeconds, compression });
      const baseName = sourceName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 100) || 'media';
      const filename = baseName + '.' + outputFormat;
      const downloadUrl = URL.createObjectURL(result);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
      setStatus('Converted and downloaded: ' + filename);
      setActivity(items => [{ id: Date.now(), name: filename, detail: formatBytes(result.size) + ' • Converted', time: new Date().toLocaleTimeString() }, ...items].slice(0, 8));
    } catch (err) {
      setError((err instanceof Error ? err.message : 'Conversion failed.') + ' Conversion runs in your browser; large files may need more memory.');
    } finally {
      setConverting(false);
    }
  }

  function addBatchFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(event.target.files ?? []);
    const valid = incoming.filter(item => isAllowedLocalMedia(item, 256 * 1024 * 1024));
    const rejected = incoming.length - valid.length;
    if (valid.length) setBatchFailedFiles([]);
    setBatchFiles(current => [...current, ...valid].filter((item, index, all) => all.findIndex(other => other.name === item.name && other.size === item.size && other.lastModified === item.lastModified) === index).slice(0, 20));
    setError(rejected ? rejected + ' file(s) were skipped. Batch conversion accepts media files up to 256 MB each.' : '');
    event.target.value = '';
  }

  async function convertBatch() {
    if (!batchFiles.length || batchBusy || busy || converting) return;
    setBatchBusy(true);
    setBatchProgress(0);
    setError('');
    const completed: string[] = [];
    const failed: string[] = [];
    const failedFiles: File[] = [];
    let batchStart: number | undefined;
    let batchEnd: number | undefined;
    try {
      batchStart = parseTimeInput(trimStart) ?? 0;
      batchEnd = parseTimeInput(trimEnd);
      if (batchEnd !== undefined && batchEnd <= batchStart) throw new Error('Trim end must be later than trim start.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid batch trim range.');
      setBatchBusy(false);
      return;
    }
    for (let index = 0; index < batchFiles.length; index += 1) {
      const item = batchFiles[index];
      try {
        const result = await convertMedia(item, outputFormat, outputQuality, audioBitrate, value => setBatchProgress(Math.round((index + value / 100) / batchFiles.length * 100)), { compression, startSeconds: batchStart, endSeconds: batchEnd });
        const baseName = item.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 100) || 'media';
        const filename = baseName + '.' + outputFormat;
        const downloadUrl = URL.createObjectURL(result);
        const anchor = document.createElement('a');
        anchor.href = downloadUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 30000);
        completed.push(filename);
      } catch (err) {
        failedFiles.push(item);
        failed.push(item.name + ': ' + (err instanceof Error ? err.message : 'conversion failed'));
      }
    }
    setActivity(items => [...completed.map(name => ({ id: Date.now() + Math.random(), name, detail: 'Batch converted', time: new Date().toLocaleTimeString() })), ...items].slice(0, 8));
    setStatus('Batch finished: ' + completed.length + ' converted, ' + failed.length + ' failed. Files download individually.');
    if (failed.length) setError(failed.slice(0, 3).join(' | ') + (failed.length > 3 ? ' | and ' + (failed.length - 3) + ' more' : ''));
    setBatchBusy(false);
    setBatchProgress(100);
    setBatchFailedFiles(failedFiles);
    setBatchFiles(failedFiles);
  }

  async function downloadWithServer() {
    if (!platform || serverBusy) return;
    setServerBusy(true);
    setServerProgress(0);
    setError('');
    setStatus('Submitting an authorized public media download to the self-hosted backend…');
    try {
      const create = await fetch(API_BASE + '/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(serverApiKey ? { 'X-API-Key': serverApiKey } : {}) },
        body: JSON.stringify({ url: platform.originalUrl, format: serverFormat, quality: serverQuality })
      });
      const created = await create.json();
      if (!create.ok) throw new Error(created.error || 'The backend could not start this job.');
      setServerJobId(created.id);
      let completed = false;
      while (!completed) {
        await new Promise(resolve => window.setTimeout(resolve, 1200));
        const response = await fetch(API_BASE + '/api/jobs/' + encodeURIComponent(created.id), { headers: serverApiKey ? { 'X-API-Key': serverApiKey } : {} });
        const job = await response.json();
        if (!response.ok) throw new Error(job.error || 'Could not read download status.');
        if (job.total_bytes && job.downloaded_bytes) setServerProgress(Math.min(99, Math.round(job.downloaded_bytes / job.total_bytes * 100)));
        if (job.status === 'error' || job.status === 'cancelled') throw new Error(job.error || 'The download did not complete.');
        if (job.status === 'complete') {
          const fileResponse = await fetch(API_BASE + '/api/jobs/' + encodeURIComponent(created.id) + '/file', { headers: serverApiKey ? { 'X-API-Key': serverApiKey } : {} });
          if (!fileResponse.ok) throw new Error('The backend completed the job but could not return the file.');
          const blob = await fileResponse.blob();
          const objectUrl = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = objectUrl;
          anchor.download = job.filename || 'media.' + serverFormat;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
          setServerProgress(100);
          setStatus('Server download complete: ' + (job.filename || 'media'));
          setActivity(items => [{ id: Date.now(), name: job.filename || 'media', detail: formatBytes(blob.size) + ' • Server download', time: new Date().toLocaleTimeString() }, ...items].slice(0, 8));
          completed = true;
        }
      }
    } catch (err) {
      setError((err instanceof Error ? err.message : 'Server download failed.') + ' Check that the self-hosted API is running and configured.');
    } finally {
      setServerBusy(false);
      setServerJobId('');
    }
  }

  async function cancelServerDownload() {
    if (!serverJobId) return;
    try {
      await fetch(API_BASE + '/api/jobs/' + encodeURIComponent(serverJobId) + '/cancel', { method: 'POST', headers: serverApiKey ? { 'X-API-Key': serverApiKey } : {} });
      setStatus('Cancellation requested.');
    } catch {
      setError('Could not send the cancellation request to the backend.');
    }
  }

  function downloadThumbnail() {
    setError('');
    const video = document.querySelector<HTMLVideoElement>('.video-player');
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Wait for the video to load and choose a frame before exporting its thumbnail.');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Thumbnail canvas is not available in this browser.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        if (!blob) {
          setError('The thumbnail could not be generated. The source may block canvas export.');
          return;
        }
        const link = document.createElement('a');
        const baseName = (file?.name || 'media').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'media';
        const objectUrl = URL.createObjectURL(blob);
        link.href = objectUrl;
        link.download = baseName + '-thumbnail.jpg';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
        setStatus('Thumbnail exported as JPG.');
      }, 'image/jpeg', 0.92);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Thumbnail export failed. The source may not allow canvas access.');
    }
  }

  function cancelDownload() {
    abortRef.current?.abort();
  }

  function onMediaMetadata(event: React.SyntheticEvent<HTMLVideoElement | HTMLAudioElement>) {
    const element = event.currentTarget;
    const video = element instanceof HTMLVideoElement;
    setMediaInfo({
      duration: Number.isFinite(element.duration) ? element.duration : undefined,
      width: video ? element.videoWidth || undefined : undefined,
      height: video ? element.videoHeight || undefined : undefined
    });
  }

  const platform = parsed?.kind === 'platform' ? parsed : null;
  const isUnknownLink = parsed?.kind === 'direct' && parsed.mediaKind === 'unknown';

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Download size={20} /></span> All-in-One <span className="brand-light">Downloader</span></a>
        <span className="free-pill"><span /> LOCAL-FIRST</span>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><ShieldCheck size={15} /> MEDIA TOOLKIT • LOCAL PRIVACY • DIRECT MEDIA</div>
        <h1>One workspace.<br /><span>All your media.</span></h1>
        <p className="hero-copy">Preview and save direct media, inspect files, and use authorized sources. Local files stay on your device. Cloud processing will remain optional and will be enabled only after its secure backend is deployed.</p>

        <div className="download-panel" onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); const dropped = event.dataTransfer.files?.[0]; if (dropped) loadLocalFile(dropped); }}>
          <div className="tabs">
            <button className={mode === 'url' ? 'tab active' : 'tab'} onClick={() => setMode('url')}><Link2 size={16} /> Paste link</button>
            <button className={mode === 'file' ? 'tab active' : 'tab'} onClick={() => { setMode('file'); fileRef.current?.click(); }}><Upload size={16} /> Local file</button>
          </div>

          {mode === 'url' ? (
            <div className="url-row">
              <div className="url-input"><Link2 size={18} /><input value={url} onChange={event => setUrl(event.target.value)} onKeyDown={event => event.key === 'Enter' && inspectUrl()} placeholder="Paste a direct MP4, WebM, MP3 or public page URL…" aria-label="Media URL" /></div>
              <button className="primary" onClick={inspectUrl}><Play size={16} fill="currentColor" /> Inspect link</button>
            </div>
          ) : (
            <div className={'file-prompt' + (dragging ? ' dragging' : '')} onClick={() => fileRef.current?.click()}>
              <Upload size={20} />
              <span>{file ? file.name : 'Choose or drop an audio/video file here'}</span>
              <small>Audio/video files • up to 512 MB • processed locally</small>
            </div>
          )}
          <input ref={fileRef} className="hidden" type="file" accept="video/*,audio/*" onChange={chooseFile} />

          {error && <div className="message error"><AlertCircle size={16} />{error}</div>}
          {status && <div className="message"><CheckCircle2 size={16} />{status}</div>}

          {platform && (
            <div className="preview-card">
              <div className="preview-heading"><span>PLATFORM LINK</span><span className="source-tag">{platform.platform}</span></div>
              {platform.previewUrl ? (
                <iframe className="embed-frame" src={platform.previewUrl} title={platform.platform + ' preview'} referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
              ) : (
                <div className="platform-card"><p>Use the platform's official page. Embed availability depends on the post and provider.</p><a href={platform.originalUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Open {platform.platform}</a></div>
              )}
              <div className="format-selector">
                <div><label htmlFor="server-api-url">Self-hosted API URL</label><input id="server-api-url" className="compact-input" type="url" value={serverApiBase} onChange={event => setServerApiBase(event.target.value)} placeholder="https://your-api.example.com" /></div>
                <div><label htmlFor="server-api-key">Backend API key</label><input id="server-api-key" className="compact-input" type="password" autoComplete="off" value={serverApiKey} onChange={event => setServerApiKey(event.target.value)} placeholder="Enter server API key" /></div>
                <div><label htmlFor="server-format">Backend output</label><select id="server-format" value={serverFormat} onChange={event => setServerFormat(event.target.value as 'mp4' | 'mp3')}><option value="mp4">MP4 video</option><option value="mp3">MP3 audio</option></select></div>
                <div><label htmlFor="server-quality">{serverFormat === 'mp4' ? 'Maximum resolution' : 'Audio bitrate'}</label><select id="server-quality" value={serverQuality} onChange={event => setServerQuality(event.target.value)}>{(serverFormat === 'mp4' ? ['144','240','360','480','720','1080','2160'] : ['64','128','192','256','320']).map(value => <option key={value} value={value}>{serverFormat === 'mp4' ? value + 'p' : value + ' kbps'}</option>)}</select></div>
              </div>
              <div className="action-row">
                <button className="primary" onClick={downloadWithServer} disabled={serverBusy}><Download size={16} /> {serverBusy ? 'Downloading…' : 'Download with backend'}</button>
                {serverBusy && <button className="secondary" onClick={cancelServerDownload}><X size={15} /> Cancel</button>}
              </div>
              {serverBusy && <div className="progress-track"><div className="progress-fill" style={{ width: serverProgress + '%' }} /></div>}
              <p className="fine-print">Requires your self-hosted API at {API_BASE}. Use only media you own or are authorized to download. Provider restrictions and DRM are not bypassed.</p>
              <p className="fine-print">Recognition and approved preview only. No restricted stream extraction, scraping, DRM bypass, login bypass or paywall bypass.</p>
            </div>
          )}

          {isUnknownLink && (
            <div className="preview-card">
              <div className="preview-heading"><span>WEBPAGE / UNKNOWN SOURCE</span><span className="source-tag">NOT A MEDIA FILE</span></div>
              <div className="platform-card"><p>This address does not end in a recognized media extension. The app will not pretend it is a playable video.</p><a href={parsed.originalUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Open source page</a></div>
            </div>
          )}

          {mediaUrl && !platform && !isUnknownLink && (
            <div className="preview-card">
              <div className="preview-heading"><span>MEDIA PREVIEW</span><span className="source-tag">{mediaKind.toUpperCase()}</span></div>
              {mediaKind === 'audio'
                ? <audio className="media-player" controls preload="metadata" src={mediaUrl} onLoadedMetadata={onMediaMetadata} onError={() => setError('The audio could not be played. The source may be blocked or use an unsupported codec.')} />
                : <video className="video-player" controls playsInline preload="metadata" src={mediaUrl} onLoadedMetadata={onMediaMetadata} onError={() => setError('The video could not be played. The source may be blocked or use an unsupported codec.')} />}
              <div className="metadata-row">
                {file && <span><HardDrive size={13} /> {formatBytes(file.size)}</span>}
                {mediaInfo.duration !== undefined && <span><Clock size={13} /> {Math.floor(mediaInfo.duration / 60)}:{String(Math.floor(mediaInfo.duration % 60)).padStart(2, '0')}</span>}
                {mediaInfo.width && mediaInfo.height && <span><FileVideo size={13} /> {mediaInfo.width} × {mediaInfo.height}</span>}
                {file && <span><ShieldCheck size={13} /> Device only</span>}
              </div>
              <div className="format-selector">
                <div><label htmlFor="output-format">Save as</label><select id="output-format" value={outputFormat} onChange={event => setOutputFormat(event.target.value as OutputFormat)}>{mediaKind === 'video' && <><option value="mp4">MP4 video</option><option value="webm">WebM video</option><option value="gif">Animated GIF</option></>}<option value="mp3">MP3 audio</option><option value="m4a">M4A audio</option><option value="wav">WAV audio</option></select></div>
                {(outputFormat === 'mp4' || outputFormat === 'webm' || outputFormat === 'gif') && <div><label htmlFor="output-quality">Video quality</label><select id="output-quality" value={outputQuality} onChange={event => setOutputQuality(event.target.value as OutputQuality)}><option value="original">Original resolution</option><option value="144">144p</option><option value="240">240p</option><option value="360">360p</option><option value="480">480p</option><option value="720">720p</option><option value="1080">1080p</option></select></div>}
                {(outputFormat === 'mp3' || outputFormat === 'm4a') && <div><label htmlFor="audio-bitrate">Audio bitrate</label><select id="audio-bitrate" value={audioBitrate} onChange={event => setAudioBitrate(event.target.value as AudioBitrate)}><option value="64">64 kbps</option><option value="128">128 kbps</option><option value="192">192 kbps</option><option value="256">256 kbps</option><option value="320">320 kbps</option></select></div>}
                <div><label htmlFor="trim-start">Trim start (seconds or HH:MM:SS)</label><input id="trim-start" className="compact-input" value={trimStart} onChange={event => setTrimStart(event.target.value)} inputMode="decimal" placeholder="0" /></div>
                <div><label htmlFor="trim-end">Trim end (optional)</label><input id="trim-end" className="compact-input" value={trimEnd} onChange={event => setTrimEnd(event.target.value)} inputMode="decimal" placeholder="Full duration" /></div>
                {(outputFormat === 'mp4' || outputFormat === 'webm') && <div><label htmlFor="compression">Compression</label><select id="compression" value={compression} onChange={event => setCompression(event.target.value as CompressionPreset)}><option value="higher">Higher quality</option><option value="balanced">Balanced</option><option value="smaller">Smaller file</option></select></div>}
                <span className="quality-note">Actual conversion • GIF is silent • local browser processing • no upscaling. Trim and compression apply on conversion.</span>
              </div>
              <div className="action-row">
                <button className="primary" onClick={downloadMedia} disabled={busy || converting}><Download size={17} /> {busy ? 'Downloading…' : 'Download original'}</button>
                <button className="secondary" onClick={convertAndDownload} disabled={busy || converting}><LoaderCircle size={15} className={converting ? 'spin' : ''} /> {converting ? 'Converting…' : 'Convert & download'}</button>
                {mediaKind === 'video' && <button className="secondary" onClick={downloadThumbnail} disabled={busy || converting}><FileVideo size={15} /> Save current frame</button>}
                {busy && <button className="secondary" onClick={cancelDownload}><X size={15} /> Cancel</button>}
              </div>
              {busy && <div className="progress-track"><div className="progress-fill" style={{ width: progress + '%' }} /></div>}
              {converting && <div className="progress-track"><div className="progress-fill" style={{ width: conversionProgress + '%' }} /></div>}
              <p className="fine-print">Format conversion uses FFmpeg in your browser for supported source codecs. Conversion is limited to 256 MB and requires available device memory. Direct links must allow browser CORS access. Platform embeds are preview-only.</p>
            </div>
          )}

          <div className="batch-tools">
            <input ref={batchInputRef} className="hidden" type="file" accept="video/*,audio/*" multiple onChange={addBatchFiles} />
            <div className="batch-heading"><strong>Batch conversion</strong><span>{batchFiles.length}/20 files queued</span></div>
            <div className="batch-actions">
              <button className="secondary" onClick={() => batchInputRef.current?.click()} disabled={batchBusy || batchFiles.length >= 20}>Add files</button>
              <button className="secondary" onClick={() => { setBatchFiles([]); setBatchFailedFiles([]); }} disabled={!batchFiles.length || batchBusy}>Clear queue</button>
              <button className="primary" onClick={convertBatch} disabled={!batchFiles.length || batchBusy || busy || converting}>{batchBusy ? 'Processing batch…' : batchFailedFiles.length ? 'Retry failed (' + batchFiles.length + ')' : 'Convert batch'}</button>
            </div>
            {batchFiles.length > 0 && <ul className="batch-list">{batchFiles.map((item, index) => <li key={item.name + item.size + item.lastModified}>{index + 1}. {item.name} <span>{formatBytes(item.size)}</span></li>)}</ul>}
            {batchBusy && <><div className="progress-track"><div className="progress-fill" style={{ width: batchProgress + '%' }} /></div><p className="fine-print">Batch conversion is sequential. Keep this tab open until the queue finishes.</p></>}
            {batchFailedFiles.length > 0 && !batchBusy && <p className="fine-print">{batchFailedFiles.length} failed file(s) remain in the queue. Select Retry failed to run them again.</p>}
          </div>
        </div>

        <div className="supported"><span>CAPABILITIES</span>{['MP4 / WebM', 'MP3 / M4A / WAV', 'Quality selection', 'Local conversion', 'Original download', 'Approved embeds'].map(item => <span className="support-chip" key={item}>{item}</span>)}</div>
      </section>

      <section className="features">
        <div><div className="feature-icon"><Play size={19} /></div><h3>Preview and inspect</h3><p>Check browser-compatible media and view duration, dimensions and file size when available.</p></div>
        <div><div className="feature-icon"><FileVideo size={19} /></div><h3>Original downloads</h3><p>Save files when the source exposes a media stream and permits browser access.</p></div>
        <div><div className="feature-icon"><ShieldCheck size={19} /></div><h3>Privacy by default</h3><p>Local files are processed on-device in this version. No upload or account is required.</p></div>
      </section>

      <section className="privacy-panel">
        <div><Globe2 size={18} /><strong>Processing modes</strong></div>
        <p><b>Local:</b> File preview, original downloads and FFmpeg conversion run in your browser. Files are not uploaded.</p>
        <p><b>Self-hosted backend:</b> Public provider links can be processed by the optional Python API when you run it yourself. Configure VITE_API_BASE_URL for your deployment. Local-file processing remains in the browser.</p>
      </section>

      {activity.length > 0 && <section className="activity-panel"><div className="activity-heading"><h3>Recent activity</h3><button className="text-button" onClick={() => setActivity([])}>Clear history</button></div>{activity.map(item => <div className="activity-item" key={item.id}><FileAudio size={16} /><span>{item.name}<small>{item.detail} • {item.time}</small></span></div>)}</section>}

      <footer><p>Use only for media you own or are authorized to download. Not every webpage exposes a media file. Provider terms, source permissions, CORS and supported codecs apply. No DRM, login, paywall or platform restriction bypass.</p><span>ALL-IN-ONE DOWNLOADER</span></footer>
    </main>
  );
}

export default App;
