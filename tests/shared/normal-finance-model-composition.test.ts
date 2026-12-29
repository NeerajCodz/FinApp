import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aggregateAnalytics, getAnalyticsRange } from '@convex/analytics/domain';
import {
  buildGoalWidgetModel,
  type GoalWidgetContext,
  type GoalWidgetSnapshot,
} from '../../packages/ui/src/widgets/goals/model';
import {
  buildFinanceListModel,
  type FinanceListContext,
  type ListDirectorySnapshot,
} from '../../packages/ui/src/widgets/lists/model';
import {
  buildFinanceAnalyticsModel,
  type FinanceAnalyticsContext,
  type FinanceAnalyticsControls,
  type FinanceAnalyticsSnapshot,
} from '../../packages/ui/src/widgets/analytics/model';
import {
  buildReceiptMetadataModel,
  type ReceiptMetadataContext,
  type ReceiptMetadataSnapshot,
} from '../../packages/ui/src/widgets/receipt-metadata/model';
import {
  buildPersonalItemModel,
  type PersonalItemContext,
  type PersonalItemSnapshot,
} from '../../packages/ui/src/widgets/personal-itemization/model';

const now = Date.UTC(2027, 0, 7, 12);
const day = 86_400_000;
const exactMinor = 9_007_199_254_740_993n;
// Independent synthetic scope/selection stamps, not a shared authority issuer.
// Even equal generation strings or actor identifiers do not corroborate a different resource.
const goalStamp = { scopeKey: 'synthetic-goal-view', generation: 'read-one' };
const listStamp = { scopeKey: 'synthetic-list-view', generation: 'read-one' };
const analyticsStamp = { scopeKey: 'synthetic-analytics-view', generation: 'read-one' };
const receiptStamp = { scopeKey: 'synthetic-receipt-view', generation: 'read-one' };
const itemStamp = { scopeKey: 'synthetic-item-view', generation: 'read-one' };
const actor = 'synthetic-provider-actor';
const grantReceipt = 'synthetic-grant-receipt';
const fresh = { status: 'fresh', asOfMs: now - 5, validUntilMs: now + 30 } as const;

const goalContext: GoalWidgetContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  displayStamp: goalStamp, scopes: ['goals:read'],
  scope: {
    kind: 'all-accounts', accountLabel: 'Synthetic FinApp', currency: { kind: 'mixed' },
    contributionWindow: { startAt: now - 10 * day, endAt: now - day },
  },
};
const goalObservation: GoalWidgetSnapshot = {
  resource: 'goals', connection: 'connected', scope: goalContext.scope, displayStamp: goalStamp,
  status: 'ready', freshness: fresh, coverage: 'complete', hasMore: false,
  items: [{
    displayStamp: goalStamp,
    data: { id: 'synthetic-goal', name: 'Example goal', currency: 'INR', targetAmountMinor: exactMinor.toString() },
  }],
};

const listContext: FinanceListContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: actor, displayStamp: listStamp, scopes: ['lists:read'], access: null,
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic FinApp', directory: 'active', listId: null },
};
const listObservation: ListDirectorySnapshot = {
  resource: 'lists', connection: 'connected', scope: listContext.scope, displayStamp: listStamp,
  directory: 'active', status: 'ready', freshness: fresh, coverage: 'complete', hasMore: false,
  rows: [{
    displayStamp: listStamp,
    data: { id: 'synthetic-list', name: 'Example list', role: 'owner', updatedAt: now - 100,
      transactionCount: 0, isShared: false },
  }],
};

const analyticsContext: FinanceAnalyticsContext = {
  connection: 'connected', proof: 'verified-provider-account-grant', displayStamp: analyticsStamp,
  providerSubjectId: actor, grantReceiptId: grantReceipt, checkedAtMs: now - 50, validUntilMs: now + 100,
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic FinApp' },
  scopes: ['analytics:read', 'profile:read'],
  profileSettings: {
    source: 'finapp-rest-get-me', providerSubjectId: actor, grantReceiptId: grantReceipt,
    displayStamp: analyticsStamp, receiptId: 'synthetic-settings-receipt',
    checkedAtMs: now - 20, validUntilMs: now + 80, currency: 'USD', timeZone: 'UTC',
  },
};
const request = { period: 'week' as const, ...getAnalyticsRange('week', now, 'UTC') };
const analyticsControls: FinanceAnalyticsControls = {
  selection: { ...request, currency: 'USD', timeZone: 'UTC' }, breakdown: null,
};
// Borrow only the actual domain boundary geometry; all financial fields are
// explicitly synthetic reported response values, not default helper amounts.
const geometry = aggregateAnalytics([], [], 'USD', 'week', request.startAt, request.endAt, 'UTC').buckets;
const analyticsObservation: FinanceAnalyticsSnapshot = {
  source: 'finapp-rest-get-analytics-summary', connection: 'connected', scope: 'all-accounts',
  providerSubjectId: actor, grantReceiptId: grantReceipt, settingsReceiptId: analyticsContext.profileSettings.receiptId,
  displayStamp: analyticsStamp, request, status: 'ready', coverage: 'whole-summary-response', freshness: fresh,
  data: {
    currency: 'USD', spentMinor: '17', incomeMinor: '20', previousSpentMinor: '-3',
    buckets: geometry.map((bucket, index) => ({
      startAt: bucket.startAt, endAt: bucket.endAt, label: bucket.label,
      amountMinor: index === 0 ? '17' : '0', incomeMinor: index === 0 ? '20' : '0',
    })),
  },
};

const target = { kind: 'personal-transaction', transactionId: 'synthetic-transaction' } as const;
const receiptContext: ReceiptMetadataContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: actor, grantReceiptId: grantReceipt, displayStamp: receiptStamp,
  checkedAtMs: now - 50, validUntilMs: now + 100, scopes: ['transactions:read', 'receipts:read'],
  scope: { kind: 'all-accounts' }, target,
  targetAccess: {
    proof: 'verified-current-owner-visible-personal-transaction',
    actorId: actor, receiptId: 'synthetic-target-receipt', grantReceiptId: grantReceipt,
    displayStamp: receiptStamp, target, checkedAtMs: now - 20, validUntilMs: now + 80,
    receiptEligibility: 'verified-current-nondeleted-receipt-route-target', deleted: false,
  },
};
const receiptObservation: ReceiptMetadataSnapshot = {
  source: 'finapp-rest-transaction-receipts', connection: 'connected', scope: 'all-accounts',
  actorId: actor, grantReceiptId: grantReceipt, accessReceiptId: 'synthetic-target-receipt',
  displayStamp: receiptStamp, target, status: 'ready', freshness: fresh, coverage: 'whole-returned-array',
  rows: [{
    displayStamp: receiptStamp,
    data: { id: 'synthetic-metadata-row', mimeType: 'image/png', size: 1200, createdAt: now - 100 },
  }],
};

const selection = { transactionId: target.transactionId, accountId: 'synthetic-account', currency: 'INR' };
const itemContext: PersonalItemContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: actor, grantReceiptId: grantReceipt, displayStamp: itemStamp,
  checkedAtMs: now - 40, validUntilMs: now + 100, scopes: ['transactions:read'],
  scope: { kind: 'all-accounts' }, selection,
};
const itemObservation: PersonalItemSnapshot = {
  source: 'finapp-rest-get-personal-transaction', connection: 'connected', scope: 'all-accounts',
  providerSubjectId: actor, grantReceiptId: grantReceipt, displayStamp: itemStamp,
  requestTransactionId: selection.transactionId, status: 'ready', freshness: fresh, coverage: 'whole-detail-response',
  data: {
    id: selection.transactionId, accountId: selection.accountId, currency: selection.currency,
    createdById: actor, group: null, deleted: false, type: 'refund', status: 'voided',
    amountMinor: exactMinor.toString(),
    items: [{ id: 'synthetic-line', title: 'Example line', amountMinor: exactMinor.toString() }],
  },
};

function observeBody<T extends object>(value: T, key: string, touched: string[]): T {
  return new Proxy(value, {
    getOwnPropertyDescriptor(targetObject, field) {
      if (field === key) touched.push(key);
      return Reflect.getOwnPropertyDescriptor(targetObject, field);
    },
  });
}

describe('composed normal finance model source leaves', () => {
  it('retains separately eligible normal response semantics in the same source consumer', () => {
    const goals = buildGoalWidgetModel(goalContext, goalObservation, null, null, now);
    const lists = buildFinanceListModel(listContext, listObservation, null, now);
    const analytics = buildFinanceAnalyticsModel(analyticsContext, analyticsObservation, analyticsControls, now);
    const receipts = buildReceiptMetadataModel(receiptContext, receiptObservation, now);
    const items = buildPersonalItemModel(itemContext, itemObservation, now);

    expect(goals.goals.status).toBe('ready');
    expect(goals.goals.rows[0].targetAmountMinor).toBe(exactMinor);
    expect(goals.goals.rows[0].savedAmountMinor).toBeNull();
    expect(goals.listedContributionSubtotals[0].listedAmountMinor).toBeNull();
    expect(lists.directory.status).toBe('ready');
    expect(lists.directory.rows[0].reportedLinkedCount).toBe(0);
    expect(lists.visibleItems.status).toBe('unavailable');
    expect(lists.analytics).toBeNull();
    expect(analytics.summary.status).toBe('ready');
    expect(analytics.summary.data?.netSpent).toEqual({ status: 'reported', minor: 17n });
    expect(analytics.summary.data?.incomeLessNetSpent).toEqual({ status: 'reported', minor: 3n });
    expect(receipts.status).toBe('ready');
    expect(receipts.rows[0].mimeType).toBe('image/png');
    expect(receipts.underlyingAttachmentCount).toBeNull();
    expect(receipts.contentAvailability).toBe('not-assessed');
    expect(items.status).toBe('ready');
    expect(items.reconciledLineTotalMinor).toBe(exactMinor);
    expect(items.transaction?.postingStatus).toBe('voided');
  });

  it('does not let independently granted goals read permit any other resource body', () => {
    const touched: string[] = [];
    const onlyGoals = ['goals:read'];
    expect(buildGoalWidgetModel(goalContext, goalObservation, null, null, now).goals.status).toBe('ready');
    const lists = buildFinanceListModel({ ...listContext, scopes: onlyGoals },
      observeBody(listObservation, 'rows', touched), null, now);
    const analytics = buildFinanceAnalyticsModel({ ...analyticsContext, scopes: onlyGoals },
      observeBody(analyticsObservation, 'data', touched), analyticsControls, now);
    const receipts = buildReceiptMetadataModel({ ...receiptContext, scopes: onlyGoals },
      observeBody(receiptObservation, 'rows', touched), now);
    const items = buildPersonalItemModel({ ...itemContext, scopes: onlyGoals },
      observeBody(itemObservation, 'data', touched), now);

    expect(lists.directory.status).toBe('unavailable');
    expect(lists.directory.rows).toEqual([]);
    expect(analytics.summary.data).toBeNull();
    expect(receipts.rows).toEqual([]);
    expect(items.rows).toEqual([]);
    expect(items.reconciledLineTotalMinor).toBeNull();
    expect(touched).toEqual([]);
  });

  it('rejects current-looking generation strings from the wrong independent resource stamp before body inspection', () => {
    const touched: string[] = [];
    const goals = buildGoalWidgetModel(goalContext,
      observeBody({ ...goalObservation, displayStamp: listStamp }, 'items', touched), null, null, now);
    const lists = buildFinanceListModel(listContext,
      observeBody({ ...listObservation, displayStamp: goalStamp }, 'rows', touched), null, now);
    const analytics = buildFinanceAnalyticsModel(analyticsContext,
      observeBody({ ...analyticsObservation, displayStamp: listStamp }, 'data', touched), analyticsControls, now);
    const receipts = buildReceiptMetadataModel(receiptContext,
      observeBody({ ...receiptObservation, displayStamp: itemStamp }, 'rows', touched), now);
    const items = buildPersonalItemModel(itemContext,
      observeBody({ ...itemObservation, displayStamp: receiptStamp }, 'data', touched), now);

    expect(goals.goals.reason).toBe('scope-mismatch');
    expect(lists.directory.reason).toBe('scope-mismatch');
    expect(analytics.summary.reason).toBe('scope-mismatch');
    expect(receipts.reason).toBe('scope-mismatch');
    expect(items.reason).toBe('scope-or-route-mismatch');
    expect(touched).toEqual([]);
  });

  it('keeps stale and unknown observations independently unavailable rather than promoting them to zero or empty', () => {
    for (const freshness of [{ status: 'stale' }, { status: 'unknown' }]) {
      const goals = buildGoalWidgetModel(goalContext, { ...goalObservation, freshness }, null, null, now);
      const lists = buildFinanceListModel(listContext, { ...listObservation, freshness }, null, now);
      const analytics = buildFinanceAnalyticsModel(analyticsContext,
        { ...analyticsObservation, freshness }, analyticsControls, now);
      const receipts = buildReceiptMetadataModel(receiptContext, { ...receiptObservation, freshness }, now);
      const items = buildPersonalItemModel(itemContext, { ...itemObservation, freshness }, now);
      expect(goals.goals.status).toBe('unavailable');
      expect(goals.goals.rows).toEqual([]);
      expect(goals.listedContributionSubtotals).toEqual([]);
      expect(lists.directory.status).toBe('unavailable');
      expect(lists.directory.rows).toEqual([]);
      expect(analytics.summary.status).toBe('unavailable');
      expect(analytics.summary.data).toBeNull();
      expect(receipts.status).toBe('unavailable');
      expect(receipts.rows).toEqual([]);
      expect(receipts.underlyingAttachmentCount).toBeNull();
      expect(items.status).toBe('unavailable');
      expect(items.rows).toEqual([]);
      expect(items.reconciledLineTotalMinor).toBeNull();
    }
  });

  it('does not let an otherwise current personal item observation stand in for independent receipt eligibility', () => {
    const touched: string[] = [];
    const items = buildPersonalItemModel(itemContext, itemObservation, now);
    expect(items.status).toBe('ready');
    expect(items.reconciledLineTotalMinor).toBe(exactMinor);
    for (const targetAccess of [null, itemContext]) {
      const receipts = buildReceiptMetadataModel({ ...receiptContext, targetAccess },
        observeBody(receiptObservation, 'rows', touched), now);
      expect(receipts.status).toBe('unavailable');
      expect(receipts.reason).toBe('current-target-access-not-verified');
      expect(receipts.rows).toEqual([]);
      expect(receipts.contentAvailability).toBe('not-assessed');
    }
    expect(touched).toEqual([]);
  });

  it('does not promote selected-account context into broader model visibility', () => {
    const touched: string[] = [];
    const goalSelected = { ...goalContext, scope: {
      ...goalContext.scope, kind: 'selected-account', accountId: selection.accountId,
      currency: { kind: 'single', code: 'INR' },
    } };
    const listSelected = { ...listContext, scope: {
      ...listContext.scope, kind: 'selected-account', accountId: selection.accountId,
    } };
    const analyticsSelected = { ...analyticsContext, scope: {
      kind: 'selected-account', accountIds: [selection.accountId], accountLabel: 'Synthetic FinApp',
    } };
    const receiptSelected = { ...receiptContext, scope: { kind: 'selected-account', accountIds: [selection.accountId] } };
    const itemSelected = { ...itemContext, scope: { kind: 'selected-account', accountIds: [selection.accountId] } };
    const goals = buildGoalWidgetModel(goalSelected, observeBody(goalObservation, 'items', touched), null, null, now);
    const lists = buildFinanceListModel(listSelected, observeBody(listObservation, 'rows', touched), null, now);
    const analytics = buildFinanceAnalyticsModel(analyticsSelected,
      observeBody(analyticsObservation, 'data', touched), analyticsControls, now);
    const receipts = buildReceiptMetadataModel(receiptSelected, observeBody(receiptObservation, 'rows', touched), now);
    const items = buildPersonalItemModel(itemSelected, observeBody(itemObservation, 'data', touched), now);

    expect(goals.goals.reason).toBe('selected-account-goal-resource-not-supported');
    expect(lists.directory.reason).toBe('selected-account-list-resource-not-supported');
    expect(analytics.summary.reason).toBe('selected-account-analytics-not-supported');
    expect(receipts.reason).toBe('selected-account-receipts-not-supported');
    expect(items.reason).toBe('selected-account-itemization-not-supported');
    expect(touched).toEqual([]);
  });

  it('declares direct model source leaves and only the reviewed goal target presenter alongside previous normal widget exports', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../packages/ui/package.json', import.meta.url), 'utf8')) as {
      exports: Record<string, unknown>;
    };
    for (const domain of ['goals', 'lists', 'analytics', 'receipt-metadata', 'personal-itemization']) {
      expect(manifest.exports['./widgets/' + domain + '/model']).toBe('./src/widgets/' + domain + '/model.ts');
      if (domain === 'goals') {
        expect(manifest.exports['./widgets/goals/web']).toBe('./src/widgets/goals/web/GoalTargetDirectory.tsx');
      } else {
        expect(Object.prototype.hasOwnProperty.call(manifest.exports, './widgets/' + domain + '/web')).toBe(false);
      }
    }
    for (const [key, value] of Object.entries({
      './widgets/catalog': './src/widgets/catalog.ts',
      './widgets/web': './src/widgets/web/index.ts',
      './widgets/transactions/model': './src/widgets/transactions/model.ts',
      './widgets/groups/model': './src/widgets/groups/model.ts',
      './widgets/groups/expenses/web': './src/widgets/groups/web/GroupExpenseDirectory.tsx',
      './widgets/recurring/model': './src/widgets/recurring/model.ts',
      './widgets/recurring/web': './src/widgets/recurring/web/RecurringScheduleDirectory.tsx',
      './widgets/categories/model': './src/widgets/categories/model.ts',
      './widgets/categories/web': './src/widgets/categories/web/CategoryDirectory.tsx',
      './widgets/budgets/web': './src/widgets/budgets/web/BudgetUsageDirectory.tsx',
    })) expect(manifest.exports[key]).toBe(value);
  });
});
