export type SupportedPlatform =
  | 'YouTube'
  | 'Instagram'
  | 'Facebook'
  | 'TikTok'
  | 'X'
  | 'Vimeo'
  | 'Dailymotion';

export type ParsedMediaLink =
  | { kind: 'platform'; platform: SupportedPlatform; originalUrl: string; previewUrl?: string }
  | { kind: 'direct'; originalUrl: string; extension: string; mediaKind: 'audio' | 'video' | 'unknown' };

const audioExtensions = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus']);
const videoExtensions = new Set(['mp4', 'm4v', 'webm', 'mov', 'mkv', 'ogv', 'avi', 'mpeg', 'mpg']);

export function isAudioMediaFile(file: Pick<File, 'name' | 'type'>): boolean {
  if (file.type.startsWith('audio/')) return true;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return audioExtensions.has(extension);
}

function isHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

function youtubeId(url: URL, host: string): string | null {
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] ?? '';
  else if (url.pathname === '/watch') id = url.searchParams.get('v') ?? '';
  else {
    const parts = url.pathname.split('/').filter(Boolean);
    if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) id = parts[1] ?? '';
  }
  return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
}

export function parseMediaLink(raw: string): ParsedMediaLink {
  const value = raw.trim();
  if (!value || value.length > 4096) throw new Error('Enter a link between 1 and 4096 characters.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a complete URL, including https://.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only public HTTP and HTTPS links are supported.');
  if (url.username || url.password) throw new Error('Links containing embedded usernames or passwords are not accepted.');
  if (!url.hostname || url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local') || isPrivateNetworkHost(url.hostname)) {
    throw new Error('A public website address is required.');
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  let platform: SupportedPlatform | null = null;
  let previewUrl: string | undefined;

  if (host === 'youtu.be' || isHost(host, 'youtube.com')) {
    const id = youtubeId(url, host);
    if (!id) throw new Error('This YouTube URL does not contain a valid video ID.');
    platform = 'YouTube';
    previewUrl = 'https://www.youtube-nocookie.com/embed/' + id;
  } else if (isHost(host, 'instagram.com')) platform = 'Instagram';
  else if (isHost(host, 'tiktok.com')) platform = 'TikTok';
  else if (isHost(host, 'facebook.com') || host === 'fb.watch') platform = 'Facebook';
  else if (host === 'x.com' || host === 'twitter.com' || isHost(host, 'x.com')) platform = 'X';
  else if (host === 'vimeo.com' || isHost(host, 'vimeo.com')) platform = 'Vimeo';
  else if (host === 'dailymotion.com' || host === 'dai.ly' || isHost(host, 'dailymotion.com')) platform = 'Dailymotion';

  if (platform) return { kind: 'platform', platform, originalUrl: url.href, previewUrl };

  const extension = url.pathname.split('/').pop()?.split('.').pop()?.toLowerCase() ?? '';
  const mediaKind = audioExtensions.has(extension) ? 'audio' : videoExtensions.has(extension) ? 'video' : 'unknown';
  return { kind: 'direct', originalUrl: url.href, extension, mediaKind };
}

export function safeFilename(url: string, fallback: string): string {
  try {
    const pathname = new URL(url).pathname;
    const segment = pathname.split('/').filter(Boolean).pop() ?? '';
    const decoded = decodeURIComponent(segment);
    const cleaned = decoded.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned.slice(0, 180) : fallback;
  } catch {
    return fallback;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return value.toFixed(value >= 100 ? 0 : 1) + ' ' + units[unit];
}

function isPrivateNetworkHost(host: string): boolean {
  const value = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (value === '::' || value === '::1' || value.startsWith('::ffff:') || value.startsWith('0:0:0:0:0:ffff:') || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:')) return true;
  const parts = value.split('.');
  if (parts.length !== 4 || !parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export function isAllowedLocalMedia(file: File, maxBytes = 512 * 1024 * 1024): boolean {
  if (file.size <= 0 || file.size > maxBytes) return false;
  if (file.type.startsWith('audio/') || file.type.startsWith('video/')) return true;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return audioExtensions.has(extension) || videoExtensions.has(extension);
}

/** Parse seconds, MM:SS, or HH:MM:SS into a finite non-negative time. */
export function parseTimeInput(raw: string): number | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  const parts = value.split(':');
  if (parts.length > 3 || parts.some(part => !/^\d+(?:\.\d+)?$/.test(part))) throw new Error('Time must use seconds, MM:SS, or HH:MM:SS.');
  if (parts.length > 1 && parts.slice(1).some(part => Number(part) >= 60)) throw new Error('Minutes and seconds after the first field must be less than 60.');
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Time must be a finite non-negative value.');
  return seconds;
}
