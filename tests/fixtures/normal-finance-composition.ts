import type {
  TransactionWidgetDisplayContext, TransactionWidgetSnapshot,
} from '../../packages/ui/src/widgets/transactions/model';
import type { GroupWidgetContext, GroupWidgetSnapshot } from '../../packages/ui/src/widgets/groups/model';

/** Separate, wholly synthetic presentation inputs. These are not grants,
 * provider observations, a broker or a shared authority between views. */
export const nowMs = 1_800_000_000_000;
export const amountMinor = '900719925474099301';
export const transactionTitle = 'Synthetic personal expense';
export const groupTitle = 'Synthetic shared expense';
export const txnStamp = { scopeKey: 'private-personal-scope', generation: 'private-personal-read-one' } as const;
export const groupStamp = { scopeKey: 'private-group-scope', generation: 'private-group-read-one' } as const;

export const transactionContext: TransactionWidgetDisplayContext = {
  scope: {
    kind: 'selected-account', accountId: 'PRIVATE_ACCOUNT_ID',
    accountLabel: 'Synthetic account', periodLabel: 'Selected period',
    currency: { kind: 'single', code: 'INR' },
  },
  displayStamp: txnStamp,
};
export const transactionPage: TransactionWidgetSnapshot = {
  connection: 'connected', status: 'ready', scope: transactionContext.scope,
  displayStamp: txnStamp, freshness: { status: 'fresh' }, hasMore: false,
  items: [{
    id: 'PRIVATE_PERSONAL_EXPENSE_ID', accountId: 'PRIVATE_ACCOUNT_ID', displayStamp: txnStamp,
    title: transactionTitle, type: 'expense', amountMinor, currency: 'INR',
    accountLabel: 'Synthetic account', categoryLabel: 'Synthetic category', dateLabel: 'Fixture date',
  }],
};

const window = { startAt: nowMs - 86_400_000, endAt: nowMs };
const group = { groupId: 'PRIVATE_GROUP_ID', currency: 'INR', window };
export const groupContext: GroupWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: 'PRIVATE_VIEWER_ID', scope: { kind: 'all-accounts', accountLabel: 'Synthetic account', group },
  displayStamp: groupStamp, scopes: ['groups:read', 'splits:read'],
  membership: {
    proof: 'verified-current-active-group-membership', displayStamp: groupStamp,
    groupId: group.groupId, viewerUserId: 'PRIVATE_VIEWER_ID', role: 'member', currency: 'INR',
    checkedAtMs: nowMs - 50, validUntilMs: nowMs + 100,
  },
};
export const groupExpense = {
  id: 'PRIVATE_GROUP_EXPENSE_ID', title: groupTitle, type: 'expense', amountMinor,
  currency: 'INR', occurredAt: window.startAt, createdById: 'PRIVATE_CREATOR_ID', version: 3,
};
export const groupPage: GroupWidgetSnapshot = {
  resource: 'group-expenses', connection: 'connected', scope: groupContext.scope, displayStamp: groupStamp,
  groupId: group.groupId, window, status: 'ready', freshness: { status: 'fresh', asOfMs: nowMs - 10 },
  coverage: 'complete', hasMore: false, items: [{ displayStamp: groupStamp, data: groupExpense }],
};
export const roster: GroupWidgetSnapshot = {
  resource: 'group-members', connection: 'connected', scope: groupContext.scope, displayStamp: groupStamp,
  groupId: group.groupId, status: 'ready', freshness: { status: 'fresh', asOfMs: nowMs - 10 },
  coverage: 'complete', hasMore: false,
  items: [{ displayStamp: groupStamp, data: { id: 'PRIVATE_VIEWER_ID', displayName: 'Synthetic viewer', role: 'member', joinedAt: 0 } }],
};
export const contradictoryRoster: GroupWidgetSnapshot = {
  ...roster, items: [{ displayStamp: groupStamp, data: {
    id: 'PRIVATE_OTHER_MEMBER_ID', displayName: 'Synthetic other member', role: 'owner', joinedAt: 0,
  } }],
};
