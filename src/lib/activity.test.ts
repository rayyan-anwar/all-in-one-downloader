import { describe, expect, it } from 'vitest';
import { loadActivity, saveActivity, type Activity } from './activity';

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    values
  };
}

describe('local activity history', () => {
  it('loads valid entries and limits the history to eight items', () => {
    const items: Activity[] = Array.from({ length: 10 }, (_, id) => ({
      id,
      name: 'file-' + id + '.mp4',
      detail: '1 MB • Downloaded',
      time: '10:00'
    }));
    const storage = createStorage({ 'all-in-one-downloader:recent-activity': JSON.stringify(items) });
    expect(loadActivity(storage)).toHaveLength(8);
    expect(loadActivity(storage)[0].name).toBe('file-0.mp4');
  });

  it('ignores corrupt or invalid stored data', () => {
    expect(loadActivity(createStorage({ 'all-in-one-downloader:recent-activity': '{bad json' }))).toEqual([]);
    expect(loadActivity(createStorage({ 'all-in-one-downloader:recent-activity': JSON.stringify([{ name: 'bad' }]) }))).toEqual([]);
  });

  it('saves entries and removes the key when history is cleared', () => {
    const storage = createStorage();
    const item: Activity = { id: 1, name: 'clip.mp4', detail: '2 MB • Converted', time: '11:00' };
    saveActivity([item], storage);
    expect(loadActivity(storage)).toEqual([item]);
    saveActivity([], storage);
    expect(loadActivity(storage)).toEqual([]);
  });

  it('does not throw when browser storage is unavailable', () => {
    expect(() => saveActivity([{ id: 1, name: 'x', detail: 'x', time: 'x' }], null)).not.toThrow();
    expect(loadActivity(null)).toEqual([]);
  });
});
