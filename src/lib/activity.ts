export type Activity = {
  id: number;
  name: string;
  detail: string;
  time: string;
};

const STORAGE_KEY = 'all-in-one-downloader:recent-activity';
const MAX_ITEMS = 8;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadActivity(storage: StorageLike | null = browserStorage()): Activity[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Activity =>
        item !== null &&
        typeof item === 'object' &&
        Number.isSafeInteger(item.id) &&
        typeof item.name === 'string' &&
        typeof item.detail === 'string' &&
        typeof item.time === 'string'
      )
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

export function saveActivity(items: Activity[], storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    if (items.length === 0) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // Storage can be disabled or full; downloads must continue to work.
  }
}
