import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../..');
const webOnboarding = readFileSync(resolve(repoRoot, 'apps/web/app/onboarding/page.tsx'), 'utf8');
const mobileOnboarding = readFileSync(
  resolve(repoRoot, 'apps/mobile/app/(auth)/onboarding.tsx'),
  'utf8',
);

const PLAIN_OFFLINE_COPY =
  'You are offline. You can choose a username later in Settings when you reconnect.';

describe('3-step intent-first onboarding contracts', () => {
  it('uses 3 steps on both web and mobile', () => {
    expect(webOnboarding).toContain('const totalSteps = 3;');
    expect(mobileOnboarding).toContain('const totalSteps = 3;');
  });

  it('uses plain offline copy and never leaks Convex jargon in onboarding UI', () => {
    expect(webOnboarding).toContain(PLAIN_OFFLINE_COPY);
    expect(mobileOnboarding).toContain(PLAIN_OFFLINE_COPY);
    expect(webOnboarding).not.toMatch(/live Convex/i);
    expect(mobileOnboarding).not.toMatch(/live Convex/i);
    expect(webOnboarding).not.toContain('Convex connection');
    expect(mobileOnboarding).not.toContain('Convex connection');
  });

  it('aligns shared mode redirects to /groups on web and /(tabs)/groups on mobile', () => {
    expect(webOnboarding).toContain("mode === 'shared' ? '/groups' : '/dashboard'");
    expect(mobileOnboarding).toContain("mode === 'shared'\n              ? '/(tabs)/groups'");
  });

  it('supports all 6 account types on Step 2 on both clients', () => {
    for (const type of ['cash', 'bank', 'card', 'wallet', 'loan', 'other']) {
      expect(webOnboarding).toContain(`value: '${type}'`);
      expect(mobileOnboarding).toContain(`value: '${type}'`);
    }
  });
});
