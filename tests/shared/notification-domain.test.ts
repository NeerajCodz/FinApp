import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  defaultNotificationPreferences,
  isSafeNotificationUrl,
  mobileNotificationPath,
  normalizeNotificationPreferences,
  notificationEntityTypes,
  notificationRoute,
  notificationRouteContract,
  notificationTypes,
  nudgeErrorCode,
  nudgeMessage,
  paymentReminderEntityId,
} from '../../convex/notifications/domain';
import type { createNotification } from '../../convex/notifications/mutations';
import {
  buildPushMessages,
  chunk,
  isExpoPushToken,
  unregisteredTokens,
} from '../../convex/notifications/push';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

function matchSegments(pattern: string[], target: string[]): boolean {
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

function webRoutePatterns(): string[][] {
  const appDir = path.join(REPO_ROOT, 'apps/web/app');
  return walkFiles(appDir)
    .filter((file) => /\/page\.tsx?$/.test(file.replaceAll('\\', '/')))
    .map((file) => {
      const relDir = path.relative(appDir, path.dirname(file)).replaceAll('\\', '/');
      if (!relDir || relDir === '.') return [];
      return relDir.split('/').filter((segment) => segment && !/^\(.+\)$/.test(segment));
    });
}

function mobileRoutePatterns(): string[][] {
  const appDir = path.join(REPO_ROOT, 'apps/mobile/app');
  const patterns: string[][] = [];
  for (const file of walkFiles(appDir)) {
    const rel = path.relative(appDir, file).replaceAll('\\', '/');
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

function pathSegments(url: string): string[] {
  const pathname = url.split(/[?#]/, 1)[0] ?? '';
  return pathname.split('/').filter(Boolean);
}

describe('notification preferences', () => {
  it('defaults every type, including split', () => {
    expect(normalizeNotificationPreferences(undefined)).toEqual(defaultNotificationPreferences);
    expect(notificationTypes).toContain('split');
    expect(defaultNotificationPreferences.split).toBe(true);
  });

  it('maps preferences stored before split existed from the group preference', () => {
    const legacy = { ...defaultNotificationPreferences, group: false } as Record<string, boolean>;
    delete legacy.split;
    expect(normalizeNotificationPreferences(legacy)).toMatchObject({ group: false, split: false });
    expect(normalizeNotificationPreferences({ group: true })).toMatchObject({ split: true });
  });

  it('keeps an explicit split preference', () => {
    expect(normalizeNotificationPreferences({ group: false, split: true })).toMatchObject({
      group: false,
      split: true,
    });
    expect(normalizeNotificationPreferences({ group: true, split: 'yes' })).toMatchObject({
      split: true,
    });
  });
});

describe('notification routes', () => {
  it('opens security settings for account and session alerts only when they are security events', () => {
    expect(notificationRoute({ type: 'security', entityType: 'account', entityId: 'u1' })).toBe(
      '/settings/security',
    );
    expect(notificationRoute({ type: 'security', entityType: 'session' })).toBe(
      '/settings/security',
    );
    expect(notificationRoute({ type: 'transaction', entityType: 'account' })).toBe(
      '/notifications',
    );
  });

  it('deep-links split edits to the expense', () => {
    expect(notificationRoute({ type: 'split', entityType: 'transaction', entityId: 'tx 1' })).toBe(
      '/transaction/tx%201',
    );
  });

  it('opens a group balances view for settlement events', () => {
    expect(
      notificationRoute({ type: 'settlement', entityType: 'settlement', entityId: 'g1' }),
    ).toBe('/group/g1/balances');
  });

  it('opens settle-up with the creditor for payment reminders', () => {
    expect(
      notificationRoute({
        type: 'settlement',
        entityType: 'paymentReminder',
        entityId: paymentReminderEntityId('g1', 'u2'),
      }),
    ).toBe('/settle/new?groupId=g1&member=u2');
  });

  it('keeps existing routes', () => {
    expect(notificationRoute({ type: 'split', entityType: 'group', entityId: 'g1' })).toBe(
      '/group/g1',
    );
    expect(notificationRoute({ type: 'group', entityType: 'groupInvitation' })).toBe(
      '/groups?invitations=1',
    );
    expect(notificationRoute({ type: 'recurring', entityType: 'recurring' })).toBe('/recurring');
    expect(notificationRoute({ type: 'budget', entityType: 'budget', entityId: 'b1' })).toBe(
      '/categories',
    );
    expect(notificationRoute({ type: 'goal' })).toBe('/notifications');
  });

  it('routes account deletion alerts to privacy and developer app alerts to developer settings', () => {
    expect(
      notificationRoute({ type: 'security', entityType: 'accountDeletion', entityId: 'u1' }),
    ).toBe('/settings/privacy');
    expect(
      notificationRoute({ type: 'security', entityType: 'developerApp', entityId: 'grant-1' }),
    ).toBe('/settings/developer');
    expect(
      notificationRoute({ type: 'security', entityType: 'supportTicket', entityId: 'ticket 1' }),
    ).toBe('/profile/support/ticket%201');
  });

  it('adapts web notification routes for mobile via the shared route contract', () => {
    expect(mobileNotificationPath('/profile/support/ticket-1')).toBe('/support/ticket-1');
    expect(mobileNotificationPath('/groups?invitations=1')).toBe('/(tabs)/groups?invitations=1');
    expect(mobileNotificationPath('/settings/privacy')).toBe('/settings/privacy');
    expect(mobileNotificationPath('/settings/developer')).toBe('/settings/developer');
    expect(mobileNotificationPath('/notifications')).toBe('/notifications');
    expect(mobileNotificationPath('https://evil.example')).toBeNull();
    expect(mobileNotificationPath('//evil.example')).toBeNull();
  });

  it('restricts createNotification entityType to declared NotificationEntityType values at compile time', () => {
    type EntityArg = Parameters<typeof createNotification>[4];
    const valid: EntityArg = 'accountDeletion';
    // @ts-expect-error unmapped entity types must fail type checking
    const invalid: EntityArg = 'unmappedEntityType';
    expect(valid).toBe('accountDeletion');
    expect(invalid).toBe('unmappedEntityType');
  });

  it('resolves every declared notification entity to a real route file on both web and mobile', () => {
    const webPatterns = webRoutePatterns();
    const mobilePatterns = mobileRoutePatterns();

    for (const entityType of notificationEntityTypes) {
      const { sample } = notificationRouteContract[entityType];
      const webUrl = notificationRoute({
        type: sample.type,
        entityType,
        entityId: sample.entityId,
      });
      expect(isSafeNotificationUrl(webUrl)).toBe(true);
      const webTarget = pathSegments(webUrl);
      expect(
        webPatterns.some((pattern) => matchSegments(pattern, webTarget)),
        `entityType "${entityType}" resolved to web path "${webUrl}" with no matching page in apps/web/app`,
      ).toBe(true);

      const mobileUrl = mobileNotificationPath(webUrl);
      expect(mobileUrl).not.toBeNull();
      const mobileTarget = pathSegments(mobileUrl!);
      expect(
        mobilePatterns.some((pattern) => matchSegments(pattern, mobileTarget)),
        `entityType "${entityType}" resolved to mobile path "${mobileUrl}" with no matching route in apps/mobile/app`,
      ).toBe(true);
    }
  });

  it('accepts only in-app paths', () => {
    expect(isSafeNotificationUrl('/group/1')).toBe(true);
    expect(isSafeNotificationUrl('https://evil.example')).toBe(false);
    expect(isSafeNotificationUrl('//evil.example')).toBe(false);
    expect(isSafeNotificationUrl('/\\evil.example')).toBe(false);
    expect(isSafeNotificationUrl(42)).toBe(false);
  });
});

describe('nudge copy', () => {
  it('maps server outcomes to messages', () => {
    expect(nudgeMessage({ status: 'sent' }, 'Asha')).toBe('Reminder sent to Asha.');
    expect(nudgeMessage({ status: 'alreadySent' })).toBe('Already reminded today.');
    expect(nudgeErrorCode(new Error('[CONVEX M] Uncaught Error: NOTHING_OWED at handler'))).toBe(
      'NOTHING_OWED',
    );
    expect(nudgeMessage({ status: 'error', code: 'NOTHING_OWED' }, 'Asha')).toContain(
      'doesn’t owe you',
    );
    expect(nudgeErrorCode('boom')).toBe('UNKNOWN');
  });
});

describe('push helpers', () => {
  it('validates Expo push tokens', () => {
    expect(isExpoPushToken('ExponentPushToken[abcdefgh1234]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[abcdefgh1234]')).toBe(true);
    expect(isExpoPushToken('fcm-token')).toBe(false);
  });

  it('builds deduplicated messages with a safe url and batches them', () => {
    const messages = buildPushMessages(['a', 'a', 'b'], {
      notificationId: 'n1',
      title: 'T',
      body: 'B',
      url: 'https://evil.example',
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]!.data).toEqual({ url: '/notifications', notificationId: 'n1' });
    expect(
      chunk(
        Array.from({ length: 250 }, (_, i) => i),
        100,
      ).map((c) => c.length),
    ).toEqual([100, 100, 50]);
  });

  it('reports tokens Expo no longer recognises', () => {
    const messages = buildPushMessages(['a', 'b', 'c'], {
      notificationId: 'n1',
      title: 'T',
      body: 'B',
      url: '/x',
    });
    expect(
      unregisteredTokens(messages, [
        { status: 'ok' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
      ]),
    ).toEqual(['b']);
  });
});
