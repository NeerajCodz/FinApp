import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import {
  canCompleteOnboarding,
  resolveUsageMode,
  usernameProblem,
  validateProfileUpdate,
} from '../../convex/users/domain';

const modules = import.meta.glob('../../convex/**/*.ts');

async function setup(options?: { withSettings?: boolean }) {
  const t = convexTest(schema, modules);
  const identity = { subject: 'onboarding-user', email: 'solo@example.com' };
  const userId = await t.run(async (ctx) => {
    await ctx.db.insert('avatars', {
      avatarId: 'AV0',
      gender: 'neutral',
      createdAt: 1,
      updatedAt: 1,
    });
    const id = await ctx.db.insert('users', {
      emailVerificationTime: 1,
      identityId: identity.subject,
      email: identity.email,
      displayName: 'Solo User',
      defaultCurrency: 'USD',
      timezone: 'America/New_York',
      createdAt: 1,
      updatedAt: 1,
    });
    if (options?.withSettings !== false) {
      await ctx.db.insert('userSettings', {
        userId: id,
        currency: 'USD',
        timezone: 'America/New_York',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: {},
        appLockPreferences: { enabled: false, fallback: 'device-pin' },
        updatedAt: 1,
      });
    }
    return id;
  });
  return { t, userId, as: t.withIdentity(identity) };
}

describe('onboarding usageMode persistence and domain contracts', () => {
  it('defaults existing users without usageMode to personal', () => {
    expect(resolveUsageMode(undefined)).toBe('personal');
    expect(resolveUsageMode(null)).toBe('personal');
    expect(resolveUsageMode({})).toBe('personal');
    expect(resolveUsageMode({ usageMode: 'personal' })).toBe('personal');
    expect(resolveUsageMode({ usageMode: 'shared' })).toBe('shared');
  });

  it('keeps currency-only onboarding check and username validation intact', () => {
    expect(canCompleteOnboarding({ currency: 'USD' })).toBe(true);
    expect(canCompleteOnboarding({ currency: 'INR' }, 'Primary Bank')).toBe(true);
    expect(canCompleteOnboarding({ currency: 'US' })).toBe(false);
    expect(usernameProblem('ab')).toBe('short');
    expect(usernameProblem('admin')).toBe('reserved');
    expect(usernameProblem('valid_handle_1')).toBeNull();
    expect(() => validateProfileUpdate({ usageMode: 'shared' })).not.toThrow();
    expect(() => validateProfileUpdate({ usageMode: 'invalid' as never })).toThrow(
      'INVALID_USAGE_MODE',
    );
  });

  it('persists usageMode to userSettings and sync changes via api.users.mutations.update', async () => {
    const { t, userId, as } = await setup();

    await as.mutation(api.users.mutations.update, {
      displayName: 'Alex',
      defaultCurrency: 'USD',
      timezone: 'America/New_York',
      avatarId: 'AV0',
      gender: 'neutral',
      usageMode: 'shared',
    });

    const user = await t.run((ctx) => ctx.db.get(userId));
    expect(user?.displayName).toBe('Alex');
    expect(user?.avatarId).toBe('AV0');
    expect(user?.gender).toBe('neutral');
    expect((user as Record<string, unknown> | null)?.usageMode).toBeUndefined();

    const settings = await t.run((ctx) =>
      ctx.db
        .query('userSettings')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .unique(),
    );
    expect(settings?.usageMode).toBe('shared');

    const bootstrap = await as.query(api.sync.queries.bootstrapIdentity, {});
    expect(bootstrap.settings?.usageMode).toBe('shared');

    await as.mutation(api.users.mutations.update, { usageMode: 'personal' });
    const updatedSettings = await t.run((ctx) =>
      ctx.db
        .query('userSettings')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .unique(),
    );
    expect(updatedSettings?.usageMode).toBe('personal');
  });

  it('creates userSettings with usageMode when a user row has no settings yet', async () => {
    const { t, userId, as } = await setup({ withSettings: false });
    await as.mutation(api.users.mutations.update, {
      displayName: 'Legacy User',
      usageMode: 'shared',
    });
    const settings = await t.run((ctx) =>
      ctx.db
        .query('userSettings')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .unique(),
    );
    expect(settings?.usageMode).toBe('shared');
  });

  it('supports creating onboarding accounts with all 6 types and openingBalanceMinor', async () => {
    const { t, as } = await setup();
    const types = ['cash', 'bank', 'card', 'wallet', 'loan', 'other'] as const;
    for (const type of types) {
      const accountId = await as.mutation(api.accounts.mutations.create, {
        name: `My ${type}`,
        type,
        ...(type === 'other' ? { customType: 'Investment' } : {}),
        currency: 'USD',
        openingBalanceMinor: 12550n,
        isIncludedInTotal: true,
      });
      const account = await t.run((ctx) => ctx.db.get(accountId));
      expect(account?.type).toBe(type);
      expect(account?.openingBalanceMinor).toBe(12550n);
    }
  });
});
