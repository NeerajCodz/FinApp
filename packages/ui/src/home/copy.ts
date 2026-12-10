/**
 * Every visible string on the Home dashboard, shared by the web and native renderers so the
 * two read identically. Change copy here, never inline in a platform component.
 */
export const homeCopy = {
  header: {
    eyebrow: 'PERSONAL FINANCE',
    title: 'Home',
    subtitle: 'Your money, clearly in view.',
    allAccounts: 'All accounts',
    accountFilterLabel: 'Filter by account',
    searchLabel: 'Search transactions',
    searchPlaceholder: 'Search',
    syncLabel: 'Open sync status',
  },
  metrics: {
    label: 'Financial overview',
    balance: { label: 'Total balance', note: 'Across selected accounts' },
    spent: { short: 'Spent', label: 'Spent this period', note: 'Posted expenses minus refunds' },
    income: { short: 'Income', label: 'Income this period', note: 'Posted income' },
    net: { short: 'Net', label: 'Net cash flow', note: 'Income minus spending' },
    bills: {
      label: 'Upcoming bills',
      note: (count: number) => `${count} due in the next 30 days`,
    },
  },
  cashFlow: { eyebrow: 'YEAR TO DATE', title: 'Cash flow', action: 'Analytics' },
  categoryLimits: {
    eyebrow: 'THIS MONTH',
    title: 'Category limits',
    action: 'See all',
    emptyTitle: 'No category limits yet',
    emptyDescription: 'Set a monthly limit on a category to track spending against it.',
    emptyAction: 'Set a category limit',
  },
  people: {
    eyebrow: 'SHARED FINANCES',
    title: 'People you transact with',
    loading: 'Loading shared activity…',
    error: 'Shared activity couldn’t load. The rest of your dashboard is still available.',
    count: (count: number) => `${count} shared transactions`,
    emptyTitle: 'No shared activity yet',
    emptyDescription:
      'Shared expenses with group members will appear here once you transact together.',
  },
  recent: {
    eyebrow: 'LATEST ACTIVITY',
    title: 'Recent transactions',
    action: 'View all',
    pending: 'Pending',
    emptyTitle: 'No transactions match your filters',
    emptyDescription: 'Recent activity will appear here when it matches the selected filters.',
  },
  groups: {
    eyebrow: 'SHARED WITH OTHERS',
    title: 'Groups',
    action: 'See all',
    members: (count: number) => `${count} members`,
    spent: (amount: string) => `${amount} spent`,
    emptyTitle: 'No shared groups yet',
    emptyDescription: 'Share expenses and keep track of balances together.',
    emptyAction: 'Create a group',
  },
  bills: {
    eyebrow: 'NEXT 30 DAYS',
    title: 'Recurring & bills',
    action: 'See all',
    emptyTitle: 'No bills due in the next 30 days',
    emptyDescription: 'Upcoming recurring payments will appear here.',
    emptyAction: 'Manage recurring',
  },
  goals: {
    eyebrow: 'BUILDING TOWARD',
    title: 'Savings & goals',
    action: 'See all',
    emptyTitle: 'No active savings goals yet',
    emptyDescription: 'Set a target and build progress one contribution at a time.',
    emptyAction: 'Create a goal',
  },
  categories: {
    eyebrow: 'THIS PERIOD',
    title: 'Spend by category',
    action: 'See all',
    emptyTitle: 'No spending recorded in this period',
    emptyDescription: 'Category spending appears when transactions are posted.',
    emptyAction: 'Browse categories',
  },
  period: {
    title: 'Spending period',
    customHint: 'Show spending for one date (YYYY-MM-DD).',
    customLabel: 'Custom date',
    customPlaceholder: '2026-08-27',
    apply: 'Apply date',
    invalid: 'Enter a valid date as YYYY-MM-DD.',
  },
} as const;

/** The Home sections, top to bottom, as both renderers lay them out. */
export const homeSectionOrder = [
  'header',
  'metrics',
  'cashFlow',
  'categoryLimits',
  'people',
  'recent',
  'groups',
  'bills',
  'goals',
  'categories',
] as const;

/** The metric cards, in order. */
export const homeMetricOrder = ['balance', 'spent', 'income', 'net', 'bills'] as const;

/** "Jun 1 – Jun 30": the label on the period button. */
export function formatHomeDateLabel(startAt: number, endAt: number): string {
  const format = (value: number) =>
    new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${format(startAt)} – ${format(endAt - 1)}`;
}

export const homePeriodOptions = ['Today', 'This week', 'This month', 'Custom date'] as const;

/** The [start, end) window for a period; a custom date covers that one day. */
export function homePeriodRange(
  period: string,
  now: number,
  appliedDate: Date | null,
): { startAt: number; endAt: number } {
  const custom = period === 'Custom date' && appliedDate !== null;
  const start = custom ? new Date(appliedDate) : new Date(now);
  if (period === 'This week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  else if (period !== 'Today' && !custom) start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  if (period === 'Today' || custom) end.setDate(end.getDate() + 1);
  else if (period === 'This week') end.setDate(end.getDate() + 7);
  else end.setMonth(end.getMonth() + 1);
  return { startAt: start.getTime(), endAt: end.getTime() };
}

/** Parses a strict YYYY-MM-DD local date, or `null` when it isn't a real calendar date. */
export function parseHomeCustomDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day
    ? date
    : null;
}
