import { describe, expect, it } from 'vitest';
import { buildConversionArgs, getInputExtension, outputMime } from './transcode';

describe('getInputExtension', () => {
  it('uses a safe filename extension when present', () => {
    expect(getInputExtension({ name: 'clip.MP4', type: 'application/octet-stream' })).toBe('mp4');
  });

  it('falls back to MIME type when the file has no extension', () => {
    expect(getInputExtension({ name: 'voice-note', type: 'audio/mpeg' })).toBe('mp3');
    expect(getInputExtension({ name: 'camera-export', type: 'video/quicktime' })).toBe('mov');
  });

  it('uses bin only when neither extension nor MIME mapping is available', () => {
    expect(getInputExtension({ name: 'unknown', type: 'application/octet-stream' })).toBe('bin');
  });
});

describe('buildConversionArgs', () => {
  it('adds trim seek and duration arguments and rejects invalid ranges', () => {
    const args = buildConversionArgs('source.mp4', 'clip.mp4', 'mp4', 'original', '192', { startSeconds: 5, endSeconds: 12 });
    expect(args.slice(0, 6)).toEqual(['-y', '-ss', '5', '-i', 'source.mp4', '-t']);
    expect(args).toContain('7');
    expect(() => buildConversionArgs('source.mp4', 'clip.mp4', 'mp4', 'original', '192', { startSeconds: 10, endSeconds: 5 })).toThrow();
  });

  it('applies smaller-file and higher-quality compression profiles', () => {
    expect(buildConversionArgs('a.mp4', 'b.mp4', 'mp4', 'original', '192', { compression: 'smaller' })).toContain('30');
    expect(buildConversionArgs('a.mp4', 'b.mp4', 'mp4', 'original', '192', { compression: 'higher' })).toContain('19');
  });

  it('maps audio explicitly for MP3 and applies the selected bitrate', () => {
    const args = buildConversionArgs('source.mp4', 'result.mp3', 'mp3', 'original', '320');
    expect(args).toContain('0:a:0');
    expect(args).toContain('libmp3lame');
    expect(args).toContain('320k');
    expect(args.at(-1)).toBe('result.mp3');
  });

  it('creates broadly compatible MP4 output without upscaling', () => {
    const args = buildConversionArgs('source.mov', 'result.mp4', 'mp4', '720', '192');
    expect(args).toContain('libx264');
    expect(args).toContain('yuv420p');
    expect(args).toContain('+faststart');
    expect(args.join(' ')).toContain('scale=-2:min(ih\\,720)');
  });


  it('builds a silent looping GIF conversion profile', () => {
    const args = buildConversionArgs('source.mp4', 'result.gif', 'gif', '480', '128');
    expect(args).toContain('0:v:0');
    expect(args).toContain('-an');
    expect(args).toContain('-loop');
    expect(args.at(-1)).toBe('result.gif');
  });

  it('does not add a scale filter for original resolution', () => {
    const args = buildConversionArgs('source.mp4', 'result.webm', 'webm', 'original', '128');
    expect(args).not.toContain('-vf');
    expect(args).toContain('libvpx');
    expect(args).toContain('libopus');
  });

  it('uses optional audio/video maps for container conversion', () => {
    const args = buildConversionArgs('source.mp4', 'result.mp4', 'mp4', 'original', '192');
    expect(args).toContain('0:v:0?');
    expect(args).toContain('0:a:0?');
  });
});

describe('outputMime', () => {
  it.each([
    ['mp4', 'video/mp4'],
    ['webm', 'video/webm'],
    ['mp3', 'audio/mpeg'],
    ['m4a', 'audio/mp4'],
    ['wav', 'audio/wav'],
    ['gif', 'image/gif']
  ] as const)('returns the correct MIME type for %s', (format, mime) => {
    expect(outputMime(format)).toBe(mime);
  });
});
