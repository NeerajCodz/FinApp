import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';
import { verifiedNormalizedEmail } from '../../convex/lists/access';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());
const modules = import.meta.glob('../../convex/**/*.ts');

describe('verifiedNormalizedEmail helper', () => {
  it('returns undefined for nullish, unverified, or blank emails and normalizes verified emails', () => {
    expect(verifiedNormalizedEmail(null)).toBeUndefined();
    expect(verifiedNormalizedEmail(undefined)).toBeUndefined();
    expect(
      verifiedNormalizedEmail({ email: 'user@example.com', emailVerificationTime: undefined }),
    ).toBeUndefined();
    expect(verifiedNormalizedEmail({ email: '   ', emailVerificationTime: 1 })).toBeUndefined();
    expect(verifiedNormalizedEmail({ email: undefined, emailVerificationTime: 1 })).toBeUndefined();
    expect(
      verifiedNormalizedEmail({ email: '  User@Example.COM  ', emailVerificationTime: 1 }),
    ).toBe('user@example.com');
  });
});

describe('list email-share verification', () => {
  it('denies unverified email accounts access to pending email-only shares and grants access after verification', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = { subject: 'owner-1', email: 'owner@example.com', name: 'Owner' };
    const targetEmail = 'target@example.com';

    await t.run(async (ctx) => {
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        name: ownerIdentity.name,
        username: 'owner_one',
      });
    });

    const asOwner = t.withIdentity(ownerIdentity);
    const listId = await asOwner.mutation(api.lists.mutations.create, {
      name: 'Private List',
      transactionIds: [],
    });

    // Owner shares list by email before recipient signs up (email-only grant, userId: undefined).
    await asOwner.mutation(api.lists.mutations.setMember, {
      listId,
      recipient: targetEmail,
      role: 'owner',
    });

    // Unverified user with matching email (emailVerificationTime: undefined) signs up.
    const attackerIdentity = { subject: 'attacker-1', email: targetEmail, name: 'Attacker' };
    const attackerId = await t.run((ctx) =>
      ctx.db.insert('users', {
        identityId: attackerIdentity.subject,
        email: `  ${targetEmail.toUpperCase()}  `,
        name: attackerIdentity.name,
      }),
    );
    const asAttacker = t.withIdentity(attackerIdentity);

    // Unverified user must be denied across queries, mutations, leave, and trash restore.
    expect(await asAttacker.query(api.lists.queries.mine, {})).toEqual([]);
    expect(await asAttacker.query(api.lists.queries.get, { listId })).toBeNull();
    await expect(
      asAttacker.mutation(api.lists.mutations.update, { listId, name: 'Tampered' }),
    ).rejects.toThrow('LIST_NOT_FOUND_OR_ACCESS_DENIED');
    await expect(asAttacker.mutation(api.lists.mutations.leave, { listId })).rejects.toThrow(
      'LIST_NOT_FOUND_OR_ACCESS_DENIED',
    );

    await asOwner.mutation(api.lists.mutations.remove, { listId });
    await expect(
      asAttacker.mutation(api.trash.restore, { kind: 'list', id: String(listId) }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');

    // Once emailVerificationTime is set, verified recipient gains access as expected.
    await t.run((ctx) => ctx.db.patch(attackerId, { emailVerificationTime: Date.now() }));

    // Verified email owner can restore the trashed list.
    expect(
      await asAttacker.mutation(api.trash.restore, { kind: 'list', id: String(listId) }),
    ).toEqual({ restored: 1 });

    // Verified recipient sees the list in mine, can open it, update it, and leave it.
    const mine = await asAttacker.query(api.lists.queries.mine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: String(listId), role: 'owner', isShared: true });

    const detail = await asAttacker.query(api.lists.queries.get, { listId });
    expect(detail).toMatchObject({ id: String(listId), role: 'owner', name: 'Private List' });

    await asAttacker.mutation(api.lists.mutations.update, { listId, name: 'Verified Update' });
    expect((await asOwner.query(api.lists.queries.get, { listId }))?.name).toBe('Verified Update');

    expect(await asAttacker.mutation(api.lists.mutations.leave, { listId })).toBe(true);
    expect(await asAttacker.query(api.lists.queries.mine, {})).toEqual([]);
    expect(await asAttacker.query(api.lists.queries.get, { listId })).toBeNull();
  });

  it('does not bind userId in setMember when sharing by email to an existing unverified account', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = { subject: 'owner-2', email: 'owner2@example.com', name: 'Owner 2' };
    const unverifiedIdentity = {
      subject: 'unverified-2',
      email: 'pending@example.com',
      name: 'Unverified',
    };
    const verifiedIdentity = {
      subject: 'verified-2',
      email: 'verified@example.com',
      name: 'Verified',
    };

    const { unverifiedId, verifiedId } = await t.run(async (ctx) => {
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        name: ownerIdentity.name,
      });
      const unverifiedId = await ctx.db.insert('users', {
        identityId: unverifiedIdentity.subject,
        email: unverifiedIdentity.email,
        name: unverifiedIdentity.name,
      });
      const verifiedId = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: verifiedIdentity.subject,
        email: verifiedIdentity.email,
        name: verifiedIdentity.name,
      });
      return { unverifiedId, verifiedId };
    });

    const asOwner = t.withIdentity(ownerIdentity);
    const listId = await asOwner.mutation(api.lists.mutations.create, {
      name: 'Team Expenses',
      transactionIds: [],
    });

    await asOwner.mutation(api.lists.mutations.setMember, {
      listId,
      recipient: unverifiedIdentity.email,
      role: 'editor',
      notify: true,
    });
    await asOwner.mutation(api.lists.mutations.setMember, {
      listId,
      recipient: verifiedIdentity.email,
      role: 'editor',
      notify: true,
    });

    const shares = await t.run((ctx) =>
      ctx.db
        .query('transactionListShares')
        .withIndex('by_list', (q) => q.eq('listId', listId))
        .collect(),
    );
    const unverifiedShare = shares.find((share) => share.email === unverifiedIdentity.email);
    const verifiedShare = shares.find((share) => share.email === verifiedIdentity.email);

    expect(unverifiedShare?.userId).toBeUndefined();
    expect(verifiedShare?.userId).toBe(verifiedId);

    // Unverified user has no access and received no share notification.
    const asUnverified = t.withIdentity(unverifiedIdentity);
    const asVerified = t.withIdentity(verifiedIdentity);
    expect(await asUnverified.query(api.lists.queries.mine, {})).toEqual([]);
    expect(await asUnverified.query(api.lists.queries.get, { listId })).toBeNull();
    expect((await asVerified.query(api.lists.queries.get, { listId }))?.role).toBe('editor');

    const notifications = await t.run((ctx) => ctx.db.query('notifications').collect());
    expect(notifications.some((n) => n.recipientId === unverifiedId)).toBe(false);
    expect(notifications.some((n) => n.recipientId === verifiedId)).toBe(true);
  });

  it('ignores blank emails and grants bound to another userId in trash.restore', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = { subject: 'owner-3', email: 'owner3@example.com', name: 'Owner 3' };
    const verifiedOtherIdentity = {
      subject: 'verified-other',
      email: 'shared@example.com',
      name: 'Verified Other',
    };
    const blankEmailIdentity = {
      subject: 'blank-email',
      email: '   ',
      name: 'Blank Email',
    };

    const { listId } = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        name: ownerIdentity.name,
      });
      const boundUserId = await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: 'bound-user',
        email: 'bound@example.com',
        name: 'Bound User',
      });
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: verifiedOtherIdentity.subject,
        email: verifiedOtherIdentity.email,
        name: verifiedOtherIdentity.name,
      });
      await ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: blankEmailIdentity.subject,
        email: '   ',
        name: blankEmailIdentity.name,
      });
      const listId = await ctx.db.insert('transactionLists', {
        ownerId,
        creatorId: ownerId,
        name: 'Bound Grant List',
        shareMode: 'people',
        transactionCount: 0,
        createdAt: 1,
        updatedAt: 1,
      });
      // Grant bound to boundUserId but carrying verifiedOtherIdentity's email.
      await ctx.db.insert('transactionListShares', {
        listId,
        userId: boundUserId,
        email: verifiedOtherIdentity.email,
        role: 'owner',
        createdAt: 1,
      });
      // Grant with blank email should never match a user with blank email.
      await ctx.db.insert('transactionListShares', {
        listId,
        email: '',
        role: 'owner',
        createdAt: 1,
      });
      return { listId };
    });

    const asOwner = t.withIdentity(ownerIdentity);
    const asVerifiedOther = t.withIdentity(verifiedOtherIdentity);
    const asBlankEmail = t.withIdentity(blankEmailIdentity);

    expect(await asVerifiedOther.query(api.lists.queries.get, { listId })).toBeNull();
    expect(await asBlankEmail.query(api.lists.queries.get, { listId })).toBeNull();

    await asOwner.mutation(api.lists.mutations.remove, { listId });

    await expect(
      asVerifiedOther.mutation(api.trash.restore, { kind: 'list', id: String(listId) }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
    await expect(
      asBlankEmail.mutation(api.trash.restore, { kind: 'list', id: String(listId) }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
  });

  it('preserves userId-based grants, intrinsic ownership, and bearer links for unverified users', async () => {
    const t = convexTest(schema, modules);
    const ownerIdentity = { subject: 'owner-4', email: 'unverified-owner@example.com', name: 'O4' };
    const memberIdentity = {
      subject: 'member-4',
      email: 'unverified-member@example.com',
      name: 'M4',
    };
    const linkUserIdentity = {
      subject: 'link-user-4',
      email: 'unverified-link@example.com',
      name: 'L4',
    };

    await t.run(async (ctx) => {
      await ctx.db.insert('users', {
        identityId: ownerIdentity.subject,
        email: ownerIdentity.email,
        name: ownerIdentity.name,
        username: 'unverified_owner',
      });
      await ctx.db.insert('users', {
        identityId: memberIdentity.subject,
        email: memberIdentity.email,
        name: memberIdentity.name,
        username: 'unverified_member',
      });
      await ctx.db.insert('users', {
        identityId: linkUserIdentity.subject,
        email: linkUserIdentity.email,
        name: linkUserIdentity.name,
      });
    });

    const asOwner = t.withIdentity(ownerIdentity);
    const asMember = t.withIdentity(memberIdentity);
    const asLinkUser = t.withIdentity(linkUserIdentity);

    // Intrinsic owner without verified email still manages and restores their own list.
    const listId = await asOwner.mutation(api.lists.mutations.create, {
      name: 'Direct & Link Access',
      transactionIds: [],
    });
    expect(await asOwner.query(api.lists.queries.mine, {})).toHaveLength(1);

    // Username-based share creates a userId-based grant that works without email verification.
    await asOwner.mutation(api.lists.mutations.setMember, {
      listId,
      recipient: '@unverified_member',
      role: 'owner',
    });
    expect((await asMember.query(api.lists.queries.get, { listId }))?.role).toBe('owner');
    expect(await asMember.query(api.lists.queries.mine, {})).toHaveLength(1);

    // Active bearer link still grants access to an unverified user.
    const { token } = await asOwner.mutation(api.lists.mutations.createLink, {
      listId,
      role: 'viewer',
    });
    expect(
      (await asLinkUser.query(api.lists.queries.get, { listId, linkToken: token }))?.role,
    ).toBe('viewer');

    // userId-based owner can restore the trashed list even without verified email.
    await asOwner.mutation(api.lists.mutations.remove, { listId });
    expect(
      await asMember.mutation(api.trash.restore, { kind: 'list', id: String(listId) }),
    ).toEqual({ restored: 1 });

    // userId-based member can leave the list even without verified email.
    expect(await asMember.mutation(api.lists.mutations.leave, { listId })).toBe(true);
    expect(await asMember.query(api.lists.queries.get, { listId })).toBeNull();
  });
});
