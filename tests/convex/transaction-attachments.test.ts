import { afterAll, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import schema from '../../convex/schema';
import { acceptedAttachmentType } from '../../convex/transactions/attachments';

vi.stubEnv('AUTH_RESEND_KEY', 're_test_key');
vi.stubEnv('AUTH_EMAIL_FROM', 'Finapp <mail@example.com>');
afterAll(() => vi.unstubAllEnvs());
const modules = import.meta.glob('../../convex/**/*.ts');

const owner = { subject: 'att-owner', email: 'att-owner@example.com', name: 'Owner' };
const other = { subject: 'att-other', email: 'att-other@example.com', name: 'Other' };

async function setup() {
  const t = convexTest(schema, modules);
  const ids: Record<string, Id<'users'>> = {};
  for (const person of [owner, other])
    ids[person.subject] = await t.run((ctx) =>
      ctx.db.insert('users', {
        emailVerificationTime: 1,
        identityId: person.subject,
        email: person.email,
        name: person.name,
        username: person.subject.replace('-', '_'),
      }),
    );
  const accountId = await t.withIdentity(owner).mutation(api.accounts.mutations.create, {
    name: 'Bank',
    type: 'bank',
    currency: 'INR',
    openingBalanceMinor: 0n,
    isIncludedInTotal: true,
  });
  const transactionId = await t.run((ctx) =>
    ctx.db.insert('transactions', {
      ownerId: ids[owner.subject]!,
      accountId,
      type: 'expense',
      amountMinor: 1000n,
      currency: 'INR',
      title: 'Lunch',
      occurredAt: 1,
      status: 'posted',
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  const store = (type: string, bytes = 16) =>
    t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)], { type })));
  return { t, transactionId, store };
}

describe('transaction attachments', () => {
  it('accepts images and PDFs only', () => {
    expect(acceptedAttachmentType('image/jpg')).toBe('image/jpeg');
    expect(acceptedAttachmentType('application/pdf; charset=binary')).toBe('application/pdf');
    expect(acceptedAttachmentType('text/plain')).toBeNull();
  });

  it('attaches idempotently, lists and removes for the owner only', async () => {
    const { t, transactionId, store } = await setup();
    const storageId = await store('image/png');
    const args = { transactionId, storageId, mimeType: 'image/png', size: 16 };
    const first = await t.withIdentity(owner).mutation(api.transactions.attachments.attach, args);
    const again = await t.withIdentity(owner).mutation(api.transactions.attachments.attach, args);
    expect(again).toBe(first);
    const listed = await t
      .withIdentity(owner)
      .query(api.transactions.attachments.list, { transactionId });
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: first, mimeType: 'image/png', size: 16 });
    expect(
      await t.withIdentity(other).query(api.transactions.attachments.list, { transactionId }),
    ).toEqual([]);
    await expect(
      t.withIdentity(other).mutation(api.transactions.attachments.remove, { id: first }),
    ).rejects.toThrow(/INSUFFICIENT_PERMISSION/);
    await t.withIdentity(owner).mutation(api.transactions.attachments.remove, { id: first });
    expect(
      await t.withIdentity(owner).query(api.transactions.attachments.list, { transactionId }),
    ).toEqual([]);
  });

  it('rejects other users and unsupported files', async () => {
    const { t, transactionId, store } = await setup();
    const image = await store('image/png');
    await expect(
      t.withIdentity(other).mutation(api.transactions.attachments.attach, {
        transactionId,
        storageId: image,
        mimeType: 'image/png',
        size: 16,
      }),
    ).rejects.toThrow(/INSUFFICIENT_PERMISSION/);
    const text = await store('text/plain');
    await expect(
      t.withIdentity(owner).mutation(api.transactions.attachments.attach, {
        transactionId,
        storageId: text,
        mimeType: 'text/plain',
        size: 16,
      }),
    ).rejects.toThrow(/UNSUPPORTED_FILE_TYPE/);
  });
});
