/**
 * Recent searches for the ⌘K dialog: a small MRU list of entry titles in localStorage. Every
 * function is pure or takes the storage explicitly, so it is safe on the server and in tests.
 */

export const RECENT_SEARCHES_STORAGE_KEY = 'finapp-ui.recent-searches.v1';
export const RECENT_SEARCHES_LIMIT_STORAGE_KEY = 'finapp-ui.recent-searches-limit.v1';
export const MAX_RECENT_SEARCHES = 5;
export const MIN_RECENT_SEARCHES = 1;
export const MAX_CONFIGURABLE_RECENT_SEARCHES = 20;
export const RECENT_SEARCH_LIMIT_PRESETS = [3, 5, 8, 10] as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Clamps a history limit to an integer in [1, 20]. */
export function clampRecentSearchLimit(
  value: unknown,
  fallback: number = MAX_RECENT_SEARCHES,
): number {
  const clamp = (n: number) =>
    Math.min(MAX_CONFIGURABLE_RECENT_SEARCHES, Math.max(MIN_RECENT_SEARCHES, Math.floor(n)));
  const safeFallback =
    typeof fallback === 'number' && Number.isFinite(fallback)
      ? clamp(fallback)
      : MAX_RECENT_SEARCHES;
  const numeric = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return safeFallback;
  return clamp(numeric);
}

export function readRecentSearchLimit(
  storage: StorageLike | null | undefined,
  fallback: number = MAX_RECENT_SEARCHES,
): number {
  const safeFallback = clampRecentSearchLimit(fallback);
  if (!storage) return safeFallback;
  try {
    const raw = storage.getItem(RECENT_SEARCHES_LIMIT_STORAGE_KEY);
    return raw ? clampRecentSearchLimit(Number(raw), safeFallback) : safeFallback;
  } catch {
    return safeFallback;
  }
}

export function writeRecentSearchLimit(
  storage: StorageLike | null | undefined,
  limit: number,
): number {
  const clamped = clampRecentSearchLimit(limit);
  try {
    storage?.setItem(RECENT_SEARCHES_LIMIT_STORAGE_KEY, String(clamped));
  } catch {
    // Storage can be full or blocked; the in-memory limit still applies.
  }
  return clamped;
}

/** Trims, drops blanks and case-insensitive duplicates (first wins) and caps the list. */
export function normalizeRecentSearches(
  names: readonly unknown[],
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  const limit = Math.max(0, Math.floor(maxItems));
  if (limit === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
    if (result.length >= limit) break;
  }
  return result;
}

/** Moves (or adds) a name to the front of the list. */
export function recordRecentSearch(
  current: readonly string[],
  name: string,
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  const trimmed = name.trim();
  return normalizeRecentSearches(trimmed ? [trimmed, ...current] : current, maxItems);
}

export function removeRecentSearch(current: readonly string[], name: string): string[] {
  const target = name.trim().toLowerCase();
  if (!target) return [...current];
  return current.filter((item) => item.trim().toLowerCase() !== target);
}

export function readRecentSearches(
  storage: StorageLike | null | undefined,
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeRecentSearches(parsed, maxItems) : [];
  } catch {
    return [];
  }
}

/** Persists the list (removing the key when it is empty) and returns what was stored. */
export function writeRecentSearches(
  storage: StorageLike | null | undefined,
  names: readonly string[],
  maxItems: number = MAX_RECENT_SEARCHES,
): string[] {
  const normalized = normalizeRecentSearches(names, maxItems);
  try {
    if (normalized.length === 0) storage?.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    else storage?.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota and privacy-mode errors.
  }
  return normalized;
}

/** Maps stored names back to live search targets (by title or id), skipping stale ones. */
export function resolveRecentSearchEntries<T extends { id: string; title: string }>(
  names: readonly string[],
  targets: readonly T[],
  maxItems: number = MAX_RECENT_SEARCHES,
): T[] {
  if (names.length === 0 || targets.length === 0) return [];
  const byTitle = new Map<string, T>();
  const byId = new Map<string, T>();
  for (const target of targets) {
    byTitle.set(target.title.toLowerCase(), target);
    byId.set(target.id.toLowerCase(), target);
  }
  const seen = new Set<string>();
  const resolved: T[] = [];
  for (const name of names) {
    const key = name.trim().toLowerCase();
    const match = key ? (byTitle.get(key) ?? byId.get(key)) : undefined;
    if (!match || seen.has(match.id)) continue;
    seen.add(match.id);
    resolved.push(match);
    if (resolved.length >= maxItems) break;
  }
  return resolved;
}
