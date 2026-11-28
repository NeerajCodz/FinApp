import { describe, expect, it } from 'vitest';
import { updateDestination } from '../../apps/mobile/components/updateDestination';

describe('required mobile update destinations', () => {
  it('opens the official release page on iOS without guessing an App Store product ID', () => {
    expect(updateDestination('ios')).toBe('https://github.com/NeerajCodz/FinApp/releases/latest');
  });

  it('opens the FinApp Play Store listing on Android', () => {
    expect(updateDestination('android')).toBe(
      'https://play.google.com/store/apps/details?id=com.neerajcodz.finapp',
    );
  });
});
