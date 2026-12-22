import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

export type OutputFormat = 'mp4' | 'webm' | 'mp3' | 'm4a' | 'wav' | 'gif';
export type OutputQuality = 'original' | '144' | '240' | '360' | '480' | '720' | '1080';
export type AudioBitrate = '64' | '128' | '192' | '256' | '320';
export type CompressionPreset = 'balanced' | 'smaller' | 'higher';
export type TrimOptions = { startSeconds?: number; endSeconds?: number; compression?: CompressionPreset };

let ffmpegInstance: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;
let progressHandler: ((value: number) => void) | null = null;
let conversionTail: Promise<void> = Promise.resolve();
let conversionId = 0;

const MIME_EXTENSIONS: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'audio/opus': 'opus'
};

export function getInputExtension(input: Pick<File, 'name' | 'type'>): string {
  const candidate = input.name.split('.').pop()?.toLowerCase() ?? '';
  if (/^[a-z0-9]{1,8}$/.test(candidate) && input.name.includes('.')) return candidate;
  return MIME_EXTENSIONS[input.type.toLowerCase().split(';')[0]] ?? 'bin';
}

export function outputMime(format: OutputFormat): string {
  return {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    gif: 'image/gif'
  }[format];
}

export function buildConversionArgs(
  inputName: string,
  outputName: string,
  format: OutputFormat,
  quality: OutputQuality,
  audioBitrate: AudioBitrate,
  options: TrimOptions = {}
): string[] {
  const start = options.startSeconds ?? 0;
  const end = options.endSeconds;
  if (!Number.isFinite(start) || start < 0) throw new Error('Trim start must be a valid non-negative time.');
  if (end !== undefined && (!Number.isFinite(end) || end <= start)) throw new Error('Trim end must be later than trim start.');
  const args = ['-y'];
  if (start > 0) args.push('-ss', String(start));
  args.push('-i', inputName);
  if (end !== undefined) args.push('-t', String(end - start));
  const crf = options.compression === 'smaller' ? '30' : options.compression === 'higher' ? '19' : '23';

  if (format === 'mp3') args.push('-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', audioBitrate + 'k');
  if (format === 'm4a') args.push('-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', audioBitrate + 'k', '-f', 'ipod');
  if (format === 'wav') args.push('-map', '0:a:0', '-vn', '-c:a', 'pcm_s16le');
  if (format === 'mp4') {
    args.push('-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', crf, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', audioBitrate + 'k', '-movflags', '+faststart');
  }
  if (format === 'gif') {
    args.push('-map', '0:v:0', '-an', '-vf', quality === 'original' ? 'fps=12,scale=min(480\\,iw):-1:flags=lanczos' : 'fps=12,scale=-2:min(ih\\,' + quality + '):flags=lanczos', '-loop', '0');
  }
  if (format === 'webm') {
    args.push('-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-crf', options.compression === 'smaller' ? '38' : options.compression === 'higher' ? '26' : '32', '-b:v', '0', '-c:a', 'libopus', '-b:a', audioBitrate + 'k');
  }
  if ((format === 'mp4' || format === 'webm') && quality !== 'original') {
    args.push('-vf', 'scale=-2:min(ih\\,' + quality + ')');
  }
  args.push(outputName);
  return args;
}

async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance) return ffmpegInstance;
  if (loading) return loading;
  loading = (async () => {
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress }) => {
      progressHandler?.(Math.max(0, Math.min(99, Math.round(progress * 100))));
    });
    const base = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';
    await ffmpeg.load({
      coreURL: await toBlobURL(base + '/ffmpeg-core.js', 'text/javascript'),
      wasmURL: await toBlobURL(base + '/ffmpeg-core.wasm', 'application/wasm')
    });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();
  try {
    return await loading;
  } catch (error) {
    loading = null;
    throw error;
  }
}

async function performConversion(
  input: File,
  format: OutputFormat,
  quality: OutputQuality,
  audioBitrate: AudioBitrate,
  onProgress: (value: number) => void,
  options: TrimOptions = {}
): Promise<Blob> {
  if (input.size <= 0 || input.size > 256 * 1024 * 1024) {
    throw new Error('For browser conversion, choose a media file larger than 0 bytes and no larger than 256 MB.');
  }

  const id = ++conversionId;
  const extension = getInputExtension(input);
  const inputName = 'source-' + id + '.' + extension;
  const outputName = 'converted-' + id + '.' + format;
  const ffmpeg = await getFFmpeg();
  progressHandler = onProgress;
  onProgress(1);

  try {
    await ffmpeg.writeFile(inputName, new Uint8Array(await input.arrayBuffer()));
    const exitCode = await ffmpeg.exec(buildConversionArgs(inputName, outputName, format, quality, audioBitrate, options));
    if (exitCode !== 0) throw new Error('The selected conversion could not be completed. Check that the source contains the required audio or video stream.');
    const data = await ffmpeg.readFile(outputName);
    if (typeof data === 'string') throw new Error('The conversion engine returned an invalid output file.');
    const output = new Uint8Array(data);
    if (!output.byteLength) throw new Error('The conversion produced an empty file. The source codec may not be supported.');
    onProgress(100);
    return new Blob([output], { type: outputMime(format) });
  } finally {
    progressHandler = null;
    await ffmpeg.deleteFile(inputName).catch(() => undefined);
    await ffmpeg.deleteFile(outputName).catch(() => undefined);
  }
}

export function convertMedia(
  input: File,
  format: OutputFormat,
  quality: OutputQuality,
  audioBitrate: AudioBitrate,
  onProgress: (value: number) => void,
  options: TrimOptions = {}
): Promise<Blob> {
  const conversion = conversionTail.then(() => performConversion(input, format, quality, audioBitrate, onProgress, options));
  conversionTail = conversion.then(() => undefined, () => undefined);
  return conversion;
}
