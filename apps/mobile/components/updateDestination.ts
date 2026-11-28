const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=com.neerajcodz.finapp';
const IOS_RELEASE_URL = 'https://github.com/NeerajCodz/FinApp/releases/latest';

export function updateDestination(platform: 'ios' | 'android'): string {
  return platform === 'ios' ? IOS_RELEASE_URL : ANDROID_STORE_URL;
}
