/**
 * Pure logic for the "update available" prompt: reading GitHub releases, picking the right
 * APK for this device, and deciding when to ask. No React Native imports, so it runs in tests.
 */
import { compareVersions } from '@convex/shared/version';

export const RELEASES_API_URL = 'https://api.github.com/repos/NeerajCodz/FinApp/releases/latest';
export const RELEASES_PAGE_URL = 'https://github.com/NeerajCodz/FinApp/releases/latest';

/** Automatic checks run at most this often; a manual check ignores it. */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** "Later" hides the soft prompt for this long. */
export const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const TAG = /^finapp-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
/** Per-ABI builds the Android release workflow publishes, in no particular order. */
export const KNOWN_ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'] as const;

export type ReleaseAsset = { name: string; url: string };

export type LatestRelease = {
  version: string;
  tag: string;
  pageUrl: string;
  /** Release notes (Markdown) as written on GitHub. */
  notes: string;
  publishedAt: string | null;
  assets: ReleaseAsset[];
};

/** The product version in a `finapp-v<version>` tag, or null for any other tag. */
export function versionFromTag(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  return TAG.exec(tag.trim())?.[1] ?? null;
}

export function isValidVersion(version: unknown): version is string {
  return typeof version === 'string' && SEMVER.test(version);
}

/** True when `candidate` is strictly newer than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (!isValidVersion(candidate) || !isValidVersion(current)) return false;
  return compareVersions(candidate, current) > 0;
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/\S+$/.test(value);
}

/**
 * A GitHub `releases/latest` response as a release we can offer, or null when it is a draft,
 * a pre-release, not a FinApp product tag, or malformed.
 */
export function parseGithubRelease(input: unknown): LatestRelease | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  if (raw.draft === true || raw.prerelease === true) return null;
  const tag = typeof raw.tag_name === 'string' ? raw.tag_name.trim() : '';
  const version = versionFromTag(tag);
  if (!version || version.includes('-')) return null;
  const assets: ReleaseAsset[] = [];
  if (Array.isArray(raw.assets)) {
    for (const asset of raw.assets) {
      if (!asset || typeof asset !== 'object') continue;
      const { name, browser_download_url: url } = asset as Record<string, unknown>;
      if (typeof name === 'string' && isHttpsUrl(url)) assets.push({ name, url });
    }
  }
  return {
    version,
    tag,
    pageUrl: isHttpsUrl(raw.html_url)
      ? raw.html_url
      : `https://github.com/NeerajCodz/FinApp/releases/tag/${tag}`,
    notes: typeof raw.body === 'string' ? raw.body : '',
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : null,
    assets,
  };
}

/** `1.12.0` → `1_12_0`, the form used in APK file names. */
export function apkFileVersion(version: string): string {
  return version.replace(/\./g, '_');
}

export type UpdateTarget =
  | { kind: 'abi'; url: string; abi: string }
  | { kind: 'universal'; url: string }
  | { kind: 'page'; url: string };

/**
 * Where "Update" goes. iOS always gets the release page. Android gets the APK built for the
 * first ABI the device supports (in the device's order of preference), then the universal
 * APK, then the release page.
 */
export function pickUpdateTarget(
  release: LatestRelease,
  platform: 'android' | 'ios',
  supportedAbis: readonly string[] = [],
): UpdateTarget {
  if (platform !== 'android') return { kind: 'page', url: release.pageUrl };
  const base = `finapp-v${apkFileVersion(release.version)}`;
  const byName = new Map(release.assets.map((asset) => [asset.name.toLowerCase(), asset.url]));
  for (const abi of supportedAbis) {
    const normalized = abi.trim().toLowerCase();
    if (!(KNOWN_ABIS as readonly string[]).includes(normalized)) continue;
    const url = byName.get(`${base}-${normalized}.apk`);
    if (url) return { kind: 'abi', url, abi: normalized };
  }
  const universal = byName.get(`${base}.apk`);
  if (universal) return { kind: 'universal', url: universal };
  return { kind: 'page', url: release.pageUrl };
}

/**
 * A short plain-text "What's new" from release notes: the first few list items (or lines),
 * with Markdown headings, links, emphasis and code marks removed.
 */
export function releaseExcerpt(notes: string, maxItems = 4, maxLength = 320): string[] {
  const lines = notes
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^#{1,6}\s/.test(line) && !/^(-{3,}|\*{3,}|_{3,})$/.test(line));
  const bullets = lines.filter((line) => /^([-*+]|\d+[.)])\s+/.test(line));
  const picked = (bullets.length ? bullets : lines).map((line) =>
    line
      .replace(/^([-*+]|\d+[.)])\s+/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|`)/g, '')
      .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$|[.,;:!?])/g, '$1$2')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const out: string[] = [];
  let length = 0;
  for (const item of picked) {
    if (!item) continue;
    if (out.length >= maxItems) break;
    const room = maxLength - length;
    if (room <= 0) break;
    const text = item.length > room ? `${item.slice(0, Math.max(0, room - 1)).trimEnd()}…` : item;
    out.push(text);
    length += text.length;
  }
  return out;
}

/** What has been stored about past checks. */
export type UpdateCache = {
  /** When a check last ran (successful or not), for the throttle. */
  lastAttemptAt: number | null;
  /** When a check last succeeded. */
  lastSuccessAt: number | null;
  release: LatestRelease | null;
};

export const EMPTY_CACHE: UpdateCache = { lastAttemptAt: null, lastSuccessAt: null, release: null };

/** Whether an automatic check may run now. Clock changes backwards also allow a check. */
export function shouldCheck(cache: UpdateCache, now: number, force = false): boolean {
  if (force || cache.lastAttemptAt === null) return true;
  const elapsed = now - cache.lastAttemptAt;
  return elapsed < 0 || elapsed >= CHECK_INTERVAL_MS;
}

/** The user's answers to the soft prompt. */
export type PromptPrefs = {
  /** "Skip this version": never ask about this exact version again. */
  skippedVersion: string | null;
  /** "Later": no soft prompt before this time. */
  snoozedUntil: number | null;
};

export const EMPTY_PREFS: PromptPrefs = { skippedVersion: null, snoozedUntil: null };

export function snooze(prefs: PromptPrefs, now: number): PromptPrefs {
  return { ...prefs, snoozedUntil: now + SNOOZE_MS };
}

export function skipVersion(prefs: PromptPrefs, version: string): PromptPrefs {
  return { ...prefs, skippedVersion: version, snoozedUntil: null };
}

export type PromptDecision =
  { kind: 'none' } | { kind: 'soft'; release: LatestRelease } | { kind: 'required' };

/**
 * Which prompt to show. `required` (from the backend's minimum version) always wins and can't
 * be snoozed or skipped. A soft prompt needs a newer release that isn't the skipped version
 * and no active snooze. A later version than the skipped one asks again.
 */
export function promptDecision(input: {
  currentVersion: string;
  release: LatestRelease | null;
  required: boolean | null;
  prefs: PromptPrefs;
  now: number;
}): PromptDecision {
  if (input.required === true) return { kind: 'required' };
  const { release, prefs } = input;
  if (!release || !isNewerVersion(release.version, input.currentVersion)) return { kind: 'none' };
  if (prefs.skippedVersion && compareVersions(release.version, prefs.skippedVersion) <= 0)
    return { kind: 'none' };
  if (prefs.snoozedUntil !== null && input.now < prefs.snoozedUntil) {
    // A snooze far in the future means the clock moved; don't let it hide updates forever.
    if (prefs.snoozedUntil - input.now <= SNOOZE_MS) return { kind: 'none' };
  }
  return { kind: 'soft', release };
}

/** The status line for Settings → Check for updates. */
export type UpdateStatus =
  | { kind: 'checking' }
  | { kind: 'unknown' }
  | { kind: 'current' }
  | { kind: 'available'; version: string }
  | { kind: 'required'; version: string | null };

export function updateStatus(input: {
  currentVersion: string;
  release: LatestRelease | null;
  required: boolean | null;
  checking: boolean;
  checkedOnce: boolean;
}): UpdateStatus {
  const newer =
    input.release && isNewerVersion(input.release.version, input.currentVersion)
      ? input.release.version
      : null;
  if (input.required === true) return { kind: 'required', version: newer };
  if (newer) return { kind: 'available', version: newer };
  if (input.checking) return { kind: 'checking' };
  if (!input.checkedOnce) return { kind: 'unknown' };
  return { kind: 'current' };
}

export function updateStatusLabel(status: UpdateStatus): string {
  switch (status.kind) {
    case 'checking':
      return 'Checking…';
    case 'unknown':
      return 'Tap to check';
    case 'current':
      return 'Up to date';
    case 'available':
      return `Update to v${status.version}`;
    case 'required':
      return status.version ? `Update to v${status.version}` : 'Update required';
  }
}

function parseNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Reads a stored cache, tolerating anything malformed. */
export function parseCache(text: string | null): UpdateCache {
  if (!text) return EMPTY_CACHE;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const stored = raw.release as Record<string, unknown> | null | undefined;
    const release =
      stored &&
      typeof stored === 'object' &&
      isValidVersion(stored.version) &&
      typeof stored.tag === 'string' &&
      isHttpsUrl(stored.pageUrl)
        ? {
            version: stored.version,
            tag: stored.tag,
            pageUrl: stored.pageUrl,
            notes: typeof stored.notes === 'string' ? stored.notes : '',
            publishedAt: typeof stored.publishedAt === 'string' ? stored.publishedAt : null,
            assets: Array.isArray(stored.assets)
              ? (stored.assets as unknown[]).filter(
                  (asset): asset is ReleaseAsset =>
                    !!asset &&
                    typeof (asset as ReleaseAsset).name === 'string' &&
                    isHttpsUrl((asset as ReleaseAsset).url),
                )
              : [],
          }
        : null;
    return {
      lastAttemptAt: parseNumber(raw.lastAttemptAt),
      lastSuccessAt: parseNumber(raw.lastSuccessAt),
      release,
    };
  } catch {
    return EMPTY_CACHE;
  }
}

export function parsePrefs(text: string | null): PromptPrefs {
  if (!text) return EMPTY_PREFS;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    return {
      skippedVersion: isValidVersion(raw.skippedVersion) ? raw.skippedVersion : null,
      snoozedUntil: parseNumber(raw.snoozedUntil),
    };
  } catch {
    return EMPTY_PREFS;
  }
}
