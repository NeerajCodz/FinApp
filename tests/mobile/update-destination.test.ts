import { describe, expect, it } from 'vitest';
import { updateDestination } from '../../apps/mobile/components/updateDestination';
import { parseGithubRelease } from '../../apps/mobile/lib/updates/model';

const release = parseGithubRelease({
  tag_name: 'finapp-v1.12.0',
  html_url: 'https://github.com/NeerajCodz/FinApp/releases/tag/finapp-v1.12.0',
  body: '',
  assets: [
    {
      name: 'finapp-v1_12_0.apk',
      browser_download_url:
        'https://github.com/NeerajCodz/FinApp/releases/download/finapp-v1.12.0/finapp-v1_12_0.apk',
    },
    {
      name: 'finapp-v1_12_0-arm64-v8a.apk',
      browser_download_url:
        'https://github.com/NeerajCodz/FinApp/releases/download/finapp-v1.12.0/finapp-v1_12_0-arm64-v8a.apk',
    },
  ],
});

describe('mobile update destinations', () => {
  it('opens the latest GitHub release page when no newer release is known', () => {
    expect(updateDestination('ios')).toBe('https://github.com/NeerajCodz/FinApp/releases/latest');
    expect(updateDestination('android')).toBe(
      'https://github.com/NeerajCodz/FinApp/releases/latest',
    );
    expect(updateDestination('android', { currentVersion: '1.12.0', release })).toBe(
      'https://github.com/NeerajCodz/FinApp/releases/latest',
    );
  });

  it('downloads the APK for this device on Android', () => {
    expect(
      updateDestination('android', { currentVersion: '1.11.2', release, abis: ['arm64-v8a'] }),
    ).toMatch(/finapp-v1_12_0-arm64-v8a\.apk$/);
    expect(
      updateDestination('android', { currentVersion: '1.11.2', release, abis: ['armeabi-v7a'] }),
    ).toMatch(/finapp-v1_12_0\.apk$/);
  });

  it('opens the release page on iOS', () => {
    expect(updateDestination('ios', { currentVersion: '1.11.2', release })).toBe(
      'https://github.com/NeerajCodz/FinApp/releases/tag/finapp-v1.12.0',
    );
  });
});
