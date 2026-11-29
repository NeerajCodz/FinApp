import { createWebCrashReporter } from '@finapp/ui/crash/web';
import { COMPONENT_VERSIONS, RELEASE_CHANNEL } from '@convex/shared/version';

/** The web app's crash reporter (window errors, rejections, error boundaries). */
export const crashReporter = createWebCrashReporter({
  platform: 'web',
  appVersion: COMPONENT_VERSIONS.web,
  components: { web: COMPONENT_VERSIONS.web, ui: COMPONENT_VERSIONS.ui },
  channel: process.env.NEXT_PUBLIC_DEPLOY_ENV ?? RELEASE_CHANNEL,
});
