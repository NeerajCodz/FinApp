import { generateKeyPairSync } from 'node:crypto';
import { Scrypt } from 'lucia';
import { describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
import { signIn } from '../../convex/auth';
import { api, internal } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { requireIdentity, getOptionalUser } from '../../convex/shared/auth';

const modules = import.meta.glob('../../convex/**/*.ts');

type SignInHandler = (
  ctx: unknown,
  args: { provider?: string; params?: Record<string, unknown> },
) => Promise<{ tokens?: { token: string; refreshToken: string } | null }>;

const signInHandler = (signIn as unknown as { _handler: SignInHandler })._handler;

function makeAuthCtx({
  userId = 'user_1',
  sessionId = 'session_temp',
  signInAllowed = true,
  twoFactorEnabled = false,
  emailVerified = false,
}: {
  userId?: string;
  sessionId?: string;
  signInAllowed?: boolean;
  twoFactorEnabled?: boolean;
  emailVerified?: boolean;
} = {}) {
  const storeCalls: Array<Record<string, unknown>> = [];
  const recordSignInCalls: Array<Record<string, unknown>> = [];
  const signInAllowedName = getFunctionName(internal.admin.account.signInAllowed);
  const recordSignInName = getFunctionName(internal.admin.account.recordSignIn);
  const twoFactorForUserName = getFunctionName(internal.users.queries.twoFactorEnabledForUser);
  const twoFactorForEmailName = getFunctionName(internal.users.queries.twoFactorEnabledForEmail);
  const emailStatusName = getFunctionName(internal.authEmailChallenges.emailStatus);

  const ctx = {
    auth: { getUserIdentity: vi.fn(async () => null) },
    runQuery: vi.fn(async (ref: unknown) => {
      const name = typeof ref === 'string' ? ref : getFunctionName(ref as never);
      if (name === signInAllowedName) return signInAllowed;
      if (name === twoFactorForUserName || name === twoFactorForEmailName) return twoFactorEnabled;
      if (name === emailStatusName) return { verified: emailVerified };
      throw new Error(`Unexpected runQuery: ${name}`);
    }),
    runMutation: vi.fn(async (ref: unknown, payload: Record<string, unknown>) => {
      const name = typeof ref === 'string' ? ref : getFunctionName(ref as never);
      if (name === recordSignInName) {
        recordSignInCalls.push(payload);
        return null;
      }
      if (name === 'auth:store') {
        const storeArgs = payload.args as Record<string, unknown>;
        storeCalls.push(storeArgs);
        switch (storeArgs.type) {
          case 'retrieveAccountWithCredentials':
            return {
              account: { _id: 'account_1', userId, emailVerified },
              user: { _id: userId },
            };
          case 'verifyCodeAndSignIn':
            return { userId, sessionId };
          case 'modifyAccount':
          case 'invalidateSessions':
            return undefined;
          case 'signIn':
            return {
              tokens: { token: 'live-jwt-token', refreshToken: 'live-refresh-token' },
            };
          default:
            throw new Error(`Unexpected auth:store type: ${String(storeArgs.type)}`);
        }
      }
      throw new Error(`Unexpected runMutation: ${name}`);
    }),
  };

  return { ctx, storeCalls, recordSignInCalls };
}

describe('authentication boundaries', () => {
  it('rejects unauthenticated access with AUTH_REQUIRED', async () => {
    const ctx = { auth: { getUserIdentity: async () => null } };
    await expect(requireIdentity(ctx as never)).rejects.toThrow('AUTH_REQUIRED');
  });

  it('returns null for optional unauthenticated access', async () => {
    const ctx = { auth: { getUserIdentity: async () => null } };
    await expect(getOptionalUser(ctx as never)).resolves.toBeNull();
  });
});

describe('password reset and email verification security guards', () => {
  it('does not issue session tokens on reset-verification when MFA is enabled and invalidates all sessions', async () => {
    const { ctx, storeCalls, recordSignInCalls } = makeAuthCtx({
      signInAllowed: true,
      twoFactorEnabled: true,
    });

    const result = await signInHandler(ctx, {
      provider: 'password',
      params: {
        flow: 'reset-verification',
        email: 'test@example.invalid',
        code: '000000',
        newPassword: 'new-test-password-123',
      },
    });

    expect(result).toEqual({ tokens: null });
    expect(storeCalls.some((call) => call.type === 'modifyAccount')).toBe(true);
    expect(
      storeCalls.some(
        (call) =>
          call.type === 'invalidateSessions' && call.userId === 'user_1' && !('except' in call),
      ),
    ).toBe(true);
    expect(storeCalls.some((call) => call.type === 'signIn')).toBe(false);
    expect(recordSignInCalls).toEqual([]);
  });

  it('blocks banned accounts on reset-verification with ACCOUNT_SUSPENDED and revokes sessions', async () => {
    const { ctx, storeCalls, recordSignInCalls } = makeAuthCtx({
      signInAllowed: false,
      twoFactorEnabled: true,
    });

    await expect(
      signInHandler(ctx, {
        provider: 'password',
        params: {
          flow: 'reset-verification',
          email: 'banned@example.invalid',
          code: '000000',
          newPassword: 'new-test-password-123',
        },
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ConvexError &&
        typeof error.data === 'object' &&
        error.data !== null &&
        (error.data as { code?: unknown }).code === 'ACCOUNT_SUSPENDED',
    );

    expect(
      storeCalls.some(
        (call) =>
          call.type === 'invalidateSessions' && call.userId === 'user_1' && !('except' in call),
      ),
    ).toBe(true);
    expect(storeCalls.some((call) => call.type === 'signIn')).toBe(false);
    expect(recordSignInCalls).toEqual([{ userId: 'user_1', ok: false, blocked: true }]);
  });

  it('allows reset-verification sign-in and records sign-in when account is active and MFA is disabled', async () => {
    const { ctx, storeCalls, recordSignInCalls } = makeAuthCtx({
      signInAllowed: true,
      twoFactorEnabled: false,
    });

    const result = await signInHandler(ctx, {
      provider: 'password',
      params: {
        flow: 'reset-verification',
        email: 'active@example.invalid',
        code: '000000',
        newPassword: 'new-test-password-123',
      },
    });

    expect(result.tokens?.token).toBe('live-jwt-token');
    expect(storeCalls.some((call) => call.type === 'signIn')).toBe(true);
    expect(recordSignInCalls).toEqual([{ userId: 'user_1', ok: true }]);
  });

  it('blocks banned accounts on email-verification with ACCOUNT_SUSPENDED and revokes sessions', async () => {
    const { ctx, storeCalls, recordSignInCalls } = makeAuthCtx({
      signInAllowed: false,
      twoFactorEnabled: true,
      emailVerified: false,
    });

    await expect(
      signInHandler(ctx, {
        provider: 'password',
        params: {
          flow: 'email-verification',
          email: 'banned@example.invalid',
          code: '000000',
        },
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ConvexError &&
        typeof error.data === 'object' &&
        error.data !== null &&
        (error.data as { code?: unknown }).code === 'ACCOUNT_SUSPENDED',
    );

    expect(
      storeCalls.some(
        (call) =>
          call.type === 'invalidateSessions' && call.userId === 'user_1' && !('except' in call),
      ),
    ).toBe(true);
    expect(storeCalls.some((call) => call.type === 'signIn')).toBe(false);
    expect(recordSignInCalls).toEqual([{ userId: 'user_1', ok: false, blocked: true }]);
  });

  it('allows active accounts on email-verification and records sign-in', async () => {
    const { ctx, storeCalls, recordSignInCalls } = makeAuthCtx({
      signInAllowed: true,
      twoFactorEnabled: true,
      emailVerified: false,
    });

    const result = await signInHandler(ctx, {
      provider: 'password',
      params: {
        flow: 'email-verification',
        email: 'newuser@example.invalid',
        code: '000000',
      },
    });

    expect(result.tokens?.token).toBe('live-jwt-token');
    expect(storeCalls.some((call) => call.type === 'signIn')).toBe(true);
    expect(recordSignInCalls).toEqual([{ userId: 'user_1', ok: true }]);
  });
});

function isConvexErrorCode(error: unknown, expectedCode: string): boolean {
  return (
    error instanceof ConvexError &&
    typeof error.data === 'object' &&
    error.data !== null &&
    (error.data as { code?: unknown }).code === expectedCode
  );
}

describe('sign-in credential verification before account status checks', () => {
  async function seedAccounts() {
    const t = convexTest(schema, modules);
    const password = 'correct-password-123';
    const secret = await new Scrypt().hash(password);

    const seed = async ({
      email,
      username,
      verified,
      twoFactorEnabled,
    }: {
      email: string;
      username?: string;
      verified: boolean;
      twoFactorEnabled: boolean;
    }) => {
      const userId = await t.run((ctx) =>
        ctx.db.insert('users', {
          email,
          ...(username ? { username } : {}),
          ...(verified ? { emailVerificationTime: 1 } : {}),
          signupTwoFactorEnabled: twoFactorEnabled,
        }),
      );
      await t.run((ctx) =>
        ctx.db.insert('authAccounts', {
          userId,
          provider: 'password',
          providerAccountId: email,
          secret,
          ...(verified ? { emailVerified: '1' } : {}),
        }),
      );
      await t.run((ctx) =>
        ctx.db.insert('userSettings', {
          userId,
          currency: 'USD',
          timezone: 'UTC',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system',
          notificationPreferences: {},
          appLockPreferences: {},
          twoFactorEnabled,
          updatedAt: Date.now(),
        }),
      );
      return userId;
    };

    const verified2faId = await seed({
      email: 'verified_2fa@example.test',
      username: 'verified2fa',
      verified: true,
      twoFactorEnabled: true,
    });
    const verifiedNo2faId = await seed({
      email: 'verified_no2fa@example.test',
      username: 'verifiedno2fa',
      verified: true,
      twoFactorEnabled: false,
    });
    const unverifiedId = await seed({
      email: 'unverified@example.test',
      verified: false,
      twoFactorEnabled: false,
    });

    return { t, password, verified2faId, verifiedNo2faId, unverifiedId };
  }

  it('rejects wrong passwords with INVALID_CREDENTIALS across all account states and flows', async () => {
    const { t } = await seedAccounts();
    const probe = (flow: string, email: string, password: unknown = 'not-the-password') =>
      t.action(api.auth.signIn, {
        provider: 'password',
        params: {
          flow,
          email,
          ...(password !== undefined ? { password } : {}),
        },
      });

    const cases: Array<[string, string]> = [
      ['verification-required', 'verified_2fa@example.test'],
      ['verification-required', 'verified_no2fa@example.test'],
      ['verification-required', 'unverified@example.test'],
      ['verification-required', 'nobody@example.test'],
      ['signIn', 'verified_2fa@example.test'],
      ['signIn', 'verified_no2fa@example.test'],
      ['signIn', 'unverified@example.test'],
      ['signIn', 'nobody@example.test'],
    ];

    for (const [flow, email] of cases) {
      await expect(probe(flow, email)).rejects.toSatisfy((error: unknown) =>
        isConvexErrorCode(error, 'INVALID_CREDENTIALS'),
      );
    }

    // Missing password must also fail with INVALID_CREDENTIALS rather than skipping secret verification.
    await expect(probe('signIn', 'verified_2fa@example.test', undefined)).rejects.toSatisfy(
      (error: unknown) => isConvexErrorCode(error, 'INVALID_CREDENTIALS'),
    );
    await expect(
      probe('verification-required', 'verified_2fa@example.test', undefined),
    ).rejects.toSatisfy((error: unknown) => isConvexErrorCode(error, 'INVALID_CREDENTIALS'));

    const failedEvents = await t.run((ctx) =>
      ctx.db
        .query('securityEvents')
        .filter((q) => q.eq(q.field('kind'), 'signin.failed'))
        .collect(),
    );
    expect(failedEvents).toHaveLength(cases.length + 2);
  });

  it('still blocks 2FA sign-in and already-verified verification-required after valid credentials', async () => {
    const { t, password } = await seedAccounts();

    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { flow: 'signIn', email: 'verified_2fa@example.test', password },
      }),
    ).rejects.toThrow('Use the email second-factor sign-in flow.');

    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { flow: 'signIn', email: '@verified2fa', password },
      }),
    ).rejects.toThrow('Use the email second-factor sign-in flow.');

    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { flow: 'verification-required', email: 'verified_2fa@example.test', password },
      }),
    ).rejects.toThrow('Use the email second-factor sign-in flow.');

    await expect(
      t.action(api.auth.signIn, {
        provider: 'password',
        params: { flow: 'verification-required', email: 'verified_no2fa@example.test', password },
      }),
    ).rejects.toThrow('Use the email second-factor sign-in flow.');
  });

  it('issues tokens for valid non-2FA sign-in and enforces ACCOUNT_SUSPENDED after valid credentials', async () => {
    const { t, password, verifiedNo2faId } = await seedAccounts();
    const previousPrivateKey = process.env.JWT_PRIVATE_KEY;
    const previousSiteUrl = process.env.CONVEX_SITE_URL;
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.CONVEX_SITE_URL = 'https://unit-test.convex.site';
    try {
      const signedIn = await t.action(api.auth.signIn, {
        provider: 'password',
        params: { flow: 'signIn', email: '@verifiedno2fa', password },
      });
      expect(signedIn.tokens?.token).toBeTruthy();

      await t.run((ctx) =>
        ctx.db.insert('accountRestrictions', {
          userId: verifiedNo2faId,
          kind: 'suspension',
          reason: 'policy violation',
          createdAt: Date.now(),
          createdBy: verifiedNo2faId,
        }),
      );

      await expect(
        t.action(api.auth.signIn, {
          provider: 'password',
          params: { flow: 'signIn', email: 'verified_no2fa@example.test', password },
        }),
      ).rejects.toSatisfy((error: unknown) => isConvexErrorCode(error, 'ACCOUNT_SUSPENDED'));
    } finally {
      if (previousPrivateKey === undefined) delete process.env.JWT_PRIVATE_KEY;
      else process.env.JWT_PRIVATE_KEY = previousPrivateKey;
      if (previousSiteUrl === undefined) delete process.env.CONVEX_SITE_URL;
      else process.env.CONVEX_SITE_URL = previousSiteUrl;
    }
  });
});
