import { Password } from '@convex-dev/auth/providers/Password';
import type { ConvexCredentialsUserConfig } from '@convex-dev/auth/providers/ConvexCredentials';
import { convexAuth, invalidateSessions, retrieveAccount } from '@convex-dev/auth/server';
import type { DataModel } from './_generated/dataModel';
import type { Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import {
  generateOtp,
  resendOtpProvider,
  sendAppLockResetEmail,
  sendTwoFactorEmail,
} from './shared/email';
import { getOptionalUser } from './shared/auth';
import { normalizeUsername } from './users/domain';
import { action, internalMutation, internalQuery } from './_generated/server';
import { ConvexError, v } from 'convex/values';
import { createNotification } from './notifications/mutations';
import { verifySecondFactor, type Factors } from './mfa';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const passwordProvider = Password({
  profile: (params) => ({
    email: params.email as string,
    ...(params.flow === 'signUp'
      ? { signupTwoFactorEnabled: params.twoFactorEnabled === 'true' }
      : {}),
  }),
  verify: resendOtpProvider('resend-email-verification', 'verify'),
  reset: resendOtpProvider('resend-password-reset', 'reset'),
  validatePasswordRequirements: (password) => {
    if (password.length < 8) throw new Error('PASSWORD_TOO_SHORT');
  },
});
type PasswordOptions = ConvexCredentialsUserConfig<DataModel>;
// Password stores the underlying credentials config in this runtime field.
const wrappedPasswordProvider = passwordProvider as unknown as { options: PasswordOptions };
const passwordOptions = wrappedPasswordProvider.options;

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomChallengeId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

type TwoFactorMethods = { totp: boolean; email: boolean; recovery: boolean };
type TwoFactorStart =
  | { status: 'verification-required'; email: string }
  | { status: 'two-factor-disabled'; email: string }
  | {
      status: 'code-sent' | 'email-unavailable';
      challengeId: string;
      methods: TwoFactorMethods;
      preferred: 'email' | 'totp' | 'recovery';
    };

export const requestEmailTwoFactor = action({
  args: { identifier: v.string(), password: v.string() },
  handler: async (ctx, { identifier, password }): Promise<TwoFactorStart> => {
    const normalizedParams = await normalizedPasswordParams(
      { email: identifier, password, flow: 'signIn' },
      ctx as unknown as Parameters<PasswordOptions['authorize']>[1],
    );
    const credentials = await retrieveAccount(ctx, {
      provider: 'password',
      account: {
        id: normalizedParams.email as string,
        secret: password,
      },
    }).catch(async (cause) => {
      const message =
        cause instanceof Error
          ? cause.message.toLowerCase()
          : typeof cause === 'string'
            ? cause.toLowerCase()
            : '';
      if (/invalidaccountid|invalidsecret|invalid credentials/.test(message)) {
        await ctx.runMutation(internal.admin.account.recordSignIn, { ok: false, identifier });
        throw new ConvexError({ code: 'INVALID_CREDENTIALS' });
      }
      throw cause;
    });
    const { account, user } = credentials;
    if (!(await ctx.runQuery(internal.admin.account.signInAllowed, { userId: user._id }))) {
      await ctx.runMutation(internal.admin.account.recordSignIn, {
        userId: user._id,
        ok: false,
        blocked: true,
      });
      throw new ConvexError({ code: 'ACCOUNT_SUSPENDED' });
    }
    if (!account.emailVerified) {
      return { status: 'verification-required' as const, email: normalizedParams.email as string };
    }
    if (
      !(await ctx.runQuery(internal.users.queries.twoFactorEnabledForUser, { userId: user._id }))
    ) {
      return { status: 'two-factor-disabled' as const, email: normalizedParams.email as string };
    }
    const factors: Factors = await ctx.runQuery(internal.mfa.factorsFor, { userId: user._id });
    const methods = { totp: factors.totp, email: true, recovery: factors.recoveryRemaining > 0 };
    const challengeId = randomChallengeId();
    const challengeIdHash = await sha256(challengeId);
    const code = generateOtp();
    const codeHash = await sha256(`${challengeId}:${code}`);
    const { email } = await ctx.runMutation(internal.authEmailChallenges.create, {
      userId: user._id,
      challengeIdHash,
      codeHash,
      now: Date.now(),
    });
    let emailSent = true;
    try {
      // Legacy clients need the email fallback. TOTP/recovery clients can continue without it.
      await sendTwoFactorEmail(email, code);
    } catch (error) {
      if (!methods.totp && !methods.recovery) {
        await ctx.runMutation(internal.authEmailChallenges.revoke, { challengeIdHash });
        throw error;
      }
      emailSent = false;
    }
    const preferred = emailSent ? 'email' : methods.totp ? 'totp' : 'recovery';
    return {
      status: emailSent ? 'code-sent' : 'email-unavailable',
      challengeId,
      methods,
      preferred,
    };
  },
});

/** Sends (or re-sends) the email code for a sign-in challenge. */
export const sendTwoFactorEmailCode = action({
  args: { challengeId: v.string() },
  handler: async (ctx, { challengeId }) => {
    if (!/^[0-9a-f]{64}$/.test(challengeId)) throw new ConvexError({ code: 'CHALLENGE_EXPIRED' });
    const code = generateOtp();
    const challengeIdHash = await sha256(challengeId);
    const codeHash = await sha256(`${challengeId}:${code}`);
    const reservedAt = Date.now();
    const reservation = await ctx.runMutation(internal.authEmailChallenges.reserveCodeResend, {
      challengeIdHash,
      now: reservedAt,
    });
    if (!reservation) throw new ConvexError({ code: 'CHALLENGE_EXPIRED' });
    try {
      await sendTwoFactorEmail(reservation.email, code);
    } catch (error) {
      await ctx.runMutation(internal.authEmailChallenges.releaseCodeResend, {
        challengeIdHash,
        reservedAt: reservation.reservedAt,
        previousEmailSentAt: reservation.previousEmailSentAt,
      });
      throw error;
    }
    const finished = await ctx.runMutation(internal.authEmailChallenges.finishCodeResend, {
      challengeIdHash,
      codeHash,
      reservedAt: reservation.reservedAt,
      now: Date.now(),
    });
    if (!finished) throw new ConvexError({ code: 'CHALLENGE_EXPIRED' });
    return null;
  },
});
async function normalizedPasswordParams(
  params: Parameters<PasswordOptions['authorize']>[0],
  ctx: Parameters<PasswordOptions['authorize']>[1],
) {
  const identifier = typeof params.email === 'string' ? params.email.trim() : '';
  let email = identifier;
  if (
    (params.flow === 'signIn' || params.flow === 'email-verification') &&
    !emailPattern.test(identifier)
  ) {
    const username = normalizeUsername(identifier);
    if (/^[a-z0-9_]{3,32}$/.test(username)) {
      email =
        (await ctx.runQuery(internal.users.queries.loginEmailForUsername, { username })) ??
        identifier;
    }
  }
  return { ...params, email: email.toLowerCase() };
}

async function authorizeWithPublicErrors(
  params: Parameters<PasswordOptions['authorize']>[0],
  ctx: Parameters<PasswordOptions['authorize']>[1],
) {
  try {
    return await passwordOptions.authorize(params, ctx);
  } catch (cause) {
    const message =
      typeof cause === 'string'
        ? cause
        : cause instanceof Error
          ? cause.message
          : cause && typeof cause === 'object' && 'message' in cause
            ? String(cause.message)
            : '';
    const normalizedMessage = message.toLowerCase();
    if (
      params.flow === 'signUp' &&
      /(account|email|user).{0,50}(already exists|already registered)|(already exists|already registered).{0,50}(account|email|user)/.test(
        normalizedMessage,
      )
    ) {
      throw new ConvexError({ code: 'ACCOUNT_EXISTS' });
    }
    if (
      params.flow === 'signIn' &&
      /invalidaccountid|invalidsecret|invalid credentials|incorrect (email|username|password)|wrong password/.test(
        normalizedMessage,
      )
    ) {
      throw new ConvexError({ code: 'INVALID_CREDENTIALS' });
    }
    throw cause;
  }
}

async function verifyPasswordCredentials(
  ctx: Parameters<PasswordOptions['authorize']>[1],
  email: string,
  password: unknown,
) {
  if (typeof password !== 'string') {
    throw new ConvexError({ code: 'INVALID_CREDENTIALS' });
  }
  try {
    const credentials = await retrieveAccount(ctx, {
      provider: 'password',
      account: { id: email, secret: password },
    });
    if (!credentials) {
      throw new ConvexError({ code: 'INVALID_CREDENTIALS' });
    }
    return credentials;
  } catch (cause) {
    if (cause instanceof ConvexError) throw cause;
    const message =
      cause instanceof Error
        ? cause.message.toLowerCase()
        : typeof cause === 'string'
          ? cause.toLowerCase()
          : '';
    if (
      /invalidaccountid|invalidsecret|invalid credentials|incorrect (email|username|password)|wrong password/.test(
        message,
      )
    ) {
      throw new ConvexError({ code: 'INVALID_CREDENTIALS' });
    }
    throw cause;
  }
}

const usernameAuthorize: PasswordOptions['authorize'] = async (params, ctx) => {
  if (params.flow === 'signUp') {
    const normalizedParams = await normalizedPasswordParams(params, ctx);
    const existing = await ctx.runQuery(internal.authEmailChallenges.emailStatus, {
      email: normalizedParams.email as string,
    });
    if (existing) throw new ConvexError({ code: 'ACCOUNT_EXISTS' });
    return authorizeWithPublicErrors(normalizedParams, ctx);
  }

  if (params.flow === 'signIn') {
    const normalizedParams = await normalizedPasswordParams(params, ctx);
    const { account, user } = await verifyPasswordCredentials(
      ctx,
      normalizedParams.email as string,
      params.password,
    );
    const twoFactorEnabled = await ctx.runQuery(internal.users.queries.twoFactorEnabledForUser, {
      userId: user._id,
    });
    if (twoFactorEnabled) throw new Error('Use the email second-factor sign-in flow.');
    if (!account.emailVerified) {
      return authorizeWithPublicErrors(normalizedParams, ctx);
    }
    return { userId: user._id };
  }

  if (params.flow === 'verification-required') {
    const normalizedParams = await normalizedPasswordParams({ ...params, flow: 'signIn' }, ctx);
    const { account } = await verifyPasswordCredentials(
      ctx,
      normalizedParams.email as string,
      params.password,
    );
    if (account.emailVerified) throw new Error('Use the email second-factor sign-in flow.');
    return authorizeWithPublicErrors(normalizedParams, ctx);
  }

  if (params.flow === 'twoFactorVerification') {
    if (typeof params.challengeId !== 'string' || typeof params.code !== 'string') {
      return null;
    }
    const method =
      params.method === 'totp' || params.method === 'recovery' ? params.method : 'email';
    if (method !== 'email') {
      const challengeIdHash = await sha256(params.challengeId);
      const now = Date.now();
      const active = await ctx.runQuery(internal.authEmailChallenges.activeUser, {
        challengeIdHash,
        now,
      });
      if (!active) return null;
      const ok = await verifySecondFactor(ctx, active.userId, method, params.code);
      const settled: { userId: Id<'users'> } | null = await ctx.runMutation(
        internal.authEmailChallenges.settle,
        { challengeIdHash, ok, now },
      );
      return settled;
    }
    return ctx.runMutation(internal.authEmailChallenges.consume, {
      challengeIdHash: await sha256(params.challengeId),
      codeHash: await sha256(`${params.challengeId}:${params.code}`),
      now: Date.now(),
    });
  }

  const normalizedParams = await normalizedPasswordParams(params, ctx);
  if (params.flow === 'email-verification') {
    const email = normalizedParams.email as string;
    const account = await ctx.runQuery(internal.authEmailChallenges.emailStatus, { email });
    if (account?.verified) throw new Error('Email is already verified.');
  }
  return authorizeWithPublicErrors(normalizedParams, ctx);
};

/**
 * Blocks banned or suspended accounts on any session-issuing flow, prevents password resets from
 * bypassing MFA, and writes sign-ins (and failures, hashed) to the admin security log
 * (convex/admin/account.ts).
 */
const guardedAuthorize: PasswordOptions['authorize'] = async (params, ctx) => {
  const signingIn = params.flow === 'signIn' || params.flow === 'twoFactorVerification';
  let result: Awaited<ReturnType<PasswordOptions['authorize']>>;
  try {
    result = await usernameAuthorize(params, ctx);
  } catch (cause) {
    const code =
      cause instanceof ConvexError && cause.data && typeof cause.data === 'object'
        ? (cause.data as { code?: unknown }).code
        : undefined;
    if (
      (params.flow === 'signIn' || params.flow === 'verification-required') &&
      code === 'INVALID_CREDENTIALS'
    )
      await ctx.runMutation(internal.admin.account.recordSignIn, {
        ok: false,
        ...(typeof params.email === 'string' ? { identifier: params.email } : {}),
      });
    throw cause;
  }
  if (!result) {
    if (signingIn) await ctx.runMutation(internal.admin.account.recordSignIn, { ok: false });
    return result;
  }
  if (!(await ctx.runQuery(internal.admin.account.signInAllowed, { userId: result.userId }))) {
    await invalidateSessions(ctx, { userId: result.userId });
    await ctx.runMutation(internal.admin.account.recordSignIn, {
      userId: result.userId,
      ok: false,
      blocked: true,
    });
    throw new ConvexError({ code: 'ACCOUNT_SUSPENDED' });
  }
  if (params.flow === 'reset-verification') {
    const twoFactorEnabled = await ctx.runQuery(internal.users.queries.twoFactorEnabledForUser, {
      userId: result.userId,
    });
    if (twoFactorEnabled) {
      await invalidateSessions(ctx, { userId: result.userId });
      return null;
    }
  }
  await ctx.runMutation(internal.admin.account.recordSignIn, { userId: result.userId, ok: true });
  return result;
};

const usernamePasswordProvider = {
  ...passwordProvider,
  options: { ...passwordOptions, authorize: guardedAuthorize },
};

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [usernamePasswordProvider],
});

export const appLockResetIdentity = internalQuery({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user || user.deletedAt !== undefined || !user.email || !user.emailVerificationTime)
      throw new Error(
        'A signed-in account with a verified email is required to reset the app passcode.',
      );
    return { userId: user._id, email: user.email.toLowerCase() };
  },
});

export const createAppLockReset = internalMutation({
  args: {
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    now: v.number(),
  },
  handler: async (ctx, { userId, challengeIdHash, codeHash, now }) => {
    const previous = await ctx.db
      .query('appLockResetChallenges')
      .withIndex('by_user', (query) => query.eq('userId', userId))
      .unique();
    if (previous && now - previous.createdAt < 30_000)
      throw new Error('Please wait 30 seconds before requesting another code.');
    const challenge = {
      challengeIdHash,
      codeHash,
      createdAt: now,
      expiresAt: now + 10 * 60_000,
      attempts: 0,
      consumedAt: undefined,
    };
    if (previous) await ctx.db.patch(previous._id, challenge);
    else await ctx.db.insert('appLockResetChallenges', { userId, ...challenge });
  },
});

export const revokeAppLockReset = internalMutation({
  args: { challengeIdHash: v.string() },
  handler: async (ctx, { challengeIdHash }) => {
    const challenge = await ctx.db
      .query('appLockResetChallenges')
      .withIndex('by_challenge', (query) => query.eq('challengeIdHash', challengeIdHash))
      .unique();
    if (challenge) await ctx.db.delete(challenge._id);
  },
});

export const requestAppLockReset = action({
  args: {},
  handler: async (ctx): Promise<{ challengeId: string; userId: Id<'users'> }> => {
    const { userId, email } = await ctx.runQuery(internal.auth.appLockResetIdentity, {});
    const challengeId = randomChallengeId();
    const code = generateOtp();
    const challengeIdHash = await sha256(challengeId);
    await ctx.runMutation(internal.auth.createAppLockReset, {
      userId,
      challengeIdHash,
      codeHash: await sha256(`${challengeId}:${code}`),
      now: Date.now(),
    });
    try {
      await sendAppLockResetEmail(email, code);
    } catch (error) {
      await ctx.runMutation(internal.auth.revokeAppLockReset, { challengeIdHash });
      throw error;
    }
    return { challengeId, userId };
  },
});

export const consumeAppLockReset = internalMutation({
  args: {
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    now: v.number(),
  },
  handler: async (ctx, { userId, challengeIdHash, codeHash, now }) => {
    const challenge = await ctx.db
      .query('appLockResetChallenges')
      .withIndex('by_challenge', (query) => query.eq('challengeIdHash', challengeIdHash))
      .unique();
    if (!challenge || challenge.userId !== userId || challenge.consumedAt !== undefined)
      return false;
    if (challenge.expiresAt <= now || challenge.attempts >= 5) {
      await ctx.db.patch(challenge._id, { consumedAt: now });
      return false;
    }
    let mismatch = challenge.codeHash.length ^ codeHash.length;
    for (let index = 0; index < Math.max(challenge.codeHash.length, codeHash.length); index += 1)
      mismatch |= (challenge.codeHash.charCodeAt(index) || 0) ^ (codeHash.charCodeAt(index) || 0);
    if (mismatch !== 0) {
      const attempts = challenge.attempts + 1;
      await ctx.db.patch(challenge._id, {
        attempts,
        ...(attempts >= 5 ? { consumedAt: now } : {}),
      });
      return false;
    }
    await ctx.db.patch(challenge._id, { consumedAt: now });
    await createNotification(
      ctx,
      userId,
      `security:app-lock:${challenge._id}:verified`,
      'security',
      'security',
      String(challenge._id),
      'Email recovery code verified',
      'A code for resetting this device’s app passcode was verified.',
    );
    return true;
  },
});

export const verifyAppLockReset = action({
  args: { challengeId: v.string(), code: v.string() },
  handler: async (
    ctx,
    { challengeId, code },
  ): Promise<{ verified: boolean; userId: Id<'users'> }> => {
    if (!/^[a-f0-9]{64}$/.test(challengeId) || !/^\d{6}$/.test(code))
      throw new Error('Invalid or expired reset code.');
    const { userId } = await ctx.runQuery(internal.auth.appLockResetIdentity, {});
    const verified = await ctx.runMutation(internal.auth.consumeAppLockReset, {
      userId,
      challengeIdHash: await sha256(challengeId),
      codeHash: await sha256(`${challengeId}:${code}`),
      now: Date.now(),
    });
    return { verified, userId };
  },
});
