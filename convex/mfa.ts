/**
 * Multi-factor sign-in: authenticator apps (TOTP) and recovery codes, next to the email code.
 *
 * Enrollment: `startTotp` makes a secret (encrypted at rest with the key vault) and returns the
 * QR code; `confirmTotp` turns it on once the app's first code checks out and hands back recovery
 * codes (shown once, stored as hashes). Turning the app off or making new recovery codes needs a
 * current code. Sign-in uses `verifySecondFactor` (see `auth.ts`).
 */
import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { decryptSecret, encryptSecret, isVaultConfigured } from './ai/keyVault';
import { createNotification } from './notifications/mutations';
import { qrPath } from './qr';
import { getOptionalUser } from './shared/auth';
import { generateOtp, OTP_MAX_AGE_SECONDS, sendTwoFactorEmail } from './shared/email';
import { recordSecurityEvent } from './admin/guard';
import {
  groupSecret,
  hashRecoveryCode,
  newRecoveryCodes,
  newTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from './mfaDomain';

const MFA_MAX_FAILED_ATTEMPTS = 5;
const MFA_LOCKOUT_MS = 15 * 60_000;
const MFA_ATTEMPT_WINDOW_MS = 15 * 60_000;
const DISABLE_EMAIL_RESEND_MS = 30_000;
const DISABLE_CHALLENGE_LIFETIME_MS = OTP_MAX_AGE_SECONDS * 1000;
const DISABLE_PROOF_LIFETIME_MS = 5 * 60_000;

const RESET_FAILURES = {
  failedAttempts: undefined,
  failedWindowStart: undefined,
  lockedUntil: undefined,
} as const;

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function equalDigest(left: string, right: string): boolean {
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function assertNotLocked(row: Doc<'mfaFactors'> | null, now: number) {
  if (row?.lockedUntil !== undefined && row.lockedUntil > now) {
    throw new Error('TWO_FACTOR_RATE_LIMITED');
  }
}

function nextFailurePatch(row: Doc<'mfaFactors'> | null, now: number) {
  const windowExpired =
    !row ||
    (row.lockedUntil !== undefined && row.lockedUntil <= now) ||
    row.failedWindowStart === undefined ||
    now - row.failedWindowStart >= MFA_ATTEMPT_WINDOW_MS;
  const failedAttempts = windowExpired ? 1 : (row.failedAttempts ?? 0) + 1;
  const failedWindowStart = windowExpired ? now : row.failedWindowStart!;
  const lockedUntil = failedAttempts >= MFA_MAX_FAILED_ATTEMPTS ? now + MFA_LOCKOUT_MS : undefined;
  return { failedAttempts, failedWindowStart, lockedUntil };
}

async function factorsRow(ctx: { db: QueryCtx['db'] }, userId: Id<'users'>) {
  return ctx.db
    .query('mfaFactors')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
}

function summarize(row: Doc<'mfaFactors'> | null) {
  const codes = row?.recoveryCodes ?? [];
  return {
    totp: Boolean(row?.totpSecret && row.totpConfirmedAt !== undefined),
    totpSince: row?.totpConfirmedAt ?? null,
    recoveryTotal: codes.length,
    recoveryRemaining: codes.filter((code) => code.usedAt === undefined).length,
    recoveryCreatedAt: row?.recoveryCreatedAt ?? null,
  };
}

/** Whether any extra factor is on for a user (TOTP), for the sign-in gate. */
export async function hasTotp(ctx: { db: QueryCtx['db'] }, userId: Id<'users'>) {
  return summarize(await factorsRow(ctx, userId)).totp;
}

/** Your sign-in factors (Settings → Security). */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const user = await getOptionalUser(ctx);
    if (!user) return null;
    return { ...summarize(await factorsRow(ctx, user._id)), available: isVaultConfigured() };
  },
});

// ---------- Internal state ----------

export type Factors = {
  email: string | null;
  username: string | null;
  totpSecret: string | null;
  totpPendingSecret: string | null;
  totpLastStep: number | null;
  lockedUntil: number | null;
  recoveryHashes: string[];
  totp: boolean;
  totpSince: number | null;
  recoveryTotal: number;
  recoveryRemaining: number;
  recoveryCreatedAt: number | null;
};

export const factorsFor = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }): Promise<Factors> => {
    const user = await ctx.db.get(userId);
    const row = await factorsRow(ctx, userId);
    return {
      email: user?.email ?? null,
      username: user?.username ?? null,
      totpSecret: row?.totpConfirmedAt !== undefined ? (row?.totpSecret ?? null) : null,
      totpPendingSecret: row?.totpPendingSecret ?? null,
      totpLastStep: row?.totpLastStep ?? null,
      lockedUntil: row?.lockedUntil ?? null,
      recoveryHashes: (row?.recoveryCodes ?? [])
        .filter((code) => code.usedAt === undefined)
        .map((code) => code.hash),
      ...summarize(row),
    };
  },
});

async function upsert(ctx: MutationCtx, userId: Id<'users'>, patch: Partial<Doc<'mfaFactors'>>) {
  const row = await factorsRow(ctx, userId);
  const now = Date.now();
  if (row) await ctx.db.patch(row._id, { ...patch, updatedAt: now });
  else await ctx.db.insert('mfaFactors', { userId, ...patch, updatedAt: now });
}

/** Atomically checks lockout and increments failed MFA attempts for settings actions. */
export const recordFailedAttempt = internalMutation({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const row = await factorsRow(ctx, userId);
    const now = Date.now();
    assertNotLocked(row, now);
    const patch = nextFailurePatch(row, now);
    await upsert(ctx, userId, patch);
    return { failedAttempts: patch.failedAttempts, lockedUntil: patch.lockedUntil ?? null };
  },
});

export const savePending = internalMutation({
  args: { userId: v.id('users'), secret: v.string() },
  handler: async (ctx, { userId, secret }) => {
    await upsert(ctx, userId, { totpPendingSecret: secret });
  },
});

export const activateTotp = internalMutation({
  args: {
    userId: v.id('users'),
    pendingSecret: v.string(),
    step: v.number(),
    recoveryHashes: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { userId, pendingSecret, step, recoveryHashes }) => {
    const row = await factorsRow(ctx, userId);
    if (!row?.totpPendingSecret || row.totpPendingSecret !== pendingSecret)
      throw new Error('TOTP_ENROLLMENT_CHANGED');
    const now = Date.now();
    assertNotLocked(row, now);
    const recoveryDetail = recoveryHashes
      ? ` ${recoveryHashes.length} recovery code${recoveryHashes.length === 1 ? '' : 's'} were created and shown once.`
      : '';
    await upsert(ctx, userId, {
      totpSecret: row.totpPendingSecret,
      totpPendingSecret: undefined,
      totpConfirmedAt: now,
      totpLastStep: step,
      ...RESET_FAILURES,
      ...(recoveryHashes
        ? { recoveryCodes: recoveryHashes.map((hash) => ({ hash })), recoveryCreatedAt: now }
        : {}),
    });
    await recordSecurityEvent(ctx, { kind: 'mfa.totp_enabled', userId });
    await createNotification(
      ctx,
      userId,
      `security:totp-on:${now}`,
      'security',
      'account',
      String(userId),
      'Authenticator app turned on',
      `Sign-in now asks for a code from your authenticator app.${recoveryDetail} If this wasn’t you, change your password and turn it off in Settings → Security.`,
    );
  },
});

export const deactivateTotp = internalMutation({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const now = Date.now();
    await upsert(ctx, userId, {
      totpSecret: undefined,
      totpPendingSecret: undefined,
      totpConfirmedAt: undefined,
      totpLastStep: undefined,
    });
    await recordSecurityEvent(ctx, { kind: 'mfa.totp_disabled', userId });
    await createNotification(
      ctx,
      userId,
      `security:totp-off:${now}`,
      'security',
      'account',
      String(userId),
      'Authenticator app turned off',
      'Sign-in no longer asks for an authenticator code. If this wasn’t you, change your password now.',
    );
  },
});

export const replaceRecoveryCodes = internalMutation({
  args: { userId: v.id('users'), hashes: v.array(v.string()) },
  handler: async (ctx, { userId, hashes }) => {
    const now = Date.now();
    await upsert(ctx, userId, {
      recoveryCodes: hashes.map((hash) => ({ hash })),
      recoveryCreatedAt: now,
    });
    const count = hashes.length;
    await createNotification(
      ctx,
      userId,
      `security:recovery-codes:${now}:${hashes[0] ?? 'empty'}`,
      'security',
      'account',
      String(userId),
      'Recovery codes regenerated',
      `${count} new recovery code${count === 1 ? '' : 's'} were created. Your previous codes no longer work; save the new codes now. They are shown only once.`,
    );
  },
});

/** Records a successful factor: the TOTP step (no replay) or the recovery code used up. */
export const recordFactorUse = internalMutation({
  args: {
    userId: v.id('users'),
    totpStep: v.optional(v.number()),
    recoveryHash: v.optional(v.string()),
    notifyRecoverySignIn: v.optional(v.boolean()),
    enforceLockout: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { userId, totpStep, recoveryHash, notifyRecoverySignIn, enforceLockout },
  ) => {
    const row = await factorsRow(ctx, userId);
    if (!row) return false;
    const now = Date.now();
    if (enforceLockout) assertNotLocked(row, now);
    if (totpStep !== undefined) {
      if (row.totpLastStep !== undefined && totpStep <= row.totpLastStep) return false;
      await ctx.db.patch(row._id, {
        totpLastStep: totpStep,
        ...(enforceLockout ? RESET_FAILURES : {}),
        updatedAt: now,
      });
      return true;
    }
    if (recoveryHash) {
      const codes = row.recoveryCodes ?? [];
      const index = codes.findIndex(
        (code) => code.hash === recoveryHash && code.usedAt === undefined,
      );
      if (index < 0) return false;
      const next = codes.map((code, i) => (i === index ? { ...code, usedAt: now } : code));
      await ctx.db.patch(row._id, {
        recoveryCodes: next,
        ...(enforceLockout ? RESET_FAILURES : {}),
        updatedAt: now,
      });
      if (notifyRecoverySignIn ?? true) {
        const left = next.filter((code) => code.usedAt === undefined).length;
        await createNotification(
          ctx,
          userId,
          `security:recovery-used:${recoveryHash}`,
          'security',
          'account',
          String(userId),
          'Recovery code used',
          `${left} recovery code${left === 1 ? '' : 's'} left. Make new ones in Settings → Security if you’re running low.`,
        );
      }
      return true;
    }
    return false;
  },
});

// ---------- Email 2FA disable verification ----------

export const saveDisableChallenge = internalMutation({
  args: {
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    now: v.number(),
  },
  handler: async (ctx, { userId, challengeIdHash, codeHash, now }) => {
    const user = await ctx.db.get(userId);
    if (
      !user ||
      user.deletedAt !== undefined ||
      !user.email ||
      user.emailVerificationTime === undefined
    ) {
      throw new Error('EMAIL_NOT_VERIFIED');
    }
    const row = await factorsRow(ctx, userId);
    assertNotLocked(row, now);
    if (row?.disableChallenge && now - row.disableChallenge.sentAt < DISABLE_EMAIL_RESEND_MS) {
      throw new Error('TWO_FACTOR_RATE_LIMITED');
    }
    await upsert(ctx, userId, {
      disableChallenge: {
        challengeIdHash,
        codeHash,
        sentAt: now,
        expiresAt: now + DISABLE_CHALLENGE_LIFETIME_MS,
      },
    });
    return { email: user.email.toLowerCase() };
  },
});

export const clearDisableChallenge = internalMutation({
  args: { userId: v.id('users'), challengeIdHash: v.string() },
  handler: async (ctx, { userId, challengeIdHash }) => {
    const row = await factorsRow(ctx, userId);
    if (
      row?.disableChallenge &&
      equalDigest(row.disableChallenge.challengeIdHash, challengeIdHash)
    ) {
      await ctx.db.patch(row._id, { disableChallenge: undefined, updatedAt: Date.now() });
    }
  },
});

export const consumeDisableChallengeAndIssueProof = internalMutation({
  args: {
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    proofHash: v.string(),
  },
  handler: async (ctx, { userId, challengeIdHash, codeHash, proofHash }) => {
    const row = await factorsRow(ctx, userId);
    const now = Date.now();
    assertNotLocked(row, now);
    const challenge = row?.disableChallenge;
    const valid =
      Boolean(challenge) &&
      challenge!.expiresAt > now &&
      equalDigest(challenge!.challengeIdHash, challengeIdHash) &&
      equalDigest(challenge!.codeHash, codeHash);
    if (!valid) {
      const failurePatch = nextFailurePatch(row, now);
      await upsert(ctx, userId, {
        ...failurePatch,
        ...(challenge && challenge.expiresAt <= now ? { disableChallenge: undefined } : {}),
      });
      return false;
    }
    await upsert(ctx, userId, {
      disableChallenge: undefined,
      disableProofHash: proofHash,
      disableProofExpiresAt: now + DISABLE_PROOF_LIFETIME_MS,
      ...RESET_FAILURES,
    });
    return true;
  },
});

export const issueDisableProof = internalMutation({
  args: { userId: v.id('users'), proofHash: v.string() },
  handler: async (ctx, { userId, proofHash }) => {
    const row = await factorsRow(ctx, userId);
    const now = Date.now();
    assertNotLocked(row, now);
    await upsert(ctx, userId, {
      disableProofHash: proofHash,
      disableProofExpiresAt: now + DISABLE_PROOF_LIFETIME_MS,
      ...RESET_FAILURES,
    });
  },
});

/** Validates and consumes a single-use proof before disabling email 2FA. */
export async function consumeDisableTwoFactorProof(
  ctx: MutationCtx,
  userId: Id<'users'>,
  verificationProof: string | undefined,
) {
  if (!verificationProof || !verificationProof.trim()) {
    throw new Error('TWO_FACTOR_VERIFICATION_REQUIRED');
  }
  const row = await factorsRow(ctx, userId);
  const now = Date.now();
  if (
    !row?.disableProofHash ||
    row.disableProofExpiresAt === undefined ||
    row.disableProofExpiresAt <= now
  ) {
    throw new Error('TWO_FACTOR_VERIFICATION_REQUIRED');
  }
  const proofHash = await sha256(verificationProof.trim());
  if (!equalDigest(row.disableProofHash, proofHash)) {
    throw new Error('TWO_FACTOR_VERIFICATION_REQUIRED');
  }
  await ctx.db.patch(row._id, {
    disableProofHash: undefined,
    disableProofExpiresAt: undefined,
    updatedAt: now,
  });
}

// ---------- Verification (sign-in and sensitive changes) ----------

export type SecondFactor = 'totp' | 'recovery';

/**
 * Checks a TOTP or recovery code for a user and records its use. Returns false for a wrong,
 * reused or unavailable code. In `settings` context, enforces per-user attempt rate limiting.
 */
export async function verifySecondFactor(
  ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>,
  userId: Id<'users'>,
  method: SecondFactor,
  code: string,
  context: 'sign-in' | 'settings' = 'sign-in',
): Promise<boolean> {
  const enforceLockout = context === 'settings';
  const factors: Factors = await ctx.runQuery(internal.mfa.factorsFor, { userId });
  if (enforceLockout && factors.lockedUntil !== null && factors.lockedUntil > Date.now()) {
    throw new Error('TWO_FACTOR_RATE_LIMITED');
  }
  if (method === 'totp') {
    if (!factors.totpSecret) {
      if (enforceLockout) await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
      return false;
    }
    const secret = await decryptSecret(factors.totpSecret, String(userId));
    const step = await verifyTotp(secret, code, {
      ...(factors.totpLastStep !== null ? { lastUsedStep: factors.totpLastStep } : {}),
    });
    if (step === null) {
      if (enforceLockout) await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
      return false;
    }
    const used: boolean = await ctx.runMutation(internal.mfa.recordFactorUse, {
      userId,
      totpStep: step,
      enforceLockout,
    });
    if (!used && enforceLockout) {
      await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
    }
    return used;
  }
  if (normalizeRecoveryCode(code).length !== 12) {
    if (enforceLockout) await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
    return false;
  }
  const hash = await hashRecoveryCode(String(userId), code);
  if (!factors.recoveryHashes.includes(hash)) {
    if (enforceLockout) await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
    return false;
  }
  const used: boolean = await ctx.runMutation(internal.mfa.recordFactorUse, {
    userId,
    recoveryHash: hash,
    notifyRecoverySignIn: context === 'sign-in',
    enforceLockout,
  });
  if (!used && enforceLockout) {
    await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
  }
  return used;
}

async function signedInUser(ctx: ActionCtx): Promise<Id<'users'>> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error('AUTH_REQUIRED');
  // Banned or suspended accounts can't change their sign-in factors (convex/admin).
  if (!(await ctx.runQuery(internal.admin.account.signInAllowed, { userId })))
    throw new ConvexError({ code: 'ACCOUNT_SUSPENDED' });
  return userId;
}

async function hashedCodes(userId: Id<'users'>) {
  const codes = newRecoveryCodes();
  return {
    codes,
    hashes: await Promise.all(codes.map((code) => hashRecoveryCode(String(userId), code))),
  };
}

// ---------- Enrollment ----------

/** Starts adding an authenticator app: a new secret, its QR code and the key to type by hand. */
export const startTotp = action({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ secret: string; uri: string; qr: { size: number; path: string } }> => {
    const userId = await signedInUser(ctx);
    if (!isVaultConfigured()) throw new Error('MFA_UNAVAILABLE');
    const factors: Factors = await ctx.runQuery(internal.mfa.factorsFor, { userId });
    if (factors.totp) throw new Error('TOTP_ALREADY_ON');
    const secret = newTotpSecret();
    await ctx.runMutation(internal.mfa.savePending, {
      userId,
      secret: await encryptSecret(secret, String(userId)),
    });
    const uri = otpauthUri(
      secret,
      factors.username ? `@${factors.username}` : (factors.email ?? 'account'),
    );
    return { secret: groupSecret(secret), uri, qr: qrPath(uri) };
  },
});

/** Turns the authenticator app on after its first code checks out; returns recovery codes once. */
export const confirmTotp = action({
  args: { code: v.string() },
  handler: async (ctx, { code }): Promise<{ recoveryCodes: string[] | null }> => {
    const userId = await signedInUser(ctx);
    const factors: Factors = await ctx.runQuery(internal.mfa.factorsFor, { userId });
    if (!factors.totpPendingSecret) throw new Error('TOTP_NOT_STARTED');
    if (factors.lockedUntil !== null && factors.lockedUntil > Date.now()) {
      throw new Error('TWO_FACTOR_RATE_LIMITED');
    }
    const secret = await decryptSecret(factors.totpPendingSecret, String(userId));
    const step = await verifyTotp(secret, code);
    if (step === null) {
      await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
      throw new Error('INVALID_CODE');
    }
    // First factor: give recovery codes too (keep existing ones otherwise).
    const fresh = factors.recoveryRemaining === 0 ? await hashedCodes(userId) : null;
    await ctx.runMutation(internal.mfa.activateTotp, {
      userId,
      pendingSecret: factors.totpPendingSecret,
      step,
      ...(fresh ? { recoveryHashes: fresh.hashes } : {}),
    });
    return { recoveryCodes: fresh?.codes ?? null };
  },
});

/** Turns the authenticator app off; needs a current authenticator or recovery code. */
export const disableTotp = action({
  args: { code: v.string() },
  handler: async (ctx, { code }): Promise<null> => {
    const userId = await signedInUser(ctx);
    const method: SecondFactor = /^\d{6}$/.test(code.trim()) ? 'totp' : 'recovery';
    if (!(await verifySecondFactor(ctx, userId, method, code, 'settings')))
      throw new Error('INVALID_CODE');
    await ctx.runMutation(internal.mfa.deactivateTotp, { userId });
    return null;
  },
});

/**
 * New recovery codes (the old ones stop working). With an authenticator app on, a current code
 * from it (or an unused recovery code) is required.
 */
export const regenerateRecoveryCodes = action({
  args: { code: v.optional(v.string()) },
  handler: async (ctx, { code }): Promise<{ recoveryCodes: string[] }> => {
    const userId = await signedInUser(ctx);
    const factors: Factors = await ctx.runQuery(internal.mfa.factorsFor, { userId });
    if (factors.lockedUntil !== null && factors.lockedUntil > Date.now()) {
      throw new Error('TWO_FACTOR_RATE_LIMITED');
    }
    if (factors.totp) {
      const trimmed = (code ?? '').trim();
      if (!trimmed) {
        await ctx.runMutation(internal.mfa.recordFailedAttempt, { userId });
        throw new Error('INVALID_CODE');
      }
      const method: SecondFactor = /^\d{6}$/.test(trimmed) ? 'totp' : 'recovery';
      if (!(await verifySecondFactor(ctx, userId, method, trimmed, 'settings')))
        throw new Error('INVALID_CODE');
    }
    const { codes, hashes } = await hashedCodes(userId);
    await ctx.runMutation(internal.mfa.replaceRecoveryCodes, { userId, hashes });
    return { recoveryCodes: codes };
  },
});

/** Emails a one-time verification code for turning off email two-factor sign-in. */
export const requestEmailTwoFactorDisableCode = action({
  args: {},
  handler: async (ctx): Promise<{ challengeId: string }> => {
    const userId = await signedInUser(ctx);
    const challengeId = randomHex(32);
    const code = generateOtp();
    const challengeIdHash = await sha256(challengeId);
    const codeHash = await sha256(`${challengeId}:${code}`);
    const { email } = await ctx.runMutation(internal.mfa.saveDisableChallenge, {
      userId,
      challengeIdHash,
      codeHash,
      now: Date.now(),
    });
    try {
      await sendTwoFactorEmail(email, code);
    } catch (error) {
      await ctx.runMutation(internal.mfa.clearDisableChallenge, { userId, challengeIdHash });
      throw error;
    }
    return { challengeId };
  },
});

/**
 * Verifies a second-factor code (email OTP challenge, TOTP code, or recovery code) and returns a
 * single-use proof required by `users.mutations.setTwoFactorEnabled({ enabled: false })`.
 */
export const verifyEmailTwoFactorDisable = action({
  args: {
    code: v.string(),
    challengeId: v.optional(v.string()),
  },
  handler: async (ctx, { code, challengeId }): Promise<{ verificationProof: string }> => {
    const userId = await signedInUser(ctx);
    const trimmed = code.trim();
    const proof = randomHex(32);
    const proofHash = await sha256(proof);
    if (challengeId !== undefined) {
      const ok: boolean = await ctx.runMutation(internal.mfa.consumeDisableChallengeAndIssueProof, {
        userId,
        challengeIdHash: await sha256(challengeId),
        codeHash: await sha256(`${challengeId}:${trimmed}`),
        proofHash,
      });
      if (!ok) throw new Error('INVALID_CODE');
      return { verificationProof: proof };
    }
    const method: SecondFactor = /^\d{6}$/.test(trimmed) ? 'totp' : 'recovery';
    if (!(await verifySecondFactor(ctx, userId, method, trimmed, 'settings'))) {
      throw new Error('INVALID_CODE');
    }
    await ctx.runMutation(internal.mfa.issueDisableProof, { userId, proofHash });
    return { verificationProof: proof };
  },
});
