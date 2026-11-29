import { createWebCrashReporter } from '@finapp/ui/crash/web';
import { PRODUCT_VERSION, RELEASE_CHANNEL } from '@convex/shared/version';

/** The admin console reports its own crashes too (platform `admin`). */
export const crashReporter = createWebCrashReporter({
  platform: 'admin',
  appVersion: PRODUCT_VERSION,
  channel: RELEASE_CHANNEL,
});
