import { describe, expect, it } from 'vitest';
import { formatBytes, isAllowedLocalMedia, isAudioMediaFile, parseMediaLink, parseTimeInput, safeFilename } from './media';

describe('parseMediaLink', () => {
  it('recognizes a direct MP4 link', () => {
    expect(parseMediaLink('https://cdn.example.com/movie.mp4')).toMatchObject({ kind: 'direct', mediaKind: 'video', extension: 'mp4' });
  });
  it('recognizes audio links independent of query strings', () => {
    expect(parseMediaLink('https://cdn.example.com/audio.mp3?token=abc')).toMatchObject({ kind: 'direct', mediaKind: 'audio', extension: 'mp3' });
  });
  it('recognizes valid YouTube watch and short links', () => {
    expect(parseMediaLink('https://www.youtube.com/watch?v=abcdefghijk')).toMatchObject({ kind: 'platform', platform: 'YouTube', previewUrl: 'https://www.youtube-nocookie.com/embed/abcdefghijk' });
    expect(parseMediaLink('https://youtu.be/abcdefghijk')).toMatchObject({ kind: 'platform', platform: 'YouTube' });
  });
  it('rejects malformed YouTube IDs', () => {
    expect(() => parseMediaLink('https://youtube.com/watch?v=bad')).toThrow(/valid video ID/i);
  });
  it('recognizes platform domains without accepting lookalike suffixes', () => {
    expect(parseMediaLink('https://www.instagram.com/p/abc/')).toMatchObject({ kind: 'platform', platform: 'Instagram' });
    expect(parseMediaLink('https://instagram.com.attacker.example/file.mp4')).toMatchObject({ kind: 'direct' });
  });
  it('rejects private network and local host URLs', () => {
    expect(() => parseMediaLink('http://127.0.0.1/video.mp4')).toThrow(/public website/i);
    expect(() => parseMediaLink('http://192.168.1.10/video.mp4')).toThrow(/public website/i);
    expect(() => parseMediaLink('http://printer.local/video.mp4')).toThrow(/public website/i);
    expect(() => parseMediaLink('http://[::1]/video.mp4')).toThrow(/public website/i);
    expect(() => parseMediaLink('http://[::ffff:127.0.0.1]/video.mp4')).toThrow(/public website/i);
  });
  it('rejects invalid protocols and credential-bearing URLs', () => {
    expect(() => parseMediaLink('javascript:alert(1)')).toThrow(/HTTP and HTTPS/i);
    expect(() => parseMediaLink('https://user:pass@example.com/a.mp4')).toThrow(/usernames or passwords/i);
  });
  it('marks unknown webpage URLs as unknown instead of video', () => {
    expect(parseMediaLink('https://example.com/article')).toMatchObject({ kind: 'direct', mediaKind: 'unknown' });
  });
});

describe('safeFilename', () => {
  it('decodes and sanitizes file names', () => {
    expect(safeFilename('https://example.com/my%20video.mp4', 'media')).toBe('my video.mp4');
    expect(safeFilename('https://example.com/%E0%A4%A', 'media')).toBe('media');
  });
});

describe('formatBytes and local files', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
  });
  it('detects audio files by MIME type or extension when MIME is missing', () => {
    expect(isAudioMediaFile({ name: 'track.mp3', type: '' })).toBe(true);
    expect(isAudioMediaFile({ name: 'track.wav', type: 'application/octet-stream' })).toBe(true);
    expect(isAudioMediaFile({ name: 'clip.mp4', type: '' })).toBe(false);
    expect(isAudioMediaFile({ name: 'unknown.bin', type: 'audio/mpeg' })).toBe(true);
  });
  it('accepts supported audio/video files within the limit', () => {
    const video = { size: 1024, type: 'video/mp4' } as File;
    const invalid = { size: 0, type: 'video/mp4' } as File;
    const oversized = { size: 2048, type: 'audio/mpeg' } as File;
    const extensionOnly = { size: 1024, type: '', name: 'clip.mp4' } as File;
    expect(isAllowedLocalMedia(video, 1500)).toBe(true);
    expect(isAllowedLocalMedia(invalid, 1500)).toBe(false);
    expect(isAllowedLocalMedia(oversized, 1500)).toBe(false);
    expect(isAllowedLocalMedia(extensionOnly, 1500)).toBe(true);
  });
});

describe('parseTimeInput', () => {
  it('parses seconds, MM:SS and HH:MM:SS', () => {
    expect(parseTimeInput('12.5')).toBe(12.5);
    expect(parseTimeInput('02:03')).toBe(123);
    expect(parseTimeInput('01:02:03')).toBe(3723);
    expect(parseTimeInput('')).toBeUndefined();
  });
  it('rejects malformed and out-of-range time components', () => {
    expect(() => parseTimeInput('1:60')).toThrow(/less than 60/i);
    expect(() => parseTimeInput('1:2:60')).toThrow(/less than 60/i);
    expect(() => parseTimeInput('1:2:3:4')).toThrow();
    expect(() => parseTimeInput('-1')).toThrow();
  });
});
