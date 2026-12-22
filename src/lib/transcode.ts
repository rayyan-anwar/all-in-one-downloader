import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

export type OutputFormat = 'mp4' | 'webm' | 'mp3' | 'm4a' | 'wav';
export type OutputQuality = 'original' | '144' | '240' | '360' | '480' | '720' | '1080';
export type AudioBitrate = '64' | '128' | '192' | '256' | '320';

let ffmpegInstance: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;
let progressHandler: ((value: number) => void) | null = null;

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

function outputMime(format: OutputFormat): string {
  return {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav'
  }[format];
}

export async function convertMedia(
  input: File,
  format: OutputFormat,
  quality: OutputQuality,
  audioBitrate: AudioBitrate,
  onProgress: (value: number) => void
): Promise<Blob> {
  if (input.size <= 0 || input.size > 256 * 1024 * 1024) {
    throw new Error('For browser conversion, choose a media file smaller than 256 MB.');
  }
  const inputExtension = input.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const outputName = 'converted.' + format;
  const ffmpeg = await getFFmpeg();
  progressHandler = onProgress;
  onProgress(1);
  try {
    await ffmpeg.writeFile('source.' + inputExtension, new Uint8Array(await input.arrayBuffer()));
    const args = ['-i', 'source.' + inputExtension, '-y'];

    if (format === 'mp3') args.push('-vn', '-c:a', 'libmp3lame', '-b:a', audioBitrate + 'k');
    if (format === 'm4a') args.push('-vn', '-c:a', 'aac', '-b:a', audioBitrate + 'k', '-f', 'ipod');
    if (format === 'wav') args.push('-vn', '-c:a', 'pcm_s16le');
    if (format === 'mp4') {
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', audioBitrate + 'k', '-movflags', '+faststart');
    }
    if (format === 'webm') {
      args.push('-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-crf', '32', '-b:v', '0', '-c:a', 'libopus', '-b:a', audioBitrate + 'k');
    }
    if ((format === 'mp4' || format === 'webm') && quality !== 'original') {
      args.push('-vf', 'scale=-2:min(ih\\,' + quality + ')');
    }
    args.push(outputName);
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) throw new Error('The selected conversion could not be completed. Try another output format or a smaller source file.');
    const data = await ffmpeg.readFile(outputName);
    if (typeof data === 'string') throw new Error('The conversion engine returned an invalid output file.');
    const output = new Uint8Array(data);
    if (!output.byteLength) throw new Error('The conversion produced an empty file. The source codec may not be supported.');
    onProgress(100);
    return new Blob([output.buffer], { type: outputMime(format) });
  } finally {
    progressHandler = null;
    await ffmpeg.deleteFile('source.' + inputExtension).catch(() => undefined);
    await ffmpeg.deleteFile(outputName).catch(() => undefined);
  }
}
