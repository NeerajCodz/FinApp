import { describe, expect, it } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.ts');

const userA = { subject: 'storage-owner-a', email: 'a@example.com', name: 'Alice' };
const userB = { subject: 'storage-owner-b', email: 'b@example.com', name: 'Bob' };

async function setup() {
  const t = convexTest(schema, modules);
  const data = await t.run(async (ctx) => {
    const now = Date.now();
    const userAId = await ctx.db.insert('users', {
      identityId: userA.subject,
      email: userA.email,
      emailVerificationTime: 1,
      displayName: userA.name,
      username: 'alice_storage',
    });
    const userBId = await ctx.db.insert('users', {
      identityId: userB.subject,
      email: userB.email,
      emailVerificationTime: 1,
      displayName: userB.name,
      username: 'bob_storage',
    });
    const userAAccountId = await ctx.db.insert('accounts', {
      ownerId: userAId,
      name: 'Alice Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
      createdAt: now,
      updatedAt: now,
    });
    const userBAccountId = await ctx.db.insert('accounts', {
      ownerId: userBId,
      name: 'Bob Bank',
      type: 'bank',
      currency: 'INR',
      openingBalanceMinor: 0n,
      isIncludedInTotal: true,
      createdAt: now,
      updatedAt: now,
    });
    const userATxId = await ctx.db.insert('transactions', {
      ownerId: userAId,
      accountId: userAAccountId,
      type: 'expense',
      amountMinor: 1000n,
      currency: 'INR',
      title: 'Alice Expense',
      occurredAt: now,
      status: 'posted',
      createdAt: now,
      updatedAt: now,
    });
    const userBTxId = await ctx.db.insert('transactions', {
      ownerId: userBId,
      accountId: userBAccountId,
      type: 'expense',
      amountMinor: 2000n,
      currency: 'INR',
      title: 'Bob Expense',
      occurredAt: now,
      status: 'posted',
      createdAt: now,
      updatedAt: now,
    });
    const groupId = await ctx.db.insert('groups', {
      ownerId: userAId,
      name: 'Shared Group',
      currency: 'INR',
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: userAId,
      role: 'owner',
      joinedAt: now,
    });
    await ctx.db.insert('groupMembers', {
      groupId,
      userId: userBId,
      role: 'member',
      joinedAt: now,
    });
    const [userLowId, userHighId] = [userAId, userBId].sort();
    const conversationId = await ctx.db.insert('directConversations', {
      userLowId: userLowId!,
      userHighId: userHighId!,
      createdAt: now,
      updatedAt: now,
    });

    const userBAvatar1 = await ctx.storage.store(
      new Blob([new Uint8Array(32)], { type: 'image/png' }),
    );
    await ctx.db.patch(userBId, { avatarStorageId: String(userBAvatar1) });

    const userBPdfReceipt = await ctx.storage.store(
      new Blob([new Uint8Array(64)], { type: 'application/pdf' }),
    );
    await ctx.db.insert('receipts', {
      transactionId: userBTxId,
      ownerId: userBId,
      storageId: userBPdfReceipt,
      mimeType: 'application/pdf',
      size: 64,
      createdAt: now,
    });

    const userBVoice = await ctx.storage.store(
      new Blob([new Uint8Array(128)], { type: 'audio/webm' }),
    );
    await ctx.db.insert('finaiAttachments', {
      userId: userBId,
      storageId: userBVoice,
      name: 'private.txt',
      mimeType: 'text/plain',
      kind: 'text',
      size: 128,
      createdAt: now,
    });

    return {
      userAId,
      userBId,
      userATxId,
      userBTxId,
      groupId,
      conversationId,
      userBAvatar1,
      userBPdfReceipt,
      userBVoice,
    };
  });
  return { t, ...data };
}

describe('cross-table storage ownership checks', () => {
  it('blocks claiming or deleting another user avatar via setUploadedAvatar', async () => {
    const { t, userBAvatar1 } = await setup();
    await expect(
      t.withIdentity(userA).mutation(api.users.mutations.setUploadedAvatar, {
        storageId: userBAvatar1,
      }),
    ).rejects.toThrow('AVATAR_STORAGE_IN_USE');
    await t.withIdentity(userA).mutation(api.users.mutations.removeUploadedAvatar, {});
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();
  });

  it('blocks attaching another user avatar as a transaction receipt and preserves storage', async () => {
    const { t, userATxId, userBAvatar1 } = await setup();
    await expect(
      t.withIdentity(userA).mutation(api.transactions.attachments.attach, {
        transactionId: userATxId,
        storageId: userBAvatar1,
        mimeType: 'image/png',
        size: 32,
      }),
    ).rejects.toThrow('INSUFFICIENT_PERMISSION');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();
  });

  it('blocks sendBillAttachment from binding or deleting another user PDF receipt', async () => {
    const { t, groupId, userBPdfReceipt, userBAvatar1 } = await setup();
    await expect(
      t.withIdentity(userA).mutation(api.groups.mutations.sendBillAttachment, {
        groupId,
        storageId: userBPdfReceipt,
      }),
    ).rejects.toThrow('BILL_IMAGE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBPdfReceipt))).not.toBeNull();

    await expect(
      t.withIdentity(userA).mutation(api.groups.mutations.sendBillAttachment, {
        groupId,
        storageId: userBAvatar1,
      }),
    ).rejects.toThrow('BILL_IMAGE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();
  });

  it('blocks sendVoiceMessage from binding or deleting another user storage object', async () => {
    const { t, groupId, userBAvatar1, userBVoice } = await setup();
    await expect(
      t.withIdentity(userA).mutation(api.groups.mutations.sendVoiceMessage, {
        groupId,
        storageId: userBAvatar1,
        durationMs: 3000,
      }),
    ).rejects.toThrow('VOICE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();

    await expect(
      t.withIdentity(userA).mutation(api.groups.mutations.sendVoiceMessage, {
        groupId,
        storageId: userBVoice,
        durationMs: 3000,
      }),
    ).rejects.toThrow('VOICE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBVoice))).not.toBeNull();
  });

  it('blocks directMessages sendImage and sendVoice from binding or deleting another user storage object', async () => {
    const { t, conversationId, userBAvatar1, userBPdfReceipt } = await setup();
    const ticket1 = await t
      .withIdentity(userA)
      .mutation(api.directMessages.mutations.createImageUpload, { conversationId });
    await expect(
      t.withIdentity(userA).mutation(api.directMessages.mutations.sendImage, {
        conversationId,
        storageId: userBAvatar1,
        ticket: ticket1.ticket,
      }),
    ).rejects.toThrow('IMAGE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();

    await expect(
      t.withIdentity(userA).mutation(api.directMessages.mutations.sendImage, {
        conversationId,
        storageId: userBPdfReceipt,
        ticket: ticket1.ticket,
      }),
    ).rejects.toThrow('IMAGE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBPdfReceipt))).not.toBeNull();

    await expect(
      t.withIdentity(userA).mutation(api.directMessages.mutations.sendVoice, {
        conversationId,
        storageId: userBAvatar1,
        ticket: ticket1.ticket,
        durationMs: 3000,
      }),
    ).rejects.toThrow('VOICE_ALREADY_ATTACHED');
    expect(await t.run((ctx) => ctx.db.system.get('_storage', userBAvatar1))).not.toBeNull();
  });

  it('preserves self-reassignment in setUploadedAvatar and idempotent retries in attach', async () => {
    const { t, userATxId } = await setup();
    const myAvatar = await t.run((ctx) =>
      ctx.storage.store(new Blob([new Uint8Array(16)], { type: 'image/png' })),
    );
    await t.withIdentity(userA).mutation(api.users.mutations.setUploadedAvatar, {
      storageId: myAvatar,
    });
    // Self-reassignment should succeed and keep the storage object intact.
    await t.withIdentity(userA).mutation(api.users.mutations.setUploadedAvatar, {
      storageId: myAvatar,
    });
    expect(await t.run((ctx) => ctx.db.system.get('_storage', myAvatar))).not.toBeNull();

    const myReceipt = await t.run((ctx) =>
      ctx.storage.store(new Blob([new Uint8Array(16)], { type: 'image/png' })),
    );
    const firstId = await t.withIdentity(userA).mutation(api.transactions.attachments.attach, {
      transactionId: userATxId,
      storageId: myReceipt,
      mimeType: 'image/png',
      size: 16,
    });
    const retryId = await t.withIdentity(userA).mutation(api.transactions.attachments.attach, {
      transactionId: userATxId,
      storageId: myReceipt,
      mimeType: 'image/png',
      size: 16,
    });
    expect(retryId).toBe(firstId);
  });

  it('does not delete shared storage when removing an avatar or receipt still referenced elsewhere', async () => {
    const { t, userAId, userBId, userATxId } = await setup();
    const sharedStorage = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(
        new Blob([new Uint8Array(24)], { type: 'image/png' }),
      );
      await ctx.db.patch(userAId, { avatarStorageId: String(storageId) });
      await ctx.db.patch(userBId, { avatarStorageId: String(storageId) });
      const receiptId = await ctx.db.insert('receipts', {
        transactionId: userATxId,
        ownerId: userAId,
        storageId,
        mimeType: 'image/png',
        size: 24,
        createdAt: Date.now(),
      });
      return { storageId, receiptId };
    });

    await t.withIdentity(userA).mutation(api.users.mutations.removeUploadedAvatar, {});
    expect(
      await t.run((ctx) => ctx.db.system.get('_storage', sharedStorage.storageId)),
    ).not.toBeNull();

    await t.withIdentity(userA).mutation(api.transactions.attachments.remove, {
      id: sharedStorage.receiptId,
    });
    expect(
      await t.run((ctx) => ctx.db.system.get('_storage', sharedStorage.storageId)),
    ).not.toBeNull();
  });

  it('omits raw avatarStorageId from relatedTransactionData people', async () => {
    const { t, userAId, userBId, userATxId, groupId } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.patch(userATxId, { groupId: String(groupId) });
      await ctx.db.insert('expensePayers', {
        transactionId: userATxId,
        userId: userBId,
        amountMinor: 1000n,
      });
      await ctx.db.insert('expenseParticipants', {
        transactionId: userATxId,
        userId: userAId,
        amountMinor: 1000n,
        method: 'equal',
      });
    });

    const bootstrap = await t.withIdentity(userA).query(api.sync.queries.bootstrapTransactions, {
      windowDays: 30,
      paginationOpts: { numItems: 20, cursor: null },
    });
    const bob = bootstrap.related.people.find((person) => person._id === userBId);
    expect(bob).toBeDefined();
    expect(bob?.avatarUrl).toEqual(expect.any(String));
    expect('avatarStorageId' in (bob ?? {})).toBe(false);
  });
});
