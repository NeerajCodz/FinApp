import { describe, expect, it, vi } from 'vitest';
import {
  CHECK_INTERVAL_MS,
  EMPTY_CACHE,
  EMPTY_PREFS,
  SNOOZE_MS,
  isNewerVersion,
  parseCache,
  parseGithubRelease,
  parsePrefs,
  pickUpdateTarget,
  promptDecision,
  releaseExcerpt,
  shouldCheck,
  skipVersion,
  snooze,
  updateStatus,
  updateStatusLabel,
  versionFromTag,
  type LatestRelease,
} from '../../apps/mobile/lib/updates/model';
import {
  CACHE_KEY,
  checkForUpdate,
  type FetchLike,
  type KeyValueStore,
} from '../../apps/mobile/lib/updates/checker';

const asset = (name: string) => ({
  name,
  browser_download_url: `https://github.com/NeerajCodz/FinApp/releases/download/finapp-v1.12.0/${name}`,
});

const githubRelease = {
  tag_name: 'finapp-v1.12.0',
  html_url: 'https://github.com/NeerajCodz/FinApp/releases/tag/finapp-v1.12.0',
  draft: false,
  prerelease: false,
  published_at: '2026-12-01T10:00:00Z',
  body: '## Highlights\n\n- **Update prompt**: know when a new version is out\n- [Faster sync](https://example.com)\n',
  assets: [
    asset('finapp-v1_12_0.apk'),
    asset('finapp-v1_12_0-arm64-v8a.apk'),
    asset('finapp-v1_12_0-armeabi-v7a.apk'),
    asset('finapp-v1_12_0-x86_64.apk'),
    asset('SHA256SUMS.txt'),
    { name: 'broken.apk', browser_download_url: 'http://insecure.example/broken.apk' },
  ],
};

const release = parseGithubRelease(githubRelease)!;

describe('version tags and comparison', () => {
  it('reads the product version from finapp-v tags only', () => {
    expect(versionFromTag('finapp-v1.12.0')).toBe('1.12.0');
    expect(versionFromTag('finapp-v1.12.0-beta.1')).toBe('1.12.0-beta.1');
    expect(versionFromTag('web-v1.12.0')).toBeNull();
    expect(versionFromTag('finapp-v1.12')).toBeNull();
    expect(versionFromTag(undefined)).toBeNull();
  });

  it('compares versions numerically', () => {
    expect(isNewerVersion('1.12.0', '1.11.2')).toBe(true);
    expect(isNewerVersion('1.10.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.11.2', '1.11.2')).toBe(false);
    expect(isNewerVersion('1.11.1', '1.11.2')).toBe(false);
    expect(isNewerVersion('garbage', '1.0.0')).toBe(false);
  });
});

describe('GitHub release parsing', () => {
  it('keeps the version, page, notes and https assets', () => {
    expect(release.version).toBe('1.12.0');
    expect(release.pageUrl).toBe(githubRelease.html_url);
    expect(release.notes).toContain('Update prompt');
    expect(release.assets.map((item) => item.name)).not.toContain('broken.apk');
    expect(release.assets).toHaveLength(5);
  });

  it('ignores drafts, pre-releases and other tags', () => {
    expect(parseGithubRelease({ ...githubRelease, draft: true })).toBeNull();
    expect(parseGithubRelease({ ...githubRelease, prerelease: true })).toBeNull();
    expect(parseGithubRelease({ ...githubRelease, tag_name: 'finapp-v1.12.0-rc.1' })).toBeNull();
    expect(parseGithubRelease({ ...githubRelease, tag_name: 'mobile-v1.12.0' })).toBeNull();
    expect(parseGithubRelease(null)).toBeNull();
    expect(parseGithubRelease('nope')).toBeNull();
  });

  it('falls back to the tag page when html_url is missing', () => {
    const parsed = parseGithubRelease({ ...githubRelease, html_url: undefined })!;
    expect(parsed.pageUrl).toBe('https://github.com/NeerajCodz/FinApp/releases/tag/finapp-v1.12.0');
  });
});

describe('APK selection', () => {
  it('picks the APK for the first supported ABI', () => {
    expect(pickUpdateTarget(release, 'android', ['arm64-v8a', 'armeabi-v7a'])).toEqual({
      kind: 'abi',
      abi: 'arm64-v8a',
      url: expect.stringContaining('finapp-v1_12_0-arm64-v8a.apk'),
    });
    expect(pickUpdateTarget(release, 'android', ['armeabi-v7a', 'armeabi'])).toMatchObject({
      kind: 'abi',
      abi: 'armeabi-v7a',
    });
  });

  it('skips ABIs without a matching asset, then uses the universal APK', () => {
    expect(pickUpdateTarget(release, 'android', ['x86', 'mips'])).toEqual({
      kind: 'universal',
      url: expect.stringContaining('finapp-v1_12_0.apk'),
    });
    expect(pickUpdateTarget(release, 'android', [])).toMatchObject({ kind: 'universal' });
  });

  it('falls back to the release page without APKs, and always on iOS', () => {
    const bare: LatestRelease = { ...release, assets: [] };
    expect(pickUpdateTarget(bare, 'android', ['arm64-v8a'])).toEqual({
      kind: 'page',
      url: release.pageUrl,
    });
    expect(pickUpdateTarget(release, 'ios', ['arm64-v8a'])).toEqual({
      kind: 'page',
      url: release.pageUrl,
    });
  });
});

describe('release notes excerpt', () => {
  it('takes plain-text bullets without Markdown', () => {
    expect(releaseExcerpt(release.notes)).toEqual([
      'Update prompt: know when a new version is out',
      'Faster sync',
    ]);
  });

  it('uses lines when there are no bullets, and limits length', () => {
    expect(releaseExcerpt('# Title\nFirst line.\n\nSecond line.')).toEqual([
      'First line.',
      'Second line.',
    ]);
    const long = releaseExcerpt(`- ${'a'.repeat(500)}\n- b`, 4, 100);
    expect(long).toHaveLength(1);
    expect(long[0]!.length).toBeLessThanOrEqual(100);
    expect(long[0]!.endsWith('…')).toBe(true);
    expect(releaseExcerpt('- 1\n- 2\n- 3\n- 4\n- 5', 3)).toEqual(['1', '2', '3']);
    expect(releaseExcerpt('')).toEqual([]);
  });
});

describe('throttle', () => {
  const now = 1_800_000_000_000;
  it('checks when never checked, after six hours, or when forced', () => {
    expect(shouldCheck(EMPTY_CACHE, now)).toBe(true);
    const recent = { ...EMPTY_CACHE, lastAttemptAt: now - 60_000 };
    expect(shouldCheck(recent, now)).toBe(false);
    expect(shouldCheck(recent, now, true)).toBe(true);
    expect(shouldCheck({ ...EMPTY_CACHE, lastAttemptAt: now - CHECK_INTERVAL_MS }, now)).toBe(true);
  });

  it('checks again when the clock went backwards', () => {
    expect(shouldCheck({ ...EMPTY_CACHE, lastAttemptAt: now + 60_000 }, now)).toBe(true);
  });
});

describe('prompt decisions', () => {
  const now = 1_800_000_000_000;
  const base = { currentVersion: '1.11.2', release, required: false, prefs: EMPTY_PREFS, now };

  it('asks softly about a newer release', () => {
    expect(promptDecision(base)).toEqual({ kind: 'soft', release });
  });

  it('stays quiet when current, unknown or older', () => {
    expect(promptDecision({ ...base, currentVersion: '1.12.0' })).toEqual({ kind: 'none' });
    expect(promptDecision({ ...base, currentVersion: '1.13.0' })).toEqual({ kind: 'none' });
    expect(promptDecision({ ...base, release: null })).toEqual({ kind: 'none' });
  });

  it('requires an update whenever the backend says so, ignoring snooze and skip', () => {
    const prefs = snooze(skipVersion(EMPTY_PREFS, '1.12.0'), now);
    expect(promptDecision({ ...base, required: true, prefs })).toEqual({ kind: 'required' });
    expect(promptDecision({ ...base, required: true, release: null })).toEqual({
      kind: 'required',
    });
  });

  it('honours Later for three days', () => {
    const prefs = snooze(EMPTY_PREFS, now);
    expect(prefs.snoozedUntil).toBe(now + SNOOZE_MS);
    expect(promptDecision({ ...base, prefs })).toEqual({ kind: 'none' });
    expect(promptDecision({ ...base, prefs, now: now + SNOOZE_MS - 1 })).toEqual({ kind: 'none' });
    expect(promptDecision({ ...base, prefs, now: now + SNOOZE_MS })).toMatchObject({
      kind: 'soft',
    });
  });

  it('ignores a snooze that is impossibly far in the future', () => {
    const prefs = { ...EMPTY_PREFS, snoozedUntil: now + SNOOZE_MS * 10 };
    expect(promptDecision({ ...base, prefs })).toMatchObject({ kind: 'soft' });
  });

  it('skips one version but asks again for a later one', () => {
    const prefs = skipVersion(snooze(EMPTY_PREFS, now), '1.12.0');
    expect(prefs.snoozedUntil).toBeNull();
    expect(promptDecision({ ...base, prefs })).toEqual({ kind: 'none' });
    const next = { ...release, version: '1.12.1' };
    expect(promptDecision({ ...base, prefs, release: next })).toEqual({
      kind: 'soft',
      release: next,
    });
  });
});

describe('settings status', () => {
  const base = {
    currentVersion: '1.11.2',
    release: null,
    required: false,
    checking: false,
    checkedOnce: true,
  };
  it('labels each state', () => {
    expect(updateStatusLabel(updateStatus(base))).toBe('Up to date');
    expect(updateStatusLabel(updateStatus({ ...base, release }))).toBe('Update to v1.12.0');
    expect(updateStatusLabel(updateStatus({ ...base, checking: true }))).toBe('Checking…');
    expect(updateStatusLabel(updateStatus({ ...base, checkedOnce: false }))).toBe('Tap to check');
    expect(updateStatusLabel(updateStatus({ ...base, required: true }))).toBe('Update required');
    expect(updateStatusLabel(updateStatus({ ...base, required: true, release }))).toBe(
      'Update to v1.12.0',
    );
  });
});

describe('stored state', () => {
  it('round-trips the cache and rejects junk', () => {
    const cache = { lastAttemptAt: 1, lastSuccessAt: 1, release };
    expect(parseCache(JSON.stringify(cache))).toEqual(cache);
    expect(parseCache('{not json')).toEqual(EMPTY_CACHE);
    expect(parseCache(null)).toEqual(EMPTY_CACHE);
    expect(parseCache(JSON.stringify({ lastAttemptAt: 'x', release: { version: 1 } }))).toEqual(
      EMPTY_CACHE,
    );
  });

  it('round-trips prompt preferences', () => {
    const prefs = { skippedVersion: '1.12.0', snoozedUntil: 5 };
    expect(parsePrefs(JSON.stringify(prefs))).toEqual(prefs);
    expect(parsePrefs(JSON.stringify({ skippedVersion: 'x', snoozedUntil: null }))).toEqual(
      EMPTY_PREFS,
    );
    expect(parsePrefs('nope')).toEqual(EMPTY_PREFS);
  });
});

describe('checkForUpdate', () => {
  const now = 1_800_000_000_000;
  function memoryStore(initial: Record<string, string> = {}): KeyValueStore & {
    data: Record<string, string>;
  } {
    const data = { ...initial };
    return {
      data,
      getItem: async (key) => data[key] ?? null,
      setItem: async (key, value) => {
        data[key] = value;
      },
    };
  }
  const respond =
    (status: number, body: unknown): FetchLike =>
    async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  it('fetches, parses and caches the latest release without auth', async () => {
    const store = memoryStore();
    const fetch = vi.fn(respond(200, githubRelease));
    const result = await checkForUpdate({ store, fetch, now });
    expect(result.ok).toBe(true);
    expect(result.cache.release?.version).toBe('1.12.0');
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.github.com/repos/NeerajCodz/FinApp/releases/latest');
    expect(Object.keys(init.headers).map((key) => key.toLowerCase())).not.toContain(
      'authorization',
    );
    expect(parseCache(store.data[CACHE_KEY]!).release?.version).toBe('1.12.0');
  });

  it('does not call GitHub again within six hours unless forced', async () => {
    const store = memoryStore();
    const fetch = vi.fn(respond(200, githubRelease));
    await checkForUpdate({ store, fetch, now });
    const throttled = await checkForUpdate({ store, fetch, now: now + 60_000 });
    expect(throttled.attempted).toBe(false);
    expect(throttled.cache.release?.version).toBe('1.12.0');
    expect(fetch).toHaveBeenCalledOnce();
    await checkForUpdate({ store, fetch, now: now + 60_000, force: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the previous release on rate limits and offline, and still throttles', async () => {
    const store = memoryStore();
    await checkForUpdate({ store, fetch: respond(200, githubRelease), now });
    const limited = await checkForUpdate({
      store,
      fetch: respond(403, { message: 'rate limited' }),
      now: now + CHECK_INTERVAL_MS,
    });
    expect(limited.ok).toBe(false);
    expect(limited.cache.release?.version).toBe('1.12.0');
    const offline = await checkForUpdate({
      store,
      fetch: async () => {
        throw new TypeError('Network request failed');
      },
      now: now + CHECK_INTERVAL_MS * 2,
    });
    expect(offline.ok).toBe(false);
    expect(offline.cache.release?.version).toBe('1.12.0');
    const fetch = vi.fn(respond(200, githubRelease));
    const next = await checkForUpdate({ store, fetch, now: now + CHECK_INTERVAL_MS * 2 + 1 });
    expect(next.attempted).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignores a pre-release answer and survives broken storage', async () => {
    const store: KeyValueStore = {
      getItem: async () => {
        throw new Error('locked');
      },
      setItem: async () => {
        throw new Error('locked');
      },
    };
    const result = await checkForUpdate({
      store,
      fetch: respond(200, { ...githubRelease, prerelease: true }),
      now,
    });
    expect(result.ok).toBe(false);
    expect(result.cache.release).toBeNull();
  });

  it('treats 404 as no release yet', async () => {
    const store = memoryStore();
    await checkForUpdate({ store, fetch: respond(200, githubRelease), now });
    const result = await checkForUpdate({
      store,
      fetch: respond(404, {}),
      now: now + CHECK_INTERVAL_MS,
    });
    expect(result.ok).toBe(true);
    expect(result.cache.release).toBeNull();
  });
});
