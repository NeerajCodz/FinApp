import { generateKeyPairSync } from 'node:crypto';
import { Scrypt } from 'lucia';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api, internal } from '../../convex/_generated/api';
import { ACCOUNT_BALANCE_VERSION } from '../../convex/accounts/balance';
import schema from '../../convex/schema';
import { calculateNetBalances } from '../../convex/splits/domain';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());
const modules = import.meta.glob('../../convex/**/*.ts');
const identity = { subject: 'runtime-user', email: 'runtime@example.com', name: 'Runtime User' };

describe('Convex public runtime functions', () => {
  it('requires authentication for every public query', async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.accounts.queries.list, {})).rejects.toThrow('AUTH_REQUIRED');
    await expect(t.query(api.categories.queries.list, {})).rejects.toThrow('AUTH_REQUIRED');
  });
  it('rejects onboarding writes until email verification completes', async () => {
    const t = convexTest(schema, modules);
    const email = 'unverified@example.com';
    const userId = await t.run((ctx) => ctx.db.insert('users', { email, name: 'Unverified User' }));
    const authenticated = t.withIdentity({
      subject: `${userId}|session-id`,
      email,
      name: 'Unverified User',
    });

    await expect(
      authenticated.mutation(api.users.mutations.update, { displayName: 'Unverified User' }),
    ).rejects.toThrow('EMAIL_NOT_VERIFIED');
    await expect(
      authenticated.mutation(api.accounts.mutations.create, {
        name: 'Cash',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
      }),
    ).rejects.toThrow('EMAIL_NOT_VERIFIED');
  });

  it('resolves Convex Auth session subjects to profile users', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        email: 'auth-session@example.com',
        name: 'Auth Session User',
      }),
    );
    const authenticated = t.withIdentity({
      subject: `${userId}|session-id`,
      email: 'auth-session@example.com',
      name: 'Auth Session User',
    });

    expect(await authenticated.query(api.users.queries.current, {})).toMatchObject({
      _id: userId,
    });
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Auth Session Wallet',
      type: 'wallet',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    expect(await authenticated.query(api.accounts.queries.list, {})).toMatchObject([
      { id: accountId, name: 'Auth Session Wallet' },
    ]);
  });

  it('persists a custom account type and rejects an unnamed custom type', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        email: 'custom-type@example.com',
        name: 'Custom Type User',
      }),
    );
    const authenticated = t.withIdentity({
      subject: `${userId}|session-id`,
      email: 'custom-type@example.com',
    });
    const draft = {
      name: 'Brokerage',
      type: 'other' as const,
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    };
    await expect(
      authenticated.mutation(api.accounts.mutations.create, {
        ...draft,
        customType: '  Investment  ',
      }),
    ).resolves.toBeTruthy();
    expect(await authenticated.query(api.accounts.queries.list, {})).toMatchObject([
      { name: 'Brokerage', type: 'other', customType: 'Investment' },
    ]);
    await expect(
      authenticated.mutation(api.accounts.mutations.create, { ...draft, customType: '   ' }),
    ).rejects.toThrow('INVALID_ACCOUNT');
  });

  it('resolves usernames through a non-public login lookup', async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'username-login-user',
        email: 'login-user@example.com',
        name: 'Login User',
        username: 'neeraj',
      }),
    );

    await expect(
      t.query(internal.users.queries.loginEmailForUsername, { username: '@NEERAJ' }),
    ).resolves.toBe('login-user@example.com');
  });

  it('returns actionable errors for existing accounts and incorrect passwords', async () => {
    const t = convexTest(schema, modules);
    const email = 'auth-errors@example.com';
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        email,
        name: 'Existing User',
      }),
    );
    const secret = await new Scrypt().hash('correct-runtime-password');
    await t.run((ctx) =>
      ctx.db.insert('authAccounts', {
        userId,
        provider: 'password',
        providerAccountId: email,
        secret,
        emailVerified: '1',
      }),
    );

    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { email, password: 'another-runtime-password', flow: 'signUp' },
      }),
    ).rejects.toMatchObject({ data: { code: 'ACCOUNT_EXISTS' } });
    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { email, password: 'incorrect-runtime-password', flow: 'signIn' },
      }),
    ).rejects.toMatchObject({ data: { code: 'INVALID_CREDENTIALS' } });
  });

  it('skips email OTP and accepts password sign-in by default', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        email: 'password-only@example.com',
        emailVerificationTime: 1,
        name: 'Password Only User',
        username: 'passwordonly',
      }),
    );
    const secret = await new Scrypt().hash('runtime-test-password');
    await t.run((ctx) =>
      ctx.db.insert('authAccounts', {
        userId,
        provider: 'password',
        providerAccountId: 'password-only@example.com',
        secret,
        emailVerified: '1',
      }),
    );
    const authenticated = t.withIdentity({
      subject: `${userId}|session-id`,
      email: 'password-only@example.com',
      name: 'Password Only User',
    });
    const previousPrivateKey = process.env.JWT_PRIVATE_KEY;
    const previousSiteUrl = process.env.CONVEX_SITE_URL;
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.CONVEX_SITE_URL = 'https://unit-test.convex.site';
    const sendEmail = vi.fn();
    vi.stubGlobal('fetch', sendEmail);
    try {
      await expect(authenticated.query(api.users.queries.securityPreferences, {})).resolves.toEqual(
        { twoFactorEnabled: false },
      );
      await expect(
        t.action(api.auth.requestEmailTwoFactor, {
          identifier: '@PASSWORDONLY',
          password: 'runtime-test-password',
        }),
      ).resolves.toEqual({
        status: 'two-factor-disabled',
        email: 'password-only@example.com',
      });
      expect(sendEmail).not.toHaveBeenCalled();

      const result = await t.action(api.auth.signIn, {
        provider: 'password',
        params: {
          email: '@PASSWORDONLY',
          password: 'runtime-test-password',
          flow: 'signIn',
        },
      });
      expect(result.tokens).toBeTruthy();

      await expect(
        authenticated.mutation(api.users.mutations.setTwoFactorEnabled, { enabled: true }),
      ).resolves.toEqual({ twoFactorEnabled: true });
      await expect(authenticated.query(api.users.queries.securityPreferences, {})).resolves.toEqual(
        { twoFactorEnabled: true },
      );
    } finally {
      vi.unstubAllGlobals();
      if (previousPrivateKey === undefined) delete process.env.JWT_PRIVATE_KEY;
      else process.env.JWT_PRIVATE_KEY = previousPrivateKey;
      if (previousSiteUrl === undefined) delete process.env.CONVEX_SITE_URL;
      else process.env.CONVEX_SITE_URL = previousSiteUrl;
    }
  });

  it('enables email two-factor only when opted into during signup', async () => {
    const t = convexTest(schema, modules);
    const previousPrivateKey = process.env.JWT_PRIVATE_KEY;
    const previousSiteUrl = process.env.CONVEX_SITE_URL;
    const previousSite = process.env.SITE_URL;
    const previousResendKey = process.env.AUTH_RESEND_KEY;
    const previousEmailFrom = process.env.AUTH_EMAIL_FROM;
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.CONVEX_SITE_URL = 'https://unit-test.convex.site';
    process.env.SITE_URL = 'http://localhost:3018';
    process.env.AUTH_RESEND_KEY = 're_test_key';
    process.env.AUTH_EMAIL_FROM = 'Finapp <mail@example.com>';
    const resendFetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', resendFetch);
    const defaultEmail = 'signup-default@example.com';
    const optedInEmail = 'signup-opted-in@example.com';
    try {
      for (const [email, optedIn] of [
        [defaultEmail, false],
        [optedInEmail, true],
      ] as const) {
        const params = {
          email,
          password: 'runtime-test-password',
          flow: 'signUp',
          ...(optedIn ? { twoFactorEnabled: 'true' } : {}),
        };
        await t.action(api.auth.signIn, { provider: 'password', params });
      }

      await t.run(async (ctx) => {
        for (const email of [defaultEmail, optedInEmail]) {
          const user = await ctx.db
            .query('users')
            .withIndex('email', (query) => query.eq('email', email))
            .unique();
          if (!user) throw new Error(`Missing signup user ${email}`);
          const account = await ctx.db
            .query('authAccounts')
            .withIndex('userIdAndProvider', (query) =>
              query.eq('userId', user._id).eq('provider', 'password'),
            )
            .unique();
          if (!account) throw new Error(`Missing password account ${email}`);
          await ctx.db.patch(user._id, { emailVerificationTime: Date.now() });
          await ctx.db.patch(account._id, { emailVerified: email });
        }
      });

      const emailCountAfterSignup = resendFetch.mock.calls.length;
      await expect(
        t.action(api.auth.requestEmailTwoFactor, {
          identifier: defaultEmail,
          password: 'runtime-test-password',
        }),
      ).resolves.toMatchObject({ status: 'two-factor-disabled' });
      expect(resendFetch).toHaveBeenCalledTimes(emailCountAfterSignup);

      const challenge = await t.action(api.auth.requestEmailTwoFactor, {
        identifier: optedInEmail,
        password: 'runtime-test-password',
      });
      expect(challenge.status).toBe('code-sent');
      expect(resendFetch).toHaveBeenCalledTimes(emailCountAfterSignup + 1);
    } finally {
      vi.unstubAllGlobals();
      if (previousPrivateKey === undefined) delete process.env.JWT_PRIVATE_KEY;
      else process.env.JWT_PRIVATE_KEY = previousPrivateKey;
      if (previousSiteUrl === undefined) delete process.env.CONVEX_SITE_URL;
      else process.env.CONVEX_SITE_URL = previousSiteUrl;
      if (previousSite === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = previousSite;
      if (previousResendKey === undefined) delete process.env.AUTH_RESEND_KEY;
      else process.env.AUTH_RESEND_KEY = previousResendKey;
      if (previousEmailFrom === undefined) delete process.env.AUTH_EMAIL_FROM;
      else process.env.AUTH_EMAIL_FROM = previousEmailFrom;
    }
  });

  it('requires a single-use email second factor for password sign-in', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        email: 'login-user@example.com',
        emailVerificationTime: 1,
        name: 'Login User',
        username: 'neeraj',
      }),
    );
    await t.run((ctx) =>
      ctx.db.insert('userSettings', {
        userId,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: {},
        appLockPreferences: { enabled: false, fallback: 'device-pin' },
        twoFactorEnabled: true,
        updatedAt: Date.now(),
      }),
    );
    const secret = await new Scrypt().hash('runtime-test-password');
    await t.run((ctx) =>
      ctx.db.insert('authAccounts', {
        userId,
        provider: 'password',
        providerAccountId: 'login-user@example.com',
        secret,
        emailVerified: '1',
      }),
    );

    const previousPrivateKey = process.env.JWT_PRIVATE_KEY;
    const previousSiteUrl = process.env.CONVEX_SITE_URL;
    const previousResendKey = process.env.AUTH_RESEND_KEY;
    const previousEmailFrom = process.env.AUTH_EMAIL_FROM;
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.CONVEX_SITE_URL = 'https://unit-test.convex.site';
    process.env.AUTH_RESEND_KEY = 're_test_key';
    process.env.AUTH_EMAIL_FROM = 'Finapp <mail@example.com>';
    const resendFetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', resendFetch);
    try {
      const challenge = await t.action(api.auth.requestEmailTwoFactor, {
        identifier: '@NEERAJ',
        password: 'runtime-test-password',
      });
      expect(challenge.status).toBe('code-sent');
      if (challenge.status !== 'code-sent') throw new Error('Expected a second-factor challenge.');

      const payload = JSON.parse(resendFetch.mock.calls[0]![1]!.body as string);
      expect(payload.to).toEqual(['login-user@example.com']);
      const code = payload.text.match(/\b(\d{6})\b/)?.[1];
      expect(code).toMatch(/^\d{6}$/);
      if (!code) throw new Error('The email did not contain a code.');

      const params = {
        provider: 'password',
        params: {
          challengeId: challenge.challengeId,
          code,
          flow: 'twoFactorVerification',
        },
      } as const;
      const result = await t.action(api.auth.signIn, params);
      expect(result.tokens).toBeTruthy();
      const replay = await t.action(api.auth.signIn, params);
      expect(replay.tokens).toBeNull();

      await expect(
        t.action(api.auth.signIn, {
          provider: 'password',
          params: {
            email: '@NEERAJ',
            password: 'runtime-test-password',
            flow: 'signIn',
          },
        }),
      ).rejects.toThrow('Use the email second-factor sign-in flow.');
      await expect(
        t.action(api.auth.signIn, {
          provider: 'password',
          params: { email: 'login-user@example.com', code: '123456', flow: 'email-verification' },
        }),
      ).rejects.toThrow('Email is already verified.');
    } finally {
      vi.unstubAllGlobals();
      if (previousPrivateKey === undefined) delete process.env.JWT_PRIVATE_KEY;
      else process.env.JWT_PRIVATE_KEY = previousPrivateKey;
      if (previousSiteUrl === undefined) delete process.env.CONVEX_SITE_URL;
      else process.env.CONVEX_SITE_URL = previousSiteUrl;
      if (previousResendKey === undefined) delete process.env.AUTH_RESEND_KEY;
      else process.env.AUTH_RESEND_KEY = previousResendKey;
      if (previousEmailFrom === undefined) delete process.env.AUTH_EMAIL_FROM;
      else process.env.AUTH_EMAIL_FROM = previousEmailFrom;
    }
  });

  it('requires verified identity and a fresh single-use OTP to reset app lock', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        email: 'lock@example.com',
        emailVerificationTime: 1,
        name: 'Lock User',
      }),
    );
    const authenticated = t.withIdentity({
      subject: `${userId}|session-id`,
      email: 'lock@example.com',
      name: 'Lock User',
    });
    const previousKey = process.env.AUTH_RESEND_KEY;
    const previousFrom = process.env.AUTH_EMAIL_FROM;
    process.env.AUTH_RESEND_KEY = 're_test_key';
    process.env.AUTH_EMAIL_FROM = 'Finapp <mail@example.com>';
    const email = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', email);
    try {
      await expect(t.action(api.auth.requestAppLockReset, {})).rejects.toThrow();
      const { challengeId } = await authenticated.action(api.auth.requestAppLockReset, {});
      expect(JSON.parse(email.mock.calls[0]![1]!.body as string).to).toEqual(['lock@example.com']);
      const code = (JSON.parse(email.mock.calls[0]![1]!.body as string).text as string).match(
        /\b(\d{6})\b/,
      )?.[1];
      expect(code).toMatch(/^\d{6}$/);
      if (!code) throw new Error('Reset email did not contain a code.');
      expect(
        await authenticated.action(api.auth.verifyAppLockReset, {
          challengeId,
          code: code === '000000' ? '111111' : '000000',
        }),
      ).toMatchObject({ verified: false });
      expect(
        await authenticated.action(api.auth.verifyAppLockReset, { challengeId, code }),
      ).toMatchObject({ verified: true, userId });
      expect(
        await authenticated.action(api.auth.verifyAppLockReset, { challengeId, code }),
      ).toMatchObject({ verified: false });
      expect(
        await t.run((ctx) =>
          ctx.db
            .query('notifications')
            .withIndex('by_recipient_createdAt', (query) => query.eq('recipientId', userId))
            .collect(),
        ),
      ).toMatchObject([{ type: 'security', title: 'Email recovery code verified' }]);
      await t.run(async (ctx) => {
        const challenge = await ctx.db
          .query('appLockResetChallenges')
          .withIndex('by_user', (query) => query.eq('userId', userId))
          .unique();
        if (!challenge) throw new Error('Missing challenge.');
        await ctx.db.patch(challenge._id, { createdAt: Date.now() - 31_000 });
      });
      const expired = await authenticated.action(api.auth.requestAppLockReset, {});
      const expiredCode = (
        JSON.parse(email.mock.calls[1]![1]!.body as string).text as string
      ).match(/\b(\d{6})\b/)?.[1];
      if (!expiredCode) throw new Error('Second reset email did not contain a code.');
      await t.run(async (ctx) => {
        const challenge = await ctx.db
          .query('appLockResetChallenges')
          .withIndex('by_user', (query) => query.eq('userId', userId))
          .unique();
        if (!challenge) throw new Error('Missing challenge.');
        await ctx.db.patch(challenge._id, { expiresAt: Date.now() - 1 });
      });
      expect(
        await authenticated.action(api.auth.verifyAppLockReset, {
          challengeId: expired.challengeId,
          code: expiredCode,
        }),
      ).toMatchObject({ verified: false });
      expect(
        await t.run((ctx) =>
          ctx.db
            .query('notifications')
            .withIndex('by_recipient_createdAt', (query) => query.eq('recipientId', userId))
            .collect(),
        ),
      ).toHaveLength(1);

      await t.run(async (ctx) => {
        await ctx.db.patch(userId, { emailVerificationTime: undefined });
      });
      await expect(authenticated.action(api.auth.requestAppLockReset, {})).rejects.toThrow(
        'verified email',
      );
    } finally {
      vi.unstubAllGlobals();
      if (previousKey === undefined) delete process.env.AUTH_RESEND_KEY;
      else process.env.AUTH_RESEND_KEY = previousKey;
      if (previousFrom === undefined) delete process.env.AUTH_EMAIL_FROM;
      else process.env.AUTH_EMAIL_FROM = previousFrom;
    }
  });

  it('locks an email second-factor challenge after five wrong codes', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        email: 'locked@example.com',
        emailVerificationTime: 1,
        name: 'Locked User',
      }),
    );
    const challengeIdHash = 'challenge-id-hash';
    await t.mutation(internal.authEmailChallenges.create, {
      userId,
      challengeIdHash,
      codeHash: 'correct-code-hash',
      now: Date.now(),
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await t.mutation(internal.authEmailChallenges.consume, {
        challengeIdHash,
        codeHash: 'wrong-code-hash',
        now: Date.now(),
      });
    }
    await expect(
      t.mutation(internal.authEmailChallenges.consume, {
        challengeIdHash,
        codeHash: 'correct-code-hash',
        now: Date.now(),
      }),
    ).resolves.toBeNull();
  });

  it('runs the account and category mutation lifecycles', async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
      }),
    );
    const authenticated = t.withIdentity(identity);

    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'HDFC',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 125000n,
      isIncludedInTotal: true,
    });
    expect(await authenticated.query(api.accounts.queries.list, {})).toMatchObject([
      { id: accountId, name: 'HDFC', currency: 'INR', balanceMinor: 125000n },
    ]);

    const categoryId = await authenticated.mutation(api.categories.mutations.create, {
      name: 'Food',
    });
    const createdCategories = await authenticated.query(api.categories.queries.list, {});
    expect(createdCategories).toMatchObject([{ _id: categoryId, name: 'Food', isSystem: false }]);
    expect(createdCategories[0]).not.toHaveProperty('kind');
    await authenticated.mutation(api.categories.mutations.rename, {
      categoryId,
      name: 'Groceries',
    });
    expect(await authenticated.query(api.categories.queries.list, {})).toMatchObject([
      { _id: categoryId, name: 'Groceries' },
    ]);

    await authenticated.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'expense',
      categoryId,
    });
    await authenticated.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'income',
      categoryId,
    });
    expect(await authenticated.mutation(api.categories.mutations.archive, { categoryId })).toBe(
      categoryId,
    );
    const categories = await authenticated.query(api.categories.queries.list, {});
    expect(categories).toEqual([]);
    const archivedUser = await authenticated.query(api.users.queries.current, {});
    expect(archivedUser?.defaultExpenseCategoryId).toBeUndefined();
    expect(archivedUser?.defaultIncomeCategoryId).toBeUndefined();

    await authenticated.mutation(api.users.mutations.setDefaultAccount, { accountId });
    expect(await authenticated.mutation(api.accounts.mutations.archive, { accountId })).toBe(
      accountId,
    );
    expect(await authenticated.query(api.accounts.queries.list, {})).toEqual([]);
    expect(
      (await authenticated.query(api.users.queries.current, {}))?.defaultAccountId,
    ).toBeUndefined();
  });

  it('persists defaults and limits while isolating monthly spending by owner', async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      });
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'other-owner',
        email: 'other-owner@example.com',
        defaultCurrency: 'INR',
      });
    });
    const owner = t.withIdentity(identity);
    const other = t.withIdentity({ subject: 'other-owner', email: 'other-owner@example.com' });
    const accountId = await owner.mutation(api.accounts.mutations.create, {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 100000n,
      isIncludedInTotal: true,
    });
    const categoryId = await owner.mutation(api.categories.mutations.create, {
      name: 'Groceries',
    });
    await owner.mutation(api.users.mutations.setDefaultAccount, { accountId });
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'expense',
      categoryId,
    });
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'income',
      categoryId,
    });
    await owner.mutation(api.categories.mutations.setIcon, { categoryId, icon: '🛒' });
    expect((await owner.query(api.categories.queries.detail, { categoryId }))?.category.icon).toBe(
      '🛒',
    );
    await expect(
      other.mutation(api.categories.mutations.setIcon, { categoryId, icon: '🚕' }),
    ).rejects.toThrow('INVALID_CATEGORY');
    await owner.mutation(api.categories.mutations.setLimit, {
      categoryId,
      amountMinor: 50000n,
      currency: 'INR',
    });
    expect(await owner.query(api.users.queries.current, {})).toMatchObject({
      defaultAccountId: accountId,
      defaultExpenseCategoryId: categoryId,
      defaultIncomeCategoryId: categoryId,
    });
    await expect(
      other.mutation(api.categories.mutations.setLimit, {
        categoryId,
        amountMinor: 100n,
        currency: 'INR',
      }),
    ).rejects.toThrow('INVALID_CATEGORY');

    const now = new Date();
    const previousMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15);
    for (const [amountMinor, occurredAt, clientMutationId] of [
      [25000n, now.getTime(), 'this-month'],
      [60000n, previousMonth, 'previous-month'],
    ] as const) {
      await owner.mutation(api.transactions.mutations.create, {
        accountId,
        categoryId,
        type: 'expense',
        amountMinor,
        currency: 'INR',
        title: 'Groceries',
        occurredAt,
        clientMutationId,
      });
    }
    await owner.mutation(api.transactions.mutations.create, {
      accountId,
      categoryId,
      type: 'income',
      amountMinor: 12000n,
      currency: 'INR',
      title: 'Refund',
      occurredAt: Date.now(),
      clientMutationId: 'same-category-income',
    });
    const detail = await owner.query(api.categories.queries.detail, { categoryId });
    expect(detail?.monthSpentMinor).toBe(25000n);
    expect(detail?.monthReceivedMinor).toBe(12000n);
    expect(detail?.category.monthlyLimitMinor).toBe(50000n);
    expect(detail?.transactions).toHaveLength(3);
    const categoryOverview = await owner.query(api.categories.queries.overview, {});
    expect(categoryOverview.find((item) => item._id === categoryId)).toMatchObject({
      icon: '🛒',
      monthSpentMinor: 25000n,
      monthReceivedMinor: 12000n,
      monthCurrency: 'INR',
    });
    expect(await other.query(api.categories.queries.detail, { categoryId })).toBeNull();
    expect(await owner.query(api.accounts.queries.list, {})).toMatchObject([
      { id: accountId, balanceMinor: 27000n },
    ]);
    const startAt = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const endAt = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
    const summary = await owner.query(api.dashboard.queries.summary, { startAt, endAt });
    expect(summary?.spentMinor).toBe(25000n);
    expect(summary?.chart.reduce((total, value) => total + value, 0)).toBe(250);
    expect(summary?.recent).toHaveLength(3);
    expect((await other.query(api.dashboard.queries.summary, { startAt, endAt }))?.spentMinor).toBe(
      0n,
    );
    const analyticsStartAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const analyticsEndAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const previousStartAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
    const analyticsRange = {
      period: 'month' as const,
      startAt: analyticsStartAt,
      endAt: analyticsEndAt,
      previousStartAt,
    };
    expect(await owner.query(api.analytics.queries.summary, analyticsRange)).toMatchObject({
      currency: 'INR',
      spentMinor: 25000n,
      previousSpentMinor: 60000n,
      categoryBreakdown: [{ label: 'Groceries', amountMinor: 25000n }],
    });
    expect((await other.query(api.analytics.queries.summary, analyticsRange))?.spentMinor).toBe(0n);
    await owner.mutation(api.categories.mutations.setLimit, { categoryId, amountMinor: null });
    await owner.mutation(api.users.mutations.setDefaultCategory, {
      transactionType: 'expense',
      categoryId: null,
    });
    expect(
      (await owner.query(api.categories.queries.detail, { categoryId }))?.category
        .monthlyLimitMinor,
    ).toBeUndefined();
    expect(
      (await owner.query(api.users.queries.current, {}))?.defaultExpenseCategoryId,
    ).toBeUndefined();
    expect((await owner.query(api.users.queries.current, {}))?.defaultIncomeCategoryId).toBe(
      categoryId,
    );
  });
  it('bounds dashboard summary totals to the requested window while keeping global active recent rows', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      }),
    );
    const owner = t.withIdentity(identity);
    const accountId = await owner.mutation(api.accounts.mutations.create, {
      name: 'Main account',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000n,
      isIncludedInTotal: true,
    });
    const day = 86_400_000;
    const startAt = Date.UTC(2026, 4, 1);
    const endAt = startAt + 30 * day;

    await t.run(async (ctx) => {
      const insertTx = (overrides: {
        title: string;
        type: 'expense' | 'income' | 'refund';
        amountMinor: bigint;
        currency?: string;
        occurredAt: number;
        status?: 'pending' | 'posted' | 'voided';
        deletedAt?: number;
      }) =>
        ctx.db.insert('transactions', {
          ownerId: userId,
          accountId,
          type: overrides.type,
          amountMinor: overrides.amountMinor,
          currency: overrides.currency ?? 'INR',
          title: overrides.title,
          occurredAt: overrides.occurredAt,
          status: overrides.status ?? 'posted',
          createdAt: overrides.occurredAt,
          updatedAt: overrides.occurredAt,
          ...(overrides.deletedAt !== undefined ? { deletedAt: overrides.deletedAt } : {}),
        });

      await insertTx({
        title: 'older-before-window',
        type: 'expense',
        amountMinor: 50000n,
        occurredAt: startAt - 5 * day,
      });
      await insertTx({
        title: 'window-start-expense',
        type: 'expense',
        amountMinor: 15000n,
        occurredAt: startAt,
      });
      await insertTx({
        title: 'window-refund',
        type: 'refund',
        amountMinor: 5000n,
        occurredAt: startAt + 10 * day,
      });
      await insertTx({
        title: 'window-income',
        type: 'income',
        amountMinor: 40000n,
        occurredAt: startAt + 12 * day,
      });
      await insertTx({
        title: 'window-pending',
        type: 'expense',
        amountMinor: 9999n,
        occurredAt: startAt + 14 * day,
        status: 'pending',
      });
      await insertTx({
        title: 'window-voided',
        type: 'expense',
        amountMinor: 8888n,
        occurredAt: startAt + 15 * day,
        status: 'voided',
      });
      await insertTx({
        title: 'window-deleted',
        type: 'expense',
        amountMinor: 7777n,
        occurredAt: startAt + 16 * day,
        deletedAt: startAt + 17 * day,
      });
      await insertTx({
        title: 'window-usd-expense',
        type: 'expense',
        amountMinor: 5000n,
        currency: 'USD',
        occurredAt: startAt + 20 * day,
      });
      await insertTx({
        title: 'at-end-boundary',
        type: 'expense',
        amountMinor: 20000n,
        occurredAt: endAt,
      });
      await insertTx({
        title: 'after-window-newest',
        type: 'expense',
        amountMinor: 30000n,
        occurredAt: endAt + 2 * day,
      });
      await insertTx({
        title: 'newest-pending-skipped',
        type: 'expense',
        amountMinor: 1111n,
        occurredAt: endAt + 3 * day,
        status: 'pending',
      });
      await insertTx({
        title: 'newest-deleted-skipped',
        type: 'expense',
        amountMinor: 2222n,
        occurredAt: endAt + 4 * day,
        deletedAt: endAt + 5 * day,
      });
    });

    const summary = await owner.query(api.dashboard.queries.summary, { startAt, endAt });
    expect(summary?.currency).toBe('INR');
    expect(summary?.incomeMinor).toBe(40000n);
    expect(summary?.spentMinor).toBe(10000n);
    expect(summary?.chart.reduce((total, value) => total + value, 0)).toBe(100);
    expect(summary?.recent.map((row) => row.title)).toEqual([
      'after-window-newest',
      'at-end-boundary',
      'window-usd-expense',
      'window-income',
    ]);

    const historical = await owner.query(api.dashboard.queries.summary, {
      startAt: startAt - 60 * day,
      endAt: startAt - 30 * day,
    });
    expect(historical?.incomeMinor).toBe(0n);
    expect(historical?.spentMinor).toBe(0n);
    expect(historical?.chart).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(historical?.recent.map((row) => row.title)).toEqual([
      'after-window-newest',
      'at-end-boundary',
      'window-usd-expense',
      'window-income',
    ]);

    await expect(
      owner.query(api.dashboard.queries.summary, { startAt: endAt, endAt: startAt }),
    ).rejects.toThrow('INVALID_DATE_RANGE');
  });
  it('keeps account detail and lifecycle actions owner-scoped', async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      }),
    );
    const owner = t.withIdentity(identity);
    const other = t.withIdentity({ subject: 'other-owner', email: 'other@example.com' });
    const accountId = await owner.mutation(api.accounts.mutations.create, {
      name: 'Daily account',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 10000n,
      isIncludedInTotal: true,
    });
    await owner.mutation(api.transactions.mutations.create, {
      accountId,
      type: 'expense',
      amountMinor: 2500n,
      currency: 'INR',
      title: 'Groceries',
      occurredAt: Date.now(),
      clientMutationId: 'account-detail-expense',
    });

    expect(await owner.query(api.accounts.queries.detail, { accountId })).toMatchObject({
      account: { name: 'Daily account' },
      balanceMinor: 7500n,
    });
    await expect(other.query(api.accounts.queries.detail, { accountId })).resolves.toBeNull();
    await expect(
      other.mutation(api.accounts.mutations.rename, { accountId, name: 'Stolen' }),
    ).rejects.toThrow('ACCOUNT_UNAVAILABLE');
    await owner.mutation(api.accounts.mutations.rename, { accountId, name: 'Everyday' });
    expect((await owner.query(api.accounts.queries.detail, { accountId }))?.account.name).toBe(
      'Everyday',
    );
    await owner.mutation(api.accounts.mutations.archive, { accountId });
    expect(await owner.query(api.accounts.queries.list, {})).toEqual([]);
  });
  it('tracks category limit usage per owner and clears the limit', async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      });
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'other-budget-owner',
        email: 'other-budget@example.com',
        defaultCurrency: 'INR',
      });
    });
    const owner = t.withIdentity(identity);
    const other = t.withIdentity({
      subject: 'other-budget-owner',
      email: 'other-budget@example.com',
    });
    const accountId = await owner.mutation(api.accounts.mutations.create, {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 100000n,
      isIncludedInTotal: true,
    });
    const categoryId = await owner.mutation(api.categories.mutations.create, {
      name: 'Groceries',
    });
    await owner.mutation(api.categories.mutations.setLimit, {
      categoryId,
      amountMinor: 30000n,
      currency: 'INR',
    });
    await owner.mutation(api.transactions.mutations.create, {
      accountId,
      categoryId,
      type: 'expense',
      amountMinor: 7500n,
      currency: 'INR',
      title: 'Market',
      occurredAt: Date.now(),
      clientMutationId: 'budget-market-expense',
    });
    await owner.mutation(api.transactions.mutations.create, {
      accountId,
      categoryId,
      type: 'income',
      amountMinor: 5000n,
      currency: 'INR',
      title: 'Refund',
      occurredAt: Date.now(),
      clientMutationId: 'budget-category-income',
    });
    expect(await owner.query(api.categories.queries.limits, {})).toMatchObject([
      {
        categoryId,
        limitMinor: 30000n,
        spentMinor: 7500n,
        remainingMinor: 22500n,
        percentUsed: 25,
        alertPercent: 80,
        status: 'normal',
      },
    ]);
    expect(await other.query(api.categories.queries.limits, {})).toEqual([]);
    await owner.mutation(api.categories.mutations.setLimit, { categoryId, amountMinor: null });
    expect(await owner.query(api.categories.queries.limits, {})).toEqual([]);
  });

  it('persists a transaction and rejects replayed client mutation IDs', async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
      }),
    );
    const authenticated = t.withIdentity(identity);
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });

    const input = {
      accountId,
      type: 'expense' as const,
      amountMinor: 42000n,
      currency: 'INR',
      title: 'Dinner',
      merchant: 'Local kitchen',
      occurredAt: Date.UTC(2026, 7, 27),
      clientMutationId: 'runtime-transaction-1',
    };
    const transactionId = await authenticated.mutation(api.transactions.mutations.create, input);
    const transferAccountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Savings',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const transferId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId,
      transferAccountId,
      type: 'transfer',
      amountMinor: 10000n,
      currency: 'INR',
      title: 'Move to savings',
      occurredAt: Date.UTC(2026, 7, 27),
      clientMutationId: 'runtime-transfer-1',
    });
    expect(await t.run((ctx) => ctx.db.get(transferId))).toMatchObject({
      accountId,
      transferAccountId,
      type: 'transfer',
      amountMinor: 10000n,
      status: 'posted',
    });
    expect(transactionId).toEqual(expect.any(String));
    await expect(authenticated.mutation(api.transactions.mutations.create, input)).resolves.toBe(
      transactionId,
    );

    const transaction = await t.run((ctx) => ctx.db.get(transactionId));
    expect(transaction).toMatchObject({
      ownerId: expect.any(String),
      accountId,
      type: 'expense',
      amountMinor: 42000n,
      status: 'posted',
      title: 'Dinner',
    });
  });
  it('updates only owned transactions, preserves validated ledger fields, and replays edits safely', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
      }),
    );
    const otherIdentity = {
      subject: 'other-runtime-user',
      email: 'other-runtime@example.com',
      name: 'Other',
    };
    await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: otherIdentity.subject,
        email: otherIdentity.email,
        name: otherIdentity.name,
      }),
    );
    const authenticated = t.withIdentity(identity);
    const other = t.withIdentity(otherIdentity);
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'Cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const categoryId = await authenticated.mutation(api.categories.mutations.create, {
      name: 'Meals',
      icon: '🍜',
    });
    const transactionId = await authenticated.mutation(api.transactions.mutations.create, {
      accountId,
      categoryId,
      type: 'expense',
      amountMinor: 2400n,
      currency: 'INR',
      title: 'Lunch',
      occurredAt: Date.UTC(2026, 8, 20),
      clientMutationId: 'runtime-edit-create',
    });
    const otherAccountId = await other.mutation(api.accounts.mutations.create, {
      name: 'Other cash',
      type: 'cash',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
    });
    const otherTransactionId = await other.mutation(api.transactions.mutations.create, {
      accountId: otherAccountId,
      type: 'expense',
      amountMinor: 900n,
      currency: 'INR',
      title: 'Private',
      occurredAt: Date.UTC(2026, 8, 18),
      clientMutationId: 'runtime-other-create',
    });
    const edit = {
      transactionId,
      accountId,
      categoryId,
      type: 'income' as const,
      amountMinor: 1177n,
      currency: 'INR',
      title: 'Refund from lunch',
      merchant: 'Cafe',
      note: 'Updated note',
      occurredAt: Date.UTC(2026, 8, 21),
      hasTime: true,
      clientMutationId: 'runtime-edit-1',
    };
    await expect(authenticated.mutation(api.transactions.mutations.update, edit)).resolves.toBe(
      transactionId,
    );
    const changed = await t.run((ctx) => ctx.db.get(transactionId));
    expect(changed).toMatchObject({
      ownerId: userId,
      accountId,
      categoryId,
      type: 'income',
      amountMinor: 1177n,
      title: 'Refund from lunch',
      merchant: 'Cafe',
      note: 'Updated note',
      occurredAt: Date.UTC(2026, 8, 21),
      hasTime: true,
      status: 'posted',
    });
    await expect(
      authenticated.mutation(api.transactions.mutations.update, {
        ...edit,
        title: 'Changed after replay',
        clientMutationId: 'runtime-edit-1',
      }),
    ).resolves.toBe(transactionId);
    await expect(
      authenticated.mutation(api.transactions.mutations.update, {
        ...edit,
        transactionId: otherTransactionId,
        clientMutationId: 'runtime-edit-other',
      }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
    await expect(
      authenticated.mutation(api.transactions.mutations.update, {
        ...edit,
        categoryId: undefined,
        type: 'transfer',
        clientMutationId: 'runtime-edit-invalid-transfer',
      }),
    ).rejects.toThrow('INVALID_CURRENCY');
    await expect(
      authenticated.mutation(api.transactions.mutations.update, {
        ...edit,
        occurredAt: Number.MAX_SAFE_INTEGER + 1,
        clientMutationId: 'runtime-edit-invalid-date',
      }),
    ).rejects.toThrow('INVALID_TRANSACTION');
    expect(await t.run((ctx) => ctx.db.get(transactionId))).toMatchObject({
      occurredAt: Date.UTC(2026, 8, 21),
      amountMinor: 1177n,
    });
  });
  it('updates profile identity and discovers tagged users', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        phone: '+919876543210',
        phoneVerificationTime: 1234,
      }),
    );
    await t.run((ctx) =>
      ctx.db.insert('userSettings', {
        userId,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'dark',
        notificationPreferences: {},
        appLockPreferences: { enabled: false, fallback: 'device-pin' },
        updatedAt: Date.now(),
      }),
    );
    const otherUserId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'other-runtime-user',
        email: 'rahul@example.com',
        name: 'Rahul',
        username: 'rahul_42',
        accent: 'blue',
      }),
    );
    const authenticated = t.withIdentity(identity);

    const usernameUpdated = await authenticated.mutation(api.users.mutations.update, {
      username: '@Neeraj_27',
      accent: '#B7FF4A',
    });
    expect(usernameUpdated).toMatchObject({
      username: 'neeraj_27',
      accent: '#B7FF4A',
      phone: '+919876543210',
      phoneVerificationTime: 1234,
    });
    const updated = await authenticated.mutation(api.users.mutations.update, {
      phone: '+91 (98765) 43210',
      defaultCurrency: 'USD',
      timezone: 'Asia/Kolkata',
    });
    expect(updated).toMatchObject({
      _id: userId,
      username: 'neeraj_27',
      accent: '#B7FF4A',
      phone: '+919876543210',
      phoneVerificationTime: 1234,
      defaultCurrency: 'USD',
      timezone: 'Asia/Kolkata',
    });
    expect(await authenticated.query(api.users.queries.current, {})).toMatchObject({
      username: 'neeraj_27',
      accent: '#B7FF4A',
      phone: '+919876543210',
      defaultCurrency: 'USD',
      timezone: 'Asia/Kolkata',
    });
    const otherAuthenticated = t.withIdentity({
      subject: 'other-runtime-user',
      email: 'rahul@example.com',
    });
    expect(await otherAuthenticated.query(api.users.queries.current, {})).toMatchObject({
      username: 'rahul_42',
      accent: 'blue',
    });
    const restoredSession = t.withIdentity(identity);
    expect(await restoredSession.query(api.users.queries.current, {})).toMatchObject({
      username: 'neeraj_27',
      accent: '#B7FF4A',
    });
    expect(await t.run((ctx) => ctx.db.get(userId))).toMatchObject({
      username: 'neeraj_27',
      accent: '#B7FF4A',
      defaultCurrency: 'USD',
    });
    const updatedSettings = await t.run((ctx) =>
      ctx.db
        .query('userSettings')
        .withIndex('by_user', (query) => query.eq('userId', userId))
        .unique(),
    );
    expect(updatedSettings).toMatchObject({
      currency: 'USD',
      timezone: 'Asia/Kolkata',
    });
    await expect(
      authenticated.mutation(api.users.mutations.update, {
        timezone: 'Mars/Olympus_Mons',
      }),
    ).rejects.toThrow('INVALID_TIMEZONE');
    expect(await authenticated.query(api.users.queries.search, { query: '@rah' })).toEqual([
      {
        id: otherUserId,
        displayName: 'Rahul',
        username: 'rahul_42',
        avatarUrl: undefined,
      },
    ]);
    await expect(
      authenticated.mutation(api.users.mutations.update, { username: '@rahul_42' }),
    ).rejects.toThrow('USERNAME_TAKEN');

    const changedPhone = (await authenticated.mutation(api.users.mutations.update, {
      phone: '+91 99999 88888',
    })) as { phone?: string; phoneVerificationTime?: number };
    expect(changedPhone.phone).toBe('+919999988888');
    expect(changedPhone.phoneVerificationTime).toBeUndefined();
    const storedUser = await t.run((ctx) => ctx.db.get(userId));
    expect(storedUser?.phoneVerificationTime).toBeUndefined();
  });
  it('requires a manually verified phone before creating contact invites', async () => {
    const t = convexTest(schema, modules);
    const ownerId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
      }),
    );
    const authenticated = t.withIdentity(identity);
    const input = {
      name: 'Contact invite group',
      currency: 'INR',
      memberUsernames: [],
      memberPhones: ['+919111111111'],
    };

    await expect(authenticated.mutation(api.groups.mutations.create, input)).rejects.toThrow(
      'PHONE_UNVERIFIED',
    );
    expect(await t.run((ctx) => ctx.db.query('groups').collect())).toHaveLength(0);

    await t.run((ctx) =>
      ctx.db.patch(ownerId, { phone: '+919000000000', phoneVerificationTime: 1234 }),
    );
    const groupId = await authenticated.mutation(api.groups.mutations.create, input);
    expect(await t.run((ctx) => ctx.db.query('groupInvites').collect())).toMatchObject([
      { groupId, inviteePhone: '+919111111111', status: 'pending' },
    ]);
  });
  it('creates username groups and persists shared expenses', async () => {
    const t = convexTest(schema, modules);
    const ownerId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        username: 'neeraj',
      }),
    );
    const memberId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'group-member',
        email: 'rahul@example.com',
        name: 'Rahul',
        username: 'rahul_42',
      }),
    );
    const authenticated = t.withIdentity(identity);
    const accountId = await authenticated.mutation(api.accounts.mutations.create, {
      name: 'HDFC',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000n,
      isIncludedInTotal: true,
    });
    const groupId = await authenticated.mutation(api.groups.mutations.create, {
      name: 'Goa Trip',
      currency: 'INR',
      memberUsernames: ['@rahul_42'],
      icon: 'phosphor:UsersThree',
      color: '#78e6a0',
    });
    const memberActor = t.withIdentity({
      subject: 'group-member',
      email: 'rahul@example.com',
      name: 'Rahul',
    });
    expect(await memberActor.query(api.groups.queries.incomingInvitations, {})).toMatchObject([
      { groupId, groupName: 'Goa Trip', currency: 'INR' },
    ]);
    const invitation = (await memberActor.query(api.groups.queries.incomingInvitations, {}))[0]!;
    expect(await t.run((ctx) => ctx.db.query('groupMembers').collect())).toHaveLength(1);
    await memberActor.mutation(api.groups.mutations.respondToInvitation, {
      inviteId: invitation.id,
      response: 'accept',
    });
    expect(await authenticated.query(api.groups.queries.list, {})).toMatchObject([
      {
        _id: groupId,
        name: 'Goa Trip',
        currency: 'INR',
        ownerId,
        icon: 'phosphor:UsersThree',
        color: '#78e6a0',
      },
    ]);
    await authenticated.mutation(api.groups.mutations.updateSettings, {
      groupId,
      color: '#9b7be8',
      clientMutationId: 'group-color-update',
    });
    await authenticated.mutation(api.groups.mutations.updateSettings, {
      groupId,
      color: '#ff0000',
      clientMutationId: 'group-color-update',
    });
    await expect(
      memberActor.mutation(api.groups.mutations.updateSettings, {
        groupId,
        color: '#ff0000',
      }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
    await expect(
      authenticated.mutation(api.groups.mutations.updateSettings, {
        groupId,
        color: '#abc',
      }),
    ).rejects.toThrow('INVALID_GROUP_COLOR');
    const transactionId = await authenticated.mutation(api.groups.mutations.addExpense, {
      groupId,
      accountId,
      title: 'Hotel',
      amountMinor: 240000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 7, 27),
      participants: [
        { userId: ownerId, amountMinor: 120000n, method: 'equal' },
        { userId: memberId, amountMinor: 120000n, method: 'equal' },
      ],
    });
    const detail = await authenticated.query(api.groups.queries.detail, { groupId });
    expect(detail).toMatchObject({
      _id: groupId,
      icon: 'phosphor:UsersThree',
      color: '#9b7be8',
      members: [
        { id: ownerId, role: 'owner' },
        { id: memberId, username: 'rahul_42', role: 'member' },
      ],
      expenses: [{ _id: transactionId, title: 'Hotel', amountMinor: 240000n }],
    });
    expect(await t.run((ctx) => ctx.db.query('expenseParticipants').collect())).toMatchObject([
      { transactionId, userId: ownerId, amountMinor: 120000n, method: 'equal' },
      { transactionId, userId: memberId, amountMinor: 120000n, method: 'equal' },
    ]);
    expect(
      await authenticated.query(api.groups.queries.personTimeline, { username: '@rahul_42' }),
    ).toMatchObject([{ id: transactionId, title: 'Hotel', amountMinor: 240000n }]);
    const edit = {
      transactionId,
      accountId,
      title: 'Hotel updated',
      amountMinor: 120000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 7, 27),
      participants: [
        { userId: ownerId, amountMinor: 60000n, method: 'equal' as const },
        { userId: memberId, amountMinor: 60000n, method: 'equal' as const },
      ],
      clientMutationId: 'group-expense-edit',
    };
    await expect(memberActor.mutation(api.groups.mutations.updateExpense, edit)).rejects.toThrow(
      'INSUFFICIENT_PERMISSION',
    );
    await expect(
      authenticated.mutation(api.groups.mutations.updateExpense, {
        ...edit,
        participants: [{ userId: ownerId, amountMinor: 119999n, method: 'equal' }],
      }),
    ).rejects.toThrow('INVALID_SPLIT');
    expect(await authenticated.mutation(api.groups.mutations.updateExpense, edit)).toBe(
      transactionId,
    );
    expect(
      await authenticated.mutation(api.groups.mutations.updateExpense, {
        ...edit,
        title: 'Replay must not change this',
      }),
    ).toBe(transactionId);
    const ledger = await t.run(async (ctx) => ({
      transaction: await ctx.db.get(transactionId),
      payers: await ctx.db.query('expensePayers').collect(),
      participants: await ctx.db.query('expenseParticipants').collect(),
      changes: await ctx.db.query('syncChanges').collect(),
    }));
    expect(ledger.transaction).toMatchObject({
      title: 'Hotel updated',
      amountMinor: 120000n,
      groupId,
      ownerId,
    });
    expect(ledger.payers).toMatchObject([{ transactionId, userId: ownerId, amountMinor: 120000n }]);
    expect(ledger.participants).toMatchObject(edit.participants);
    expect(calculateNetBalances(ledger.payers, ledger.participants, [])).toMatchObject({
      [ownerId]: 60000n,
      [memberId]: -60000n,
    });
    expect(ledger.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeUserId: memberId,
          entityType: 'transactions',
          documentId: transactionId,
        }),
        expect.objectContaining({
          scopeUserId: memberId,
          entityType: 'expensePayers',
          documentId: ledger.payers[0]!._id,
        }),
        expect.objectContaining({
          scopeUserId: memberId,
          entityType: 'expenseParticipants',
          documentId: ledger.participants[1]!._id,
        }),
      ]),
    );
    await authenticated.mutation(api.groups.mutations.updateExpense, {
      ...edit,
      clientMutationId: 'group-expense-remove-member',
      participants: [{ userId: ownerId, amountMinor: 120000n, method: 'equal' }],
    });
    const removedChanges = await t.run((ctx) => ctx.db.query('syncChanges').collect());
    expect(removedChanges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scopeUserId: memberId,
          entityType: 'expenseParticipants',
          documentId: ledger.participants[1]!._id,
          deletedAt: expect.any(Number),
        }),
      ]),
    );
    await authenticated.mutation(api.groups.mutations.updateExpense, {
      ...edit,
      clientMutationId: 'group-expense-restore-member',
    });
    const settlement = {
      groupId,
      fromUserId: memberId,
      toUserId: ownerId,
      accountId,
      amountMinor: 60000n,
      currency: 'INR',
      occurredAt: Date.UTC(2026, 7, 28),
      clientMutationId: 'group-payment-1',
    };
    const settlementId = await authenticated.mutation(api.settlements.mutations.create, settlement);
    expect(await authenticated.mutation(api.settlements.mutations.create, settlement)).toBe(
      settlementId,
    );
    expect(await t.run((ctx) => ctx.db.query('settlements').collect())).toMatchObject([
      { _id: settlementId, fromUserId: memberId, toUserId: ownerId, amountMinor: 60000n },
    ]);
    await expect(
      authenticated.mutation(api.settlements.mutations.create, {
        ...settlement,
        clientMutationId: 'group-payment-2',
        amountMinor: 60001n,
      }),
    ).rejects.toThrow('SETTLEMENT_EXCEEDS_BALANCE');
    await t.run(async (ctx) => {
      await ctx.db.patch(ledger.payers[0]!._id, { amountMinor: 90000n });
      await ctx.db.insert('expensePayers', {
        transactionId,
        userId: memberId,
        amountMinor: 30000n,
      });
    });
    await authenticated.mutation(api.groups.mutations.updateExpense, {
      ...edit,
      amountMinor: 180000n,
      participants: [
        { userId: ownerId, amountMinor: 90000n, method: 'equal' },
        { userId: memberId, amountMinor: 90000n, method: 'equal' },
      ],
      clientMutationId: 'group-expense-multiple-payers',
    });
    const multiPayerLedger = await t.run(async (ctx) => ({
      payers: await ctx.db.query('expensePayers').collect(),
      participants: await ctx.db.query('expenseParticipants').collect(),
      settlements: await ctx.db.query('settlements').collect(),
    }));
    expect(multiPayerLedger.payers).toMatchObject([
      { userId: ownerId, amountMinor: 135000n },
      { userId: memberId, amountMinor: 45000n },
    ]);
    expect(
      calculateNetBalances(
        multiPayerLedger.payers,
        multiPayerLedger.participants,
        multiPayerLedger.settlements,
      ),
    ).toMatchObject({ [ownerId]: -15000n, [memberId]: 15000n });
  });

  it('updates only owned goals, persists supported fields, validates values, and replays edits safely', async () => {
    const t = convexTest(schema, modules);
    const ownerId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        email: 'goal-owner@example.com',
        name: 'Goal Owner',
      }),
    );
    const otherId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        email: 'goal-other@example.com',
        name: 'Other User',
      }),
    );
    const owner = t.withIdentity({
      subject: `${ownerId}|session-id`,
      email: 'goal-owner@example.com',
    });
    const other = t.withIdentity({
      subject: `${otherId}|session-id`,
      email: 'goal-other@example.com',
    });
    const goalId = await owner.mutation(api.goals.mutations.create, {
      name: 'First goal',
      targetAmountMinor: 100000n,
      currency: 'INR',
      clientMutationId: 'goal-create',
    });
    const update = {
      goalId,
      name: 'Updated goal',
      targetAmountMinor: 250000n,
      targetDate: Date.UTC(2027, 0, 1),
      icon: 'phosphor:House',
      color: '#12ab34',
      clientMutationId: 'goal-update',
    };
    await expect(owner.mutation(api.goals.mutations.update, update)).resolves.toBe(goalId);
    await expect(
      owner.mutation(api.goals.mutations.update, {
        ...update,
        name: 'Conflicting replay',
        targetAmountMinor: 1n,
      }),
    ).resolves.toBe(goalId);
    expect(await t.run((ctx) => ctx.db.get(goalId))).toMatchObject({
      name: 'Updated goal',
      targetAmountMinor: 250000n,
      targetDate: Date.UTC(2027, 0, 1),
      icon: 'phosphor:House',
      color: '#12ab34',
    });
    await expect(
      other.mutation(api.goals.mutations.update, { ...update, clientMutationId: 'other-edit' }),
    ).rejects.toThrow('INVALID_GOAL');
    await expect(
      owner.mutation(api.goals.mutations.update, {
        ...update,
        clientMutationId: 'invalid-color',
        color: 'green',
      }),
    ).rejects.toThrow('INVALID_GOAL');
    await expect(
      owner.mutation(api.goals.mutations.update, {
        ...update,
        clientMutationId: 'invalid-date',
        targetDate: Date.now() - 1,
      }),
    ).rejects.toThrow('INVALID_GOAL');
    const archive = { goalId, clientMutationId: 'goal-archive' };
    await expect(owner.mutation(api.goals.mutations.archive, archive)).resolves.toBe(goalId);
    await expect(owner.mutation(api.goals.mutations.archive, archive)).resolves.toBe(goalId);
    expect(await t.run((ctx) => ctx.db.get(goalId))).toMatchObject({
      archivedAt: expect.any(Number),
    });
    await expect(
      other.mutation(api.goals.mutations.archive, { goalId, clientMutationId: 'other-archive' }),
    ).rejects.toThrow('INVALID_GOAL');
  });

  it('falls back to computeAccountBalanceMinor for legacy accounts with unset or unreconciled balanceMinor', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      }),
    );
    const { checkingId, savingsId, staleLegacyId, archivedId } = await t.run(async (ctx) => {
      const checking = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Checking',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 10_000n,
        isIncludedInTotal: true,
        createdAt: 100,
        updatedAt: 100,
      });
      const savings = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Savings',
        type: 'bank',
        currency: 'INR',
        openingBalanceMinor: 5_000n,
        isIncludedInTotal: true,
        createdAt: 101,
        updatedAt: 101,
      });
      // Legacy account whose balanceMinor was previously populated without earlier posted history
      const staleLegacy = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Stale Legacy Wallet',
        type: 'wallet',
        currency: 'INR',
        openingBalanceMinor: 8_000n,
        balanceMinor: 7_500n,
        isIncludedInTotal: true,
        createdAt: 102,
        updatedAt: 102,
      });
      const archived = await ctx.db.insert('accounts', {
        ownerId: userId,
        name: 'Legacy Archived',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 9_999n,
        isIncludedInTotal: true,
        archivedAt: 500,
        createdAt: 103,
        updatedAt: 103,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: staleLegacy,
        type: 'expense',
        amountMinor: 3_000n,
        currency: 'INR',
        title: 'Omitted Historical Expense',
        occurredAt: 900,
        status: 'posted',
        createdAt: 900,
        updatedAt: 900,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: staleLegacy,
        type: 'expense',
        amountMinor: 500n,
        currency: 'INR',
        title: 'Recent Expense',
        occurredAt: 950,
        status: 'posted',
        createdAt: 950,
        updatedAt: 950,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'expense',
        amountMinor: 2_000n,
        currency: 'INR',
        title: 'Expense',
        occurredAt: 1_000,
        status: 'posted',
        createdAt: 1_000,
        updatedAt: 1_000,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'income',
        amountMinor: 5_000n,
        currency: 'INR',
        title: 'Income',
        occurredAt: 1_001,
        status: 'posted',
        createdAt: 1_001,
        updatedAt: 1_001,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        transferAccountId: String(savings),
        type: 'transfer',
        amountMinor: 1_500n,
        currency: 'INR',
        title: 'Transfer to Savings',
        occurredAt: 1_002,
        status: 'posted',
        createdAt: 1_002,
        updatedAt: 1_002,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'expense',
        amountMinor: 2_400n,
        accountAmountMinor: 800n,
        currency: 'INR',
        title: 'Group Share Expense',
        occurredAt: 1_003,
        status: 'posted',
        createdAt: 1_003,
        updatedAt: 1_003,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'expense',
        amountMinor: 999n,
        currency: 'INR',
        title: 'Pending',
        occurredAt: 1_004,
        status: 'pending',
        createdAt: 1_004,
        updatedAt: 1_004,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'expense',
        amountMinor: 888n,
        currency: 'INR',
        title: 'Voided',
        occurredAt: 1_005,
        status: 'voided',
        createdAt: 1_005,
        updatedAt: 1_005,
      });
      await ctx.db.insert('transactions', {
        ownerId: userId,
        accountId: checking,
        type: 'expense',
        amountMinor: 777n,
        currency: 'INR',
        title: 'Deleted',
        occurredAt: 1_006,
        status: 'posted',
        deletedAt: 2_000,
        createdAt: 1_006,
        updatedAt: 1_006,
      });
      return {
        checkingId: checking,
        savingsId: savings,
        staleLegacyId: staleLegacy,
        archivedId: archived,
      };
    });

    const owner = t.withIdentity(identity);
    const listed = await owner.query(api.accounts.queries.list, {});
    expect(listed).toHaveLength(3);
    expect(listed).toMatchObject([
      { id: checkingId, balanceMinor: 10_700n },
      { id: savingsId, balanceMinor: 6_500n },
      { id: staleLegacyId, balanceMinor: 4_500n },
    ]);

    const checkingDetail = await owner.query(api.accounts.queries.detail, {
      accountId: checkingId,
    });
    expect(checkingDetail?.balanceMinor).toBe(10_700n);
    expect(checkingDetail?.transactions.map((tx) => tx.title)).toEqual([
      'Group Share Expense',
      'Transfer to Savings',
      'Income',
      'Expense',
    ]);

    const savingsDetail = await owner.query(api.accounts.queries.detail, {
      accountId: savingsId,
    });
    expect(savingsDetail?.balanceMinor).toBe(6_500n);
    expect(savingsDetail?.transactions.map((tx) => tx.title)).toEqual(['Transfer to Savings']);

    const staleLegacyDetail = await owner.query(api.accounts.queries.detail, {
      accountId: staleLegacyId,
    });
    expect(staleLegacyDetail?.balanceMinor).toBe(4_500n);
    expect(staleLegacyDetail?.transactions.map((tx) => tx.title)).toEqual([
      'Recent Expense',
      'Omitted Historical Expense',
    ]);

    await expect(
      owner.query(api.accounts.queries.detail, { accountId: archivedId }),
    ).resolves.toBeNull();
  });

  it('deduplicates self-transfers, preserves occurredAt and _creationTime order, and caps detail at 50 rows', async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: identity.subject,
        email: identity.email,
        name: identity.name,
        defaultCurrency: 'INR',
      }),
    );
    const { primaryId, tieSourceFirst, tieTransferSecond, tieSelfTransferThird } = await t.run(
      async (ctx) => {
        const primary = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Primary',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 50_000n,
          balanceMinor: 50_000n,
          balanceVersion: ACCOUNT_BALANCE_VERSION,
          isIncludedInTotal: true,
          createdAt: 100,
          updatedAt: 100,
        });
        const secondary = await ctx.db.insert('accounts', {
          ownerId: userId,
          name: 'Secondary',
          type: 'bank',
          currency: 'INR',
          openingBalanceMinor: 50_000n,
          balanceMinor: 50_000n,
          balanceVersion: ACCOUNT_BALANCE_VERSION,
          isIncludedInTotal: true,
          createdAt: 101,
          updatedAt: 101,
        });
        for (let i = 0; i < 60; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: primary,
            type: 'expense',
            amountMinor: 100n,
            currency: 'INR',
            title: `Source ${i}`,
            occurredAt: 1_000 + i,
            status: 'posted',
            createdAt: 1_000 + i,
            updatedAt: 1_000 + i,
          });
        }
        for (let i = 0; i < 60; i += 1) {
          await ctx.db.insert('transactions', {
            ownerId: userId,
            accountId: secondary,
            transferAccountId: String(primary),
            type: 'transfer',
            amountMinor: 200n,
            currency: 'INR',
            title: `Incoming ${i}`,
            occurredAt: 1_010 + i,
            status: 'posted',
            createdAt: 1_010 + i,
            updatedAt: 1_010 + i,
          });
        }
        const firstTie = await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: primary,
          type: 'expense',
          amountMinor: 10n,
          currency: 'INR',
          title: 'Tie Source First',
          occurredAt: 5_000,
          status: 'posted',
          createdAt: 5_000,
          updatedAt: 5_000,
        });
        const secondTie = await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: secondary,
          transferAccountId: String(primary),
          type: 'transfer',
          amountMinor: 20n,
          currency: 'INR',
          title: 'Tie Transfer Second',
          occurredAt: 5_000,
          status: 'posted',
          createdAt: 5_000,
          updatedAt: 5_000,
        });
        const thirdTie = await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: primary,
          transferAccountId: String(primary),
          type: 'transfer',
          amountMinor: 30n,
          currency: 'INR',
          title: 'Tie Self Transfer Third',
          occurredAt: 5_000,
          status: 'posted',
          createdAt: 5_000,
          updatedAt: 5_000,
        });
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: primary,
          type: 'expense',
          amountMinor: 99n,
          currency: 'INR',
          title: 'Ignored Deleted',
          occurredAt: 9_999,
          status: 'posted',
          deletedAt: 10_000,
          createdAt: 9_999,
          updatedAt: 9_999,
        });
        await ctx.db.insert('transactions', {
          ownerId: userId,
          accountId: primary,
          type: 'expense',
          amountMinor: 99n,
          currency: 'INR',
          title: 'Ignored Pending',
          occurredAt: 9_999,
          status: 'pending',
          createdAt: 9_999,
          updatedAt: 9_999,
        });
        return {
          primaryId: primary,
          tieSourceFirst: firstTie,
          tieTransferSecond: secondTie,
          tieSelfTransferThird: thirdTie,
        };
      },
    );

    const owner = t.withIdentity(identity);
    const detail = await owner.query(api.accounts.queries.detail, { accountId: primaryId });
    expect(detail).not.toBeNull();
    expect(detail!.balanceMinor).toBe(50_000n);
    expect(detail!.transactions).toHaveLength(50);
    expect(detail!.transactions.slice(0, 3).map((tx) => tx._id)).toEqual([
      tieSelfTransferThird,
      tieTransferSecond,
      tieSourceFirst,
    ]);
    expect(detail!.transactions.filter((tx) => tx._id === tieSelfTransferThird)).toHaveLength(1);
    expect(
      detail!.transactions.some(
        (tx) => tx.title === 'Ignored Deleted' || tx.title === 'Ignored Pending',
      ),
    ).toBe(false);
    for (let i = 1; i < detail!.transactions.length; i += 1) {
      const prev = detail!.transactions[i - 1]!;
      const curr = detail!.transactions[i]!;
      expect(
        prev.occurredAt > curr.occurredAt ||
          (prev.occurredAt === curr.occurredAt && prev._creationTime >= curr._creationTime),
      ).toBe(true);
    }
  });

  it('rejects mutation attempts without an authenticated identity', async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.accounts.mutations.create, {
        name: 'Cash',
        type: 'cash',
        currency: 'INR',
        openingBalanceMinor: 0n,
        isIncludedInTotal: true,
      }),
    ).rejects.toThrow('AUTH_REQUIRED');
  });
});
