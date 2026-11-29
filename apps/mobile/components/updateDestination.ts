import {
  RELEASES_PAGE_URL,
  isNewerVersion,
  pickUpdateTarget,
  type LatestRelease,
} from '@/lib/updates/model';

/**
 * Where "Update" opens. With a newer GitHub release known, Android gets that release's APK
 * for this device (or the universal APK, or the release page) and iOS gets the release page.
 * Without one, both open the latest release page, where the APKs are published.
 */
export function updateDestination(
  platform: 'ios' | 'android',
  known?: { currentVersion: string; release: LatestRelease | null; abis?: readonly string[] },
): string {
  const release = known?.release;
  if (release && isNewerVersion(release.version, known.currentVersion))
    return pickUpdateTarget(release, platform, known.abis).url;
  return RELEASES_PAGE_URL;
}
