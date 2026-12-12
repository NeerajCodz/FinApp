import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.ts');

async function seedInvitationFixture() {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('users', {
      email: 'owner@example.com',
      emailVerificationTime: now,
      username: 'group_owner',
      phone: '+15550100001',
      phoneVerificationTime: now,
    });
    const victimId = await ctx.db.insert('users', {
      email: 'victim@example.com',
      emailVerificationTime: now,
      username: 'victim_user',
      phone: '+15550100123',
      phoneVerificationTime: now,
    });
    const uninvitedId = await ctx.db.insert('users', {
      email: 'uninvited@example.com',
      emailVerificationTime: now,
      username: 'uninvited_user',
    });
    const groupId = await ctx.db.insert('groups', {
      ownerId,
      name: 'Private Group',
      currency: 'USD',
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: ownerId,
      role: 'owner',
      joinedAt: now,
    });
    return { ownerId, victimId, uninvitedId, groupId };
  });

  const asOwner = t.withIdentity({ subject: `${ids.ownerId}|session`, email: 'owner@example.com' });
  const asVictim = t.withIdentity({
    subject: `${ids.victimId}|session`,
    email: 'victim@example.com',
  });
  const asUninvited = t.withIdentity({
    subject: `${ids.uninvitedId}|session`,
    email: 'uninvited@example.com',
  });

  return { t, ids, asOwner, asVictim, asUninvited };
}

describe('group invitation recipient verification', () => {
  it('blocks an uninvited user with an unverified phone from seeing or accepting a username invite', async () => {
    const { t, ids, asOwner, asVictim, asUninvited } = await seedInvitationFixture();

    await asOwner.mutation(api.groups.mutations.addMember, {
      groupId: ids.groupId,
      username: 'victim_user',
    });

    const invites = await t.run((ctx) => ctx.db.query('groupInvites').collect());
    expect(invites).toHaveLength(1);
    expect(invites[0]!.inviteeUserId).toBe(ids.victimId);
    expect(invites[0]!.inviteePhone).toBeUndefined();

    await asUninvited.mutation(api.users.mutations.update, {
      phone: '+15550100123',
    });

    const incoming = await asUninvited.query(api.groups.queries.incomingInvitations, {});
    expect(incoming.map((item) => item.groupId)).not.toContain(ids.groupId);

    await expect(
      asUninvited.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: invites[0]!._id,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');

    const victimIncoming = await asVictim.query(api.groups.queries.incomingInvitations, {});
    expect(victimIncoming).toHaveLength(1);
    expect(
      await asVictim.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: invites[0]!._id,
        response: 'accept',
      }),
    ).toBe(ids.groupId);
  });

  it('does not copy target phone onto username invitations created via groups.mutations.create', async () => {
    const { t, ids, asOwner, asUninvited } = await seedInvitationFixture();

    const createdGroupId = await asOwner.mutation(api.groups.mutations.create, {
      name: 'Created Group',
      currency: 'USD',
      memberUsernames: ['victim_user'],
    });

    const invites = await t.run((ctx) =>
      ctx.db
        .query('groupInvites')
        .withIndex('by_group', (index) => index.eq('groupId', createdGroupId))
        .collect(),
    );
    expect(invites).toHaveLength(1);
    expect(invites[0]!.inviteeUserId).toBe(ids.victimId);
    expect(invites[0]!.inviteePhone).toBeUndefined();

    await asUninvited.mutation(api.users.mutations.update, {
      phone: '+15550100123',
    });
    expect(await asUninvited.query(api.groups.queries.incomingInvitations, {})).toEqual([]);
    await expect(
      asUninvited.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: invites[0]!._id,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');
  });

  it('enforces bound inviteeUserId on legacy invites even when inviteePhone is populated and verified', async () => {
    const { t, ids, asVictim, asUninvited } = await seedInvitationFixture();

    const legacyInviteId = await t.run(async (ctx) => {
      await ctx.db.patch(ids.uninvitedId, {
        phone: '+15550100123',
        phoneVerificationTime: Date.now(),
      });
      return ctx.db.insert('groupInvites', {
        groupId: ids.groupId,
        inviterId: ids.ownerId,
        inviteeEmail: 'victim@example.com',
        inviteeUsername: 'victim_user',
        inviteePhone: '+15550100123',
        inviteeUserId: ids.victimId,
        status: 'pending',
        createdAt: Date.now(),
      });
    });

    expect(await asUninvited.query(api.groups.queries.incomingInvitations, {})).toEqual([]);
    await expect(
      asUninvited.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: legacyInviteId,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');

    expect(
      await asVictim.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: legacyInviteId,
        response: 'accept',
      }),
    ).toBe(ids.groupId);
  });

  it('requires a verified phone to view or accept a phone-based invitation', async () => {
    const { t, asOwner, asUninvited } = await seedInvitationFixture();
    const targetPhone = '+15550100999';

    // Attacker claims the phone unverified before the group is created.
    await asUninvited.mutation(api.users.mutations.update, {
      phone: targetPhone,
    });

    const phoneGroupId = await asOwner.mutation(api.groups.mutations.create, {
      name: 'Phone Invite Group',
      currency: 'USD',
      memberUsernames: [],
      memberPhones: [targetPhone],
    });

    const invites = await t.run((ctx) =>
      ctx.db
        .query('groupInvites')
        .withIndex('by_group', (index) => index.eq('groupId', phoneGroupId))
        .collect(),
    );
    expect(invites).toHaveLength(1);
    expect(invites[0]!.inviteeUserId).toBeUndefined();
    expect(invites[0]!.inviteePhone).toBe(targetPhone);

    // Unverified phone user cannot see or accept the invitation.
    expect(await asUninvited.query(api.groups.queries.incomingInvitations, {})).toEqual([]);
    await expect(
      asUninvited.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: invites[0]!._id,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');

    // A user with a verified phone matching the invitation can see and accept it.
    const verifiedRecipientId = await t.run((ctx) =>
      ctx.db.insert('users', {
        email: 'verified-phone@example.com',
        emailVerificationTime: Date.now(),
        username: 'verified_phone_user',
        phone: targetPhone,
        phoneVerificationTime: Date.now(),
      }),
    );
    const asVerifiedRecipient = t.withIdentity({
      subject: `${verifiedRecipientId}|session`,
      email: 'verified-phone@example.com',
    });

    const incoming = await asVerifiedRecipient.query(api.groups.queries.incomingInvitations, {});
    expect(incoming).toMatchObject([{ groupId: phoneGroupId, groupName: 'Phone Invite Group' }]);
    expect(
      await asVerifiedRecipient.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: invites[0]!._id,
        response: 'accept',
      }),
    ).toBe(phoneGroupId);
  });

  it('requires a verified non-empty email for unbound email invitations', async () => {
    const { t, ids } = await seedInvitationFixture();

    const { emailInviteId, emptyEmailInviteId, unverifiedEmailUserId, emptyEmailUserId } =
      await t.run(async (ctx) => {
        const emailInviteId = await ctx.db.insert('groupInvites', {
          groupId: ids.groupId,
          inviterId: ids.ownerId,
          inviteeEmail: 'guest@example.com',
          status: 'pending',
          createdAt: Date.now(),
        });
        const emptyEmailInviteId = await ctx.db.insert('groupInvites', {
          groupId: ids.groupId,
          inviterId: ids.ownerId,
          inviteeEmail: '',
          inviteePhone: '+15550100888',
          status: 'pending',
          createdAt: Date.now(),
        });
        const unverifiedEmailUserId = await ctx.db.insert('users', {
          email: 'guest@example.com',
          username: 'unverified_guest',
        });
        const emptyEmailUserId = await ctx.db.insert('users', {
          email: '   ',
          emailVerificationTime: Date.now(),
          username: 'empty_email_user',
        });
        return { emailInviteId, emptyEmailInviteId, unverifiedEmailUserId, emptyEmailUserId };
      });

    const asUnverifiedEmail = t.withIdentity({
      subject: `${unverifiedEmailUserId}|session`,
      email: 'guest@example.com',
    });
    const asEmptyEmail = t.withIdentity({
      subject: `${emptyEmailUserId}|session`,
      email: '   ',
    });

    expect(await asUnverifiedEmail.query(api.groups.queries.incomingInvitations, {})).toEqual([]);
    await expect(
      asUnverifiedEmail.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: emailInviteId,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');

    expect(await asEmptyEmail.query(api.groups.queries.incomingInvitations, {})).toEqual([]);
    await expect(
      asEmptyEmail.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: emptyEmailInviteId,
        response: 'accept',
      }),
    ).rejects.toThrow('INVITATION_NOT_FOUND');

    // Once the guest's email is verified, they can view and accept the email invitation.
    await t.run((ctx) =>
      ctx.db.patch(unverifiedEmailUserId, { emailVerificationTime: Date.now() }),
    );
    const verifiedIncoming = await asUnverifiedEmail.query(
      api.groups.queries.incomingInvitations,
      {},
    );
    expect(verifiedIncoming).toMatchObject([{ id: emailInviteId, groupId: ids.groupId }]);
    expect(
      await asUnverifiedEmail.mutation(api.groups.mutations.respondToInvitation, {
        inviteId: emailInviteId,
        response: 'accept',
      }),
    ).toBe(ids.groupId);
  });
});
