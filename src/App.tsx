import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, Link2, Play, FileVideo, Music2, ShieldCheck,
  AlertCircle, Upload, ExternalLink, CheckCircle2
} from 'lucide-react';

type Platform = { name: string; previewUrl?: string; originalUrl: string };

function getPlatform(raw: string): Platform | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com') {
      const id = host === 'youtu.be'
        ? url.pathname.split('/').filter(Boolean)[0]
        : url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).pop();
      return id ? {
        name: 'YouTube',
        previewUrl: 'https://www.youtube-nocookie.com/embed/' + id,
        originalUrl: raw
      } : null;
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return { name: 'TikTok', originalUrl: raw };
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return { name: 'Instagram', originalUrl: raw };
    if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch') return { name: 'Facebook', originalUrl: raw };
    if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.x.com')) return { name: 'X', originalUrl: raw };
    if (host === 'vimeo.com' || host === 'player.vimeo.com') return { name: 'Vimeo', originalUrl: raw };
    if (host === 'dailymotion.com' || host === 'dai.ly') return { name: 'Dailymotion', originalUrl: raw };
  } catch {
    return null;
  }
  return null;
}

function getExtension(raw: string) {
  try {
    return new URL(raw).pathname.split('.').pop()?.toLowerCase() || '';
  } catch {
    return '';
  }
}

function App() {
  const [url, setUrl] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaKind, setMediaKind] = useState<'video' | 'audio'>('video');
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'url' | 'file'>('url');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const isAudio = useMemo(() => mediaKind === 'audio', [mediaKind]);

  useEffect(() => () => {
    if (mediaUrl.startsWith('blob:')) URL.revokeObjectURL(mediaUrl);
  }, [mediaUrl]);

  function inspectUrl() {
    setError('');
    setStatus('');
    setFile(null);
    setPlatform(null);
    setMediaUrl('');
    const value = url.trim();
    if (!value) {
      setError('Paste a link first.');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(value);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('protocol');
    } catch {
      setError('Enter a valid public http:// or https:// link.');
      return;
    }
    const detected = getPlatform(value);
    if (detected) {
      setPlatform(detected);
      setStatus(detected.name + ' link detected. Preview is provided by the platform where an embed is available.');
      return;
    }
    const ext = getExtension(value);
    setMediaKind(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext) ? 'audio' : 'video');
    setMediaUrl(value);
    setStatus('Direct link loaded. Playback and download depend on the source exposing a browser-compatible media file.');
  }

  function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setUrl('');
    setPlatform(null);
    setMediaKind(selected.type.startsWith('audio/') ? 'audio' : 'video');
    setMediaUrl(URL.createObjectURL(selected));
    setError('');
    setStatus('Local file ready for preview and original-file download.');
  }

  async function downloadMedia() {
    if (!mediaUrl) return;
    setBusy(true);
    setError('');
    const filename = file?.name || decodeURIComponent(new URL(mediaUrl).pathname.split('/').pop() || (isAudio ? 'audio-file' : 'video-file'));
    try {
      if (mediaUrl.startsWith('blob:')) {
        const a = document.createElement('a');
        a.href = mediaUrl;
        a.download = filename;
        a.click();
        setStatus('Download started.');
      } else {
        const response = await fetch(mediaUrl, { mode: 'cors' });
        if (!response.ok) throw new Error('The host returned ' + response.status);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
        setStatus('Download started.');
      }
    } catch {
      setError('This host blocks browser downloads or cross-origin access. Open the source link and use its official download option if available.');
      window.open(mediaUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Download size={20} /></span> OpenMedia <span className="brand-light">Downloader</span></a>
        <span className="free-pill"><span /> FREE TO USE</span>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><ShieldCheck size={15} /> FREE • DIRECT PREVIEW • MP4 / MP3</div>
        <h1>Save media.<br /><span>Your way.</span></h1>
        <p className="hero-copy">Preview and download direct video or audio files, or open supported public platform links. Use media you own or have permission to save.</p>

        <div className="download-panel">
          <div className="tabs">
            <button className={mode === 'url' ? 'tab active' : 'tab'} onClick={() => setMode('url')}><Link2 size={16} /> Paste link</button>
            <button className={mode === 'file' ? 'tab active' : 'tab'} onClick={() => { setMode('file'); fileRef.current?.click(); }}><Upload size={16} /> Local file</button>
          </div>

          {mode === 'url' ? (
            <div className="url-row">
              <div className="url-input"><Link2 size={18} /><input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && inspectUrl()} placeholder="Paste a direct MP4, WebM, MP3 or public post URL…" aria-label="Media URL" /></div>
              <button className="primary" onClick={inspectUrl}><Play size={16} fill="currentColor" /> Preview</button>
            </div>
          ) : (
            <div className="file-prompt" onClick={() => fileRef.current?.click()}>
              <Upload size={20} />
              <span>{file ? file.name : 'Choose a video or audio file from your device'}</span>
              <small>MP4, WebM, MOV, MP3, WAV, M4A and more</small>
            </div>
          )}
          <input ref={fileRef} className="hidden" type="file" accept="video/*,audio/*,.mp3,.mp4,.webm,.mov,.m4a,.wav" onChange={chooseFile} />

          {error && <div className="message error"><AlertCircle size={16} />{error}</div>}
          {status && <div className="message"><CheckCircle2 size={16} />{status}</div>}

          {platform && (
            <div className="preview-card">
              <div className="preview-heading"><span>PLATFORM PREVIEW</span><span className="source-tag">{platform.name}</span></div>
              {platform.previewUrl ? (
                <iframe className="embed-frame" src={platform.previewUrl} title={platform.name + ' preview'} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
              ) : (
                <div className="platform-card">
                  <p>Open this post in the platform's official player. Embedded playback availability varies by post and platform.</p>
                  <a href={platform.originalUrl} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open {platform.name}</a>
                </div>
              )}
              <p className="fine-print">This link is recognized for preview/navigation only. The app does not extract restricted platform streams or bypass login, DRM, paywalls or download controls.</p>
            </div>
          )}

          {mediaUrl && !platform && (
            <div className="preview-card">
              <div className="preview-heading"><span>MEDIA PREVIEW</span><span className="source-tag">{isAudio ? 'AUDIO' : 'VIDEO'}</span></div>
              {isAudio ? <audio className="media-player" controls src={mediaUrl} /> : <video className="video-player" controls playsInline src={mediaUrl} />}
              <div className="action-row">
                <button className="primary" onClick={downloadMedia} disabled={busy}><Download size={17} /> {busy ? 'Preparing…' : 'Download original'}</button>
                <span className="format-hint">{file ? 'Local file • original format' : 'Direct source • original format'}</span>
              </div>
              <p className="fine-print">The app saves the source file; it does not invent missing resolutions or convert video to MP3. If the source blocks browser access, use its official download route.</p>
            </div>
          )}
        </div>

        <div className="supported"><span>LINK TYPES</span>{['MP4 / WebM', 'MP3 / WAV', 'YouTube preview', 'Instagram', 'Facebook', 'TikTok', 'X', 'Vimeo', 'Dailymotion'].map(item => <span className="support-chip" key={item}>{item}</span>)}</div>
      </section>

      <section className="features">
        <div><div className="feature-icon"><Play size={19} /></div><h3>Direct preview</h3><p>Preview browser-compatible video and audio links before saving.</p></div>
        <div><div className="feature-icon"><FileVideo size={19} /></div><h3>Original video</h3><p>Download MP4, WebM and other media files when the source permits access.</p></div>
        <div><div className="feature-icon"><Music2 size={19} /></div><h3>Original audio</h3><p>Preview and save MP3 and other browser-supported audio files.</p></div>
      </section>
      <footer><p>Use only for media you own or have permission to download. Not every webpage exposes a media file. Resolution and format depend on the source. No DRM, paywall, login or platform restriction bypass.</p><span>OPENMEDIA • FREE WEB TOOL</span></footer>
    </main>
  );
}

export default App;
