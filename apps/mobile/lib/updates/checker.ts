/**
 * Asks GitHub for the latest FinApp release, at most every few hours. Storage and fetch are
 * passed in so this runs in tests; the app wires them to expo-sqlite's kv-store and `fetch`.
 */
import {
  RELEASES_API_URL,
  parseCache,
  parseGithubRelease,
  shouldCheck,
  type UpdateCache,
} from './model';

export const CACHE_KEY = 'finapp.updates.cache.v1';
export const PREFS_KEY = 'finapp.updates.prompt.v1';
const TIMEOUT_MS = 10_000;

export type KeyValueStore = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export async function readCache(store: KeyValueStore): Promise<UpdateCache> {
  try {
    return parseCache(await store.getItem(CACHE_KEY));
  } catch {
    return parseCache(null);
  }
}

async function writeCache(store: KeyValueStore, cache: UpdateCache) {
  try {
    await store.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Kept in memory for this session only.
  }
}

export type CheckResult = {
  cache: UpdateCache;
  /** True when this call reached GitHub (successfully or not). */
  attempted: boolean;
  /** True when GitHub answered with a usable release (or a definite "no release"). */
  ok: boolean;
};

/**
 * Refreshes the cached release when the throttle allows (or `force`). Offline, rate-limited or
 * malformed responses keep the previous release and still count as an attempt, so a failing
 * API isn't retried on every launch.
 */
export async function checkForUpdate(options: {
  store: KeyValueStore;
  fetch: FetchLike;
  now: number;
  force?: boolean;
}): Promise<CheckResult> {
  const cache = await readCache(options.store);
  if (!shouldCheck(cache, options.now, options.force)) return { cache, attempted: false, ok: true };
  const attempted: UpdateCache = { ...cache, lastAttemptAt: options.now };
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const response = await options.fetch(RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });
    // 404: no published release yet. Anything else non-OK (403/429 rate limits, 5xx) keeps
    // what we had.
    if (response.status === 404) {
      const next = { ...attempted, lastSuccessAt: options.now, release: null };
      await writeCache(options.store, next);
      return { cache: next, attempted: true, ok: true };
    }
    if (!response.ok) {
      await writeCache(options.store, attempted);
      return { cache: attempted, attempted: true, ok: false };
    }
    const release = parseGithubRelease(await response.json());
    // `releases/latest` never returns drafts or pre-releases; if it ever does, or the tag
    // isn't a product tag, keep the last good release.
    const next: UpdateCache = release
      ? { ...attempted, lastSuccessAt: options.now, release }
      : attempted;
    await writeCache(options.store, next);
    return { cache: next, attempted: true, ok: release !== null };
  } catch {
    await writeCache(options.store, attempted);
    return { cache: attempted, attempted: true, ok: false };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
