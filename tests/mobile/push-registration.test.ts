import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  notificationEntityTypes,
  notificationRoute,
  notificationRouteContract,
} from '../../convex/notifications/domain';

vi.mock('expo-constants', () => ({
  default: {
    executionEnvironment: 'storeClient',
    expoConfig: { extra: { eas: { projectId: 'project-id' } } },
  },
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-notifications', () => {
  throw new Error('Expo Go must not initialize expo-notifications');
});
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('../../apps/mobile/local/commands', () => ({ getDeviceId: vi.fn() }));

const MOBILE_APP_DIR = path.resolve(__dirname, '../../apps/mobile/app');

function collectMobileRoutePatterns(dir: string): string[][] {
  const patterns: string[][] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      patterns.push(...collectMobileRoutePatterns(full));
      continue;
    }
    const rel = path.relative(MOBILE_APP_DIR, full).replaceAll('\\', '/');
    if (!/\.tsx?$/.test(rel)) continue;
    const rawSegments = rel.replace(/\.tsx?$/, '').split('/');
    if (rawSegments.some((segment) => segment.startsWith('_'))) continue;
    if (rawSegments[rawSegments.length - 1] === 'index') rawSegments.pop();
    patterns.push(rawSegments);
    const stripped = rawSegments.filter((segment) => !/^\(.+\)$/.test(segment));
    if (stripped.length !== rawSegments.length) patterns.push(stripped);
  }
  return patterns;
}

function matchesMobilePattern(pattern: string[], target: string[]): boolean {
  for (let i = 0; i < pattern.length; i += 1) {
    const segment = pattern[i]!;
    if (segment.startsWith('[...') && segment.endsWith(']')) return i < target.length;
    if (i >= target.length) return false;
    if (segment === '[username]') {
      if (!target[i]!.startsWith('@')) return false;
      continue;
    }
    if (segment.startsWith('[') && segment.endsWith(']')) continue;
    if (segment !== target[i]) return false;
  }
  return pattern.length === target.length;
}

describe('push registration', () => {
  it('is a no-op in Expo Go', async () => {
    const { easProjectId, promptForPushOnce, pushSupported, registerForPush, unregisterPush } =
      await import('../../apps/mobile/lib/push');
    const convex = { mutation: vi.fn() };
    expect(pushSupported()).toBe(false);
    expect(easProjectId()).toBe('project-id');
    await expect(registerForPush(convex as never, { prompt: true })).resolves.toBe('unsupported');
    await promptForPushOnce(convex as never);
    await unregisterPush(convex as never);
    expect(convex.mutation).not.toHaveBeenCalled();
  });

  it('follows only in-app notification urls and adapts web-only paths for mobile', async () => {
    const { appPathForNotificationUrl } = await import('../../apps/mobile/lib/push');
    expect(appPathForNotificationUrl('/group/g1/balances')).toBe('/group/g1/balances');
    expect(appPathForNotificationUrl('/recurring')).toBe('/recurring');
    expect(appPathForNotificationUrl('/groups?invitations=1')).toBe('/(tabs)/groups?invitations=1');
    expect(appPathForNotificationUrl('/profile/support/ticket-1')).toBe('/support/ticket-1');
    expect(appPathForNotificationUrl('/settings/privacy')).toBe('/settings/privacy');
    expect(appPathForNotificationUrl('/settings/developer')).toBe('/settings/developer');
    expect(appPathForNotificationUrl('https://example.com')).toBeNull();
    expect(appPathForNotificationUrl('//example.com')).toBeNull();
    expect(appPathForNotificationUrl('/\\example.com')).toBeNull();
    expect(appPathForNotificationUrl(undefined)).toBeNull();
  });

  it('resolves every declared notification entity to a real mobile route file', async () => {
    const { appPathForNotificationUrl } = await import('../../apps/mobile/lib/push');
    const patterns = collectMobileRoutePatterns(MOBILE_APP_DIR);

    for (const entityType of notificationEntityTypes) {
      const { sample } = notificationRouteContract[entityType];
      const webUrl = notificationRoute({
        type: sample.type,
        entityType,
        entityId: sample.entityId,
      });
      const mobileUrl = appPathForNotificationUrl(webUrl);
      expect(
        mobileUrl,
        `entityType "${entityType}" should produce a safe mobile URL`,
      ).not.toBeNull();
      const target = (mobileUrl!.split(/[?#]/, 1)[0] ?? '').split('/').filter(Boolean);
      expect(
        patterns.some((pattern) => matchesMobilePattern(pattern, target)),
        `entityType "${entityType}" resolved to "${mobileUrl}" which has no matching file in apps/mobile/app`,
      ).toBe(true);
    }
  });
});
