import { describe, expect, it } from 'vitest';
import {
  MAX_RECENT_SEARCHES,
  RECENT_SEARCHES_LIMIT_STORAGE_KEY,
  RECENT_SEARCHES_STORAGE_KEY,
  clampRecentSearchLimit,
  normalizeRecentSearches,
  readRecentSearchLimit,
  readRecentSearches,
  recordRecentSearch,
  removeRecentSearch,
  resolveRecentSearchEntries,
  writeRecentSearchLimit,
  writeRecentSearches,
  type StorageLike,
} from './recent-searches';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('recent searches', () => {
  it('records most recent first, de-duplicates case-insensitively and caps the list', () => {
    let list: string[] = [];
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) list = recordRecentSearch(list, name);
    expect(list).toEqual(['f', 'e', 'd', 'c', 'b']);
    expect(recordRecentSearch(list, ' C ')).toEqual(['C', 'f', 'e', 'd', 'b']);
    expect(recordRecentSearch(list, '   ')).toEqual(list);
  });

  it('normalizes junk input', () => {
    expect(normalizeRecentSearches(['x', 1, null, ' ', 'X', 'y'], 5)).toEqual(['x', 'y']);
    expect(normalizeRecentSearches(['x'], 0)).toEqual([]);
  });

  it('removes entries regardless of case', () => {
    expect(removeRecentSearch(['Alpha', 'beta'], 'ALPHA')).toEqual(['beta']);
    expect(removeRecentSearch(['Alpha'], ' ')).toEqual(['Alpha']);
  });

  it('round-trips through storage and clears the key when empty', () => {
    const storage = memoryStorage();
    writeRecentSearches(storage, ['one', 'two']);
    expect(readRecentSearches(storage)).toEqual(['one', 'two']);
    writeRecentSearches(storage, []);
    expect(RECENT_SEARCHES_STORAGE_KEY in storage.data).toBe(false);
  });

  it('survives corrupt values and blocked storage', () => {
    expect(readRecentSearches(memoryStorage({ [RECENT_SEARCHES_STORAGE_KEY]: '{oops' }))).toEqual(
      [],
    );
    expect(readRecentSearches(memoryStorage({ [RECENT_SEARCHES_STORAGE_KEY]: '"str"' }))).toEqual(
      [],
    );
    expect(readRecentSearches(throwing)).toEqual([]);
    expect(writeRecentSearches(throwing, ['a'])).toEqual(['a']);
    expect(readRecentSearches(null)).toEqual([]);
  });

  it('clamps and persists the history limit', () => {
    expect(clampRecentSearchLimit(0)).toBe(1);
    expect(clampRecentSearchLimit(99)).toBe(20);
    expect(clampRecentSearchLimit('7')).toBe(7);
    expect(clampRecentSearchLimit('nope')).toBe(MAX_RECENT_SEARCHES);
    const storage = memoryStorage();
    expect(writeRecentSearchLimit(storage, 8.9)).toBe(8);
    expect(storage.data[RECENT_SEARCHES_LIMIT_STORAGE_KEY]).toBe('8');
    expect(readRecentSearchLimit(storage)).toBe(8);
    expect(readRecentSearchLimit(throwing)).toBe(MAX_RECENT_SEARCHES);
  });

  it('resolves stored names to live targets by title or id, skipping stale ones', () => {
    const targets = [
      { id: 'component:button', title: 'Button' },
      { id: 'component:card', title: 'Card' },
    ];
    expect(
      resolveRecentSearchEntries(['component:card', 'gone', 'button', 'Card'], targets),
    ).toEqual([targets[1], targets[0]]);
    expect(resolveRecentSearchEntries(['button', 'card'], targets, 1)).toEqual([targets[0]]);
  });
});
