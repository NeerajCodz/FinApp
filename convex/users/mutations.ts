import { mutation, type MutationCtx } from '../_generated/server';
import { v } from 'convex/values';
import { requireUser } from '../shared/auth';
import { deleteStorageIfUnused, storageInUse } from '../shared/storage';
import { assertCurrency } from '../shared/validators';
import {
  RESERVED_USERNAMES,
  normalizePhone,
  normalizeUsername,
  validateProfileUpdate,
  type AccentValue,
  type ProfileUpdate,
  type UsageMode,
  type UserSettings,
} from './domain';
import type { AvatarGender } from '../avatars/domain';
import { publishMutationResult, replayMutationResult, recordSyncChange } from '../sync/common';
import { avatarUrlForUser } from '../avatars/helpers';
import type { Doc } from '../_generated/dataModel';
import { recordSecurityEvent } from '../admin/guard';
import { consumeDisableTwoFactorProof } from '../mfa';
import { isStarterDefaultCategoryMutationId } from '../categories/starters';

type UserMutationContext = Parameters<typeof requireUser>[0];

type ProfileUpdateArgs = {
  displayName?: string;
  username?: string;
  bio?: string;
  phone?: string;
  defaultCurrency?: string;
  timezone?: string;
  accent?: AccentValue;
  avatarId?: string;
  gender?: AvatarGender;
  usageMode?: UsageMode;
  clientMutationId?: string;
};

function normalizeProfileUpdate(update: ProfileUpdate): ProfileUpdate {
  const normalized: ProfileUpdate = {};
  if (update.displayName !== undefined) normalized.displayName = update.displayName.trim();
  if (update.username !== undefined) normalized.username = normalizeUsername(update.username);
  if (update.bio !== undefined) normalized.bio = update.bio.trim().replace(/\s+/g, ' ');
  if (update.phone !== undefined) normalized.phone = normalizePhone(update.phone);
  if (update.defaultCurrency !== undefined)
    normalized.defaultCurrency = update.defaultCurrency.toUpperCase();
  if (update.timezone !== undefined) normalized.timezone = update.timezone.trim();
  if (update.accent !== undefined) normalized.accent = update.accent.trim() as AccentValue;
  if (update.avatarId !== undefined) normalized.avatarId = update.avatarId.trim().toUpperCase();
  if (update.gender !== undefined) normalized.gender = update.gender;
  if (update.usageMode !== undefined) normalized.usageMode = update.usageMode;
  return normalized;
}
async function validateAvatarSelection(
  ctx: UserMutationContext,
  user: { avatarId?: string },
  update: ProfileUpdate,
): Promise<ProfileUpdate> {
  if (update.avatarId === undefined && update.gender === undefined) return update;
  const avatarId = update.avatarId ?? user.avatarId;
  if (!avatarId) throw new Error('INVALID_AVATAR');
  const avatar = await ctx.db
    .query('avatars')
    .withIndex('by_avatarId', (query) => query.eq('avatarId', avatarId))
    .unique();
  if (!avatar) throw new Error('INVALID_AVATAR');
  if (update.gender !== undefined && update.gender !== avatar.gender)
    throw new Error('AVATAR_GENDER_MISMATCH');
  return { ...update, avatarId, gender: avatar.gender };
}

function profilePatch(user: { phone?: string }, update: ProfileUpdate, updatedAt: number) {
  const { usageMode: _usageMode, ...userFields } = update;
  void _usageMode;
  return {
    ...userFields,
    ...(userFields.phone !== undefined && userFields.phone !== user.phone
      ? { phoneVerificationTime: undefined }
      : {}),
    updatedAt,
  };
}

export async function updateProfile(ctx: UserMutationContext, update: ProfileUpdate) {
  const user = await requireUser(ctx);
  if (!user) throw new Error('AUTH_REQUIRED');
  if (user.emailVerificationTime === undefined) throw new Error('EMAIL_NOT_VERIFIED');
  const normalized = normalizeProfileUpdate(update);
  validateProfileUpdate(normalized);
  const profileUpdate = await validateAvatarSelection(ctx, user, normalized);
  if (profileUpdate.defaultCurrency !== undefined) assertCurrency(profileUpdate.defaultCurrency);
  const updatedAt = Date.now();
  const patch = profilePatch(user, profileUpdate, updatedAt);
  await ctx.db.patch(user._id, patch);
  return { ...user, ...patch };
}

export const update = mutation({
  args: {
    displayName: v.optional(v.string()),
    username: v.optional(v.string()),
    bio: v.optional(v.string()),
    phone: v.optional(v.string()),
    defaultCurrency: v.optional(v.string()),
    timezone: v.optional(v.string()),
    accent: v.optional(v.string()),
    avatarId: v.optional(v.string()),
    gender: v.optional(v.union(v.literal('neutral'), v.literal('male'), v.literal('female'))),
    usageMode: v.optional(v.union(v.literal('personal'), v.literal('shared'))),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args: ProfileUpdateArgs) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (user.emailVerificationTime === undefined) throw new Error('EMAIL_NOT_VERIFIED');
    const replay = await replayMutationResult(ctx, user._id, args.clientMutationId, 'user.update');
    if (replay.found) return replay.result;
    const normalized = normalizeProfileUpdate(args);
    validateProfileUpdate(normalized);
    const profileUpdate = await validateAvatarSelection(ctx, user, normalized);
    if (profileUpdate.defaultCurrency !== undefined) assertCurrency(profileUpdate.defaultCurrency);
    if (profileUpdate.username !== undefined && profileUpdate.username !== user.username) {
      if (RESERVED_USERNAMES.includes(profileUpdate.username)) throw new Error('USERNAME_RESERVED');
      const taken = await ctx.db
        .query('users')
        .withIndex('by_username', (query) => query.eq('username', profileUpdate.username))
        .unique();
      if (taken && taken._id !== user._id) throw new Error('USERNAME_TAKEN');
    }
    const updatedAt = Date.now();
    const patch = profilePatch(user, profileUpdate, updatedAt);
    await ctx.db.patch(user._id, patch);
    let settingsSyncChange: { id: string; document: unknown } | null = null;
    if (
      profileUpdate.defaultCurrency !== undefined ||
      profileUpdate.timezone !== undefined ||
      normalized.usageMode !== undefined
    ) {
      const settings = await ctx.db
        .query('userSettings')
        .withIndex('by_user', (query) => query.eq('userId', user._id))
        .unique();
      if (settings) {
        const settingsPatch = {
          ...(normalized.defaultCurrency !== undefined
            ? { currency: normalized.defaultCurrency }
            : {}),
          ...(normalized.timezone !== undefined ? { timezone: normalized.timezone } : {}),
          ...(normalized.usageMode !== undefined ? { usageMode: normalized.usageMode } : {}),
          updatedAt,
        };
        settingsSyncChange = {
          id: String(settings._id),
          document: { ...settings, ...settingsPatch },
        };
        await ctx.db.patch(settings._id, settingsPatch);
      } else {
        const nextSettings = {
          userId: user._id,
          currency: normalized.defaultCurrency ?? user.defaultCurrency ?? 'INR',
          timezone: normalized.timezone ?? user.timezone ?? 'Asia/Kolkata',
          firstDayOfWeek: 1,
          financialMonthStart: 1,
          language: 'en',
          appearance: 'system' as const,
          notificationPreferences: {},
          appLockPreferences: { enabled: false, fallback: 'device-pin' as const },
          ...(normalized.usageMode !== undefined ? { usageMode: normalized.usageMode } : {}),
          updatedAt,
        };
        const settingsId = await ctx.db.insert('userSettings', nextSettings);
        settingsSyncChange = {
          id: String(settingsId),
          document: { _id: settingsId, ...nextSettings },
        };
      }
    }
    const updated = { ...user, ...patch };
    // The synced profile carries the resolved photo URL, so a profile edit never drops it.
    const avatarUrl = await avatarUrlForUser(ctx, updated);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'user.update',
      { ...updated, avatarUrl },
      'users',
      String(user._id),
      updatedAt,
      { ...updated, _id: user._id, avatarUrl },
    );
    if (settingsSyncChange) {
      await recordSyncChange(
        ctx,
        user._id,
        'userSettings',
        settingsSyncChange.id,
        updatedAt,
        settingsSyncChange.document,
      );
    }
    return { ...updated, avatarUrl };
  },
});

/** Largest profile photo accepted (clients resize before uploading). */
export const AVATAR_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
const AVATAR_CONTENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** Upload URL for a profile photo; the client POSTs the image, then calls `setUploadedAvatar`. */
export const generateAvatarUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (user.emailVerificationTime === undefined) throw new Error('EMAIL_NOT_VERIFIED');
    return ctx.storage.generateUploadUrl();
  },
});

/** Patches the profile and publishes it (with its resolved photo URL) to the sync feed. */
async function publishProfilePatch(
  ctx: MutationCtx,
  user: Doc<'users'>,
  patch: Partial<Doc<'users'>>,
) {
  const updatedAt = Date.now();
  await ctx.db.patch(user._id, { ...patch, updatedAt });
  const next = { ...user, ...patch, updatedAt };
  const avatarUrl = await avatarUrlForUser(ctx, next);
  const document = { ...next, _id: user._id, avatarUrl };
  await recordSyncChange(ctx, user._id, 'users', String(user._id), updatedAt, document);
  return document;
}

async function deleteStoredAvatar(ctx: MutationCtx, storageId: string | undefined) {
  const id = storageId ? ctx.db.system.normalizeId('_storage', storageId) : null;
  if (id) await deleteStorageIfUnused(ctx, id);
}

/**
 * Uses an uploaded image as the profile photo. The photo replaces the preset avatar (a preset
 * wins when both are set) and the previously uploaded photo is deleted.
 */
export const setUploadedAvatar = mutation({
  args: { storageId: v.id('_storage') },
  handler: async (ctx, { storageId }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (user.emailVerificationTime === undefined) throw new Error('EMAIL_NOT_VERIFIED');
    if (user.avatarStorageId !== String(storageId) && (await storageInUse(ctx, storageId)))
      throw new Error('AVATAR_STORAGE_IN_USE');
    const file = await ctx.db.system.get('_storage', storageId);
    if (!file) throw new Error('AVATAR_UPLOAD_MISSING');
    const contentType = (file.contentType ?? '').toLowerCase();
    // Clients check type and size before uploading; a rejected file is left for storage cleanup
    // (a delete here would be rolled back with the failed mutation).
    if (file.size > AVATAR_UPLOAD_MAX_BYTES) throw new Error('AVATAR_TOO_LARGE');
    // Uploads without a recorded type are accepted (the client already checked the file).
    if (contentType && !AVATAR_CONTENT_TYPES.has(contentType))
      throw new Error('AVATAR_UNSUPPORTED_TYPE');
    const previousAvatarStorageId = user.avatarStorageId;
    const document = await publishProfilePatch(ctx, user, {
      avatarStorageId: String(storageId),
      avatarId: undefined,
      image: undefined,
    });
    if (previousAvatarStorageId !== String(storageId))
      await deleteStoredAvatar(ctx, previousAvatarStorageId);
    return document;
  },
});

/**
 * Removes the uploaded profile photo. `avatarId` switches to a preset in the same call, so the
 * profile shows the picture the user chose instead of initials.
 */
export const removeUploadedAvatar = mutation({
  args: { avatarId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (user.emailVerificationTime === undefined) throw new Error('EMAIL_NOT_VERIFIED');
    let preset: { avatarId: string; gender: AvatarGender } | undefined;
    if (args.avatarId !== undefined) {
      const avatarId = args.avatarId.trim().toUpperCase();
      const avatar = await ctx.db
        .query('avatars')
        .withIndex('by_avatarId', (query) => query.eq('avatarId', avatarId))
        .unique();
      if (!avatar) throw new Error('INVALID_AVATAR');
      preset = { avatarId: avatar.avatarId, gender: avatar.gender };
    }
    const previousAvatarStorageId = user.avatarStorageId;
    const document = await publishProfilePatch(ctx, user, {
      avatarStorageId: undefined,
      image: undefined,
      ...(preset ?? {}),
    });
    await deleteStoredAvatar(ctx, previousAvatarStorageId);
    return document;
  },
});

export async function updateSettings(ctx: UserMutationContext, settings: Partial<UserSettings>) {
  const user = await requireUser(ctx);
  if (!user) throw new Error('AUTH_REQUIRED');
  await ctx.db.patch(user._id, { updatedAt: Date.now() });
  return settings;
}

export const setTwoFactorEnabled = mutation({
  args: {
    enabled: v.boolean(),
    verificationProof: v.optional(v.string()),
  },
  handler: async (ctx, { enabled, verificationProof }) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    if (enabled && user.emailVerificationTime === undefined) {
      throw new Error('EMAIL_NOT_VERIFIED');
    }
    if (!enabled) {
      await consumeDisableTwoFactorProof(ctx, user._id, verificationProof);
    }

    const settings = await ctx.db
      .query('userSettings')
      .withIndex('by_user', (query) => query.eq('userId', user._id))
      .unique();
    const updatedAt = Date.now();
    await recordSecurityEvent(ctx, {
      kind: enabled ? 'mfa.email_enabled' : 'mfa.email_disabled',
      userId: user._id,
    });
    if (settings) {
      await ctx.db.patch(settings._id, { twoFactorEnabled: enabled, updatedAt });
    } else {
      await ctx.db.insert('userSettings', {
        userId: user._id,
        currency: user.defaultCurrency ?? 'INR',
        timezone: user.timezone ?? 'Asia/Kolkata',
        firstDayOfWeek: 1,
        financialMonthStart: 1,
        language: 'en',
        appearance: 'system',
        notificationPreferences: {},
        appLockPreferences: { enabled: false, fallback: 'device-pin' },
        twoFactorEnabled: enabled,
        updatedAt,
      });
    }
    await ctx.db.patch(user._id, { updatedAt, signupTwoFactorEnabled: undefined });
    return { twoFactorEnabled: enabled };
  },
});

export async function requestAccountDeletion(ctx: UserMutationContext) {
  const user = await requireUser(ctx);
  if (!user) throw new Error('AUTH_REQUIRED');
  const deletedAt = Date.now();
  await ctx.db.patch(user._id, { deletedAt, updatedAt: deletedAt });
  return { deletedAt };
}

export const setDefaultAccount = mutation({
  args: {
    accountId: v.union(v.id('accounts'), v.null()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'user.defaultAccount',
    );
    if (replay.found) return replay.result;
    if (args.accountId !== null) {
      const account = await ctx.db.get(args.accountId);
      if (!account || account.ownerId !== user._id || account.archivedAt !== undefined)
        throw new Error('INVALID_ACCOUNT');
    }
    const updatedAt = Date.now();
    const patch = { defaultAccountId: args.accountId ?? undefined, updatedAt };
    await ctx.db.patch(user._id, patch);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'user.defaultAccount',
      args.accountId,
      'users',
      String(user._id),
      updatedAt,
      { ...user, ...patch, _id: user._id },
    );
    return args.accountId;
  },
});

export const setDefaultCategory = mutation({
  args: {
    transactionType: v.union(v.literal('expense'), v.literal('income')),
    categoryId: v.union(v.id('categories'), v.null()),
    clientMutationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!user) throw new Error('AUTH_REQUIRED');
    const replay = await replayMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'user.defaultCategory',
    );
    if (replay.found) return replay.result;
    const isStarterDefault = isStarterDefaultCategoryMutationId(
      String(user._id),
      args.clientMutationId,
    );
    const defaultField =
      args.transactionType === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId';
    const currentDefault = user[defaultField];
    if (isStarterDefault && currentDefault !== undefined) {
      const updatedAt = user.updatedAt ?? Date.now();
      await publishMutationResult(
        ctx,
        user._id,
        args.clientMutationId,
        'user.defaultCategory',
        currentDefault,
        'users',
        String(user._id),
        updatedAt,
        { ...user, _id: user._id },
      );
      return currentDefault;
    }
    if (args.categoryId !== null) {
      const category = await ctx.db.get(args.categoryId);
      if (!category || category.ownerId !== user._id) throw new Error('INVALID_CATEGORY');
      if (category.archivedAt !== undefined) {
        if (isStarterDefault) {
          const updatedAt = user.updatedAt ?? Date.now();
          await publishMutationResult(
            ctx,
            user._id,
            args.clientMutationId,
            'user.defaultCategory',
            null,
            'users',
            String(user._id),
            updatedAt,
            { ...user, _id: user._id },
          );
          return null;
        }
        throw new Error('INVALID_CATEGORY');
      }
    }
    const updatedAt = Date.now();
    const patch = {
      [defaultField]: args.categoryId ?? undefined,
      updatedAt,
    };
    await ctx.db.patch(user._id, patch);
    await publishMutationResult(
      ctx,
      user._id,
      args.clientMutationId,
      'user.defaultCategory',
      args.categoryId,
      'users',
      String(user._id),
      updatedAt,
      { ...user, ...patch, _id: user._id },
    );
    return args.categoryId;
  },
});
