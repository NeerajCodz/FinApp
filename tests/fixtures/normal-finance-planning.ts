import type { CategoryBudgetDisplayContext, CategoryBudgetSnapshot } from '../../packages/ui/src/widgets/categories/model';
import type { FinanceRecurringContext, FinanceRecurringSnapshot } from '../../packages/ui/src/widgets/recurring/model';

/** These deliberately separate synthetic contexts are not authorization,
 * real account metadata, observations, provider calls or a data adapter. */
export const planningNow = Date.UTC(2026, 11, 28, 12);
export const planningMonthStart = Date.UTC(2026, 11, 1);
export const planningMonthEnd = Date.UTC(2027, 0, 1);
export const categoryStamp = { scopeKey: 'private-planning-scope', generation: 'private-planning-read-one' } as const;
export const recurringStamp = { scopeKey: 'private-recurring-scope', generation: 'private-recurring-read-one' } as const;
export const categoryName = 'Synthetic identity category';
export const budgetName = 'Synthetic reported budget';
export const recurringName = 'Synthetic recurring rule';
export const budgetLimit = '900719925474099301';

const scope = {
  kind: 'all-accounts', accountLabel: 'Synthetic planning profile',
  month: '2026-12', currency: { kind: 'mixed' },
} as const;
export const planningContext: CategoryBudgetDisplayContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  scope, displayStamp: categoryStamp, scopes: ['categories:read', 'budgets:read'],
};
// Matching opaque source identity is intentional. The views must not join,
// rename, classify, or derive either resource's fields from the other.
export const categoryRow = {
  id: 'PRIVATE_PLANNING_ID', name: categoryName, icon: '☕', monthCurrency: 'USD',
  monthlyLimitMinor: '12345678901234567', limitCurrency: 'USD',
};
export const budgetRow = {
  categoryId: categoryRow.id, name: budgetName, currency: 'INR',
  limitMinor: budgetLimit, spentMinor: '0', remainingMinor: budgetLimit,
  percentUsed: 0, alertPercent: 80, status: 'normal',
  startAt: planningMonthStart, endAt: planningMonthEnd,
};
export function planningPage(resource: 'categories' | 'budgets', rows: readonly unknown[], patch: Partial<CategoryBudgetSnapshot> = {}): CategoryBudgetSnapshot {
  return {
    resource, connection: 'connected', scope, displayStamp: categoryStamp, status: 'ready',
    freshness: { status: 'fresh', asOfMs: planningNow - 10 }, coverage: 'complete', hasMore: false,
    items: rows.map(data => ({ displayStamp: categoryStamp, data })), ...patch,
  };
}
export const categoryPage = planningPage('categories', [categoryRow]);
export const budgetPage = planningPage('budgets', [budgetRow]);

export const recurringContext: FinanceRecurringContext = {
  connection: 'connected', proof: 'verified-provider-account-grant',
  providerSubjectId: 'PRIVATE_RECURRING_SUBJECT', grantReceiptId: 'PRIVATE_RECURRING_RECEIPT',
  checkedAtMs: planningNow - 60, validUntilMs: planningNow + 100,
  scope: { kind: 'all-accounts', accountLabel: 'Synthetic recurring profile' },
  displayStamp: recurringStamp, scopes: ['recurring:read'],
};
export const recurringRow = {
  id: 'PRIVATE_RECURRING_ID', name: recurringName, frequency: 'monthly', interval: 2,
  nextOccurrence: Date.UTC(2027, 0, 1), endDate: Date.UTC(2027, 0, 2), enabled: false, autoCreate: true,
  amountMinor: '87654321098765432', currency: 'PRIVATE_CURRENCY',
};
type RecurringPage = Extract<FinanceRecurringSnapshot, { status: 'ready' | 'partial' }>;
export function recurringObservation(rows: readonly unknown[] = [recurringRow], patch: Partial<RecurringPage> = {}): RecurringPage {
  return {
    source: 'finapp-rest-get-recurring', connection: 'connected', scope: 'all-accounts',
    providerSubjectId: recurringContext.providerSubjectId, grantReceiptId: recurringContext.grantReceiptId,
    displayStamp: recurringStamp, status: 'ready',
    freshness: { status: 'fresh', asOfMs: planningNow - 10, validUntilMs: planningNow + 50 },
    coverage: 'all-returned-pages', hasMore: false,
    rows: rows.map(data => ({ displayStamp: recurringStamp, data })), ...patch,
  };
}
export const recurringPage = recurringObservation();
