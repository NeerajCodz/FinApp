import { describe, expect, it, vi } from 'vitest';
import { ConvexError } from 'convex/values';
import { getFunctionName } from 'convex/server';
import { signIn } from '../../convex/auth';
import { internal } from '../../convex/_generated/api';
import { requireIdentity, getOptionalUser } from '../../convex/shared/auth';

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
