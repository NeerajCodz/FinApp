/**
 * Composed finance blocks: real FinApp screens and sections rendered with mock data. Metadata
 * only; the live renders are in `demos/blocks.tsx` under the same ids.
 */

export type BlockCategory =
  'Dashboard' | 'Transactions' | 'Budgets' | 'Splits' | 'Goals' | 'Analytics' | 'Social' | 'States';

export interface BlockMeta {
  id: string;
  title: string;
  category: BlockCategory;
  description: string;
  /** Exports the block is built from, as `module: Name`. */
  includes: readonly string[];
  /** Related catalog slugs. */
  related: readonly string[];
  code: string;
}

export const BLOCK_CATEGORIES: readonly ('All' | BlockCategory)[] = [
  'All',
  'Dashboard',
  'Transactions',
  'Budgets',
  'Splits',
  'Goals',
  'Analytics',
  'Social',
  'States',
];

export const BLOCKS: readonly BlockMeta[] = [
  {
    id: 'block-home-dashboard',
    title: 'Home dashboard',
    category: 'Dashboard',
    description:
      'The full web home: header with search and account filter, metrics, cash flow and category limits, people, recent activity, groups, bills, goals and categories.',
    includes: ['@finapp/ui/home: HomeDashboard'],
    related: ['stat-tile', 'column-chart', 'meter'],
    code: `import { HomeDashboard, type HomeDashboardData } from '@finapp/ui/home';

export function Home({ data }: { data: HomeDashboardData }) {
  return (
    <HomeDashboard
      data={data}
      currency="INR"
      people={people}
      peopleLoading={false}
      peopleError={false}
      accounts={accounts}
      selectedAccountId=""
      search=""
      dateLabel="This month"
      onSearchChange={setSearch}
      onAccountChange={setAccount}
      onChooseDate={openDatePicker}
      onOpenTransaction={(id) => router.push(\`/transaction/\${id}\`)}
      onSeeAllTransactions={() => router.push('/activity')}
      onOpenGoal={openGoal}
      onSeeAllGoals={openGoals}
      onOpenCategory={openCategory}
      onSeeAllCategories={openCategories}
      onOpenGroup={openGroup}
      onSeeAllGroups={openGroups}
      onOpenPerson={openPerson}
      onSeeAllBills={openRecurring}
    />
  );
}`,
  },
  {
    id: 'block-balance-cards',
    title: 'Balance and metric cards',
    category: 'Dashboard',
    description:
      'Balance hero, stat tiles with trends and sparklines, account cards and a metric pair: the building blocks of every overview.',
    includes: [
      '@finapp/ui/finance: BalanceHero, AccountCard, MetricPair',
      '@finapp/ui/web: StatTile, HeroCard',
    ],
    related: ['stat-tile', 'hero-card', 'sparkline'],
    code: `import { AccountCard, BalanceHero, MetricPair } from '@finapp/ui/finance';
import { StatTile } from '@finapp/ui/web';

<BalanceHero amountMinor={842_350_00n} currency="INR" delta="+₹12,400 this month" />
<StatTile label="Spent" value="₹42,180" tone="expense" series={spend}
  trend={{ label: '8% less than May', direction: 'down', good: true }} />
<AccountCard name="HDFC Savings" balanceMinor={512_000_00n} currency="INR" kind="Bank" />
<MetricPair left={{ label: 'Income', value: '₹1.2L' }} right={{ label: 'Saved', value: '₹38k' }} />`,
  },
  {
    id: 'block-transaction-list',
    title: 'Transaction list',
    category: 'Transactions',
    description:
      'Transactions grouped by day with category icons, semantic markers for transfers and splits, and signed amounts.',
    includes: ['@finapp/ui/finance: TransactionRow, DateSection, Money'],
    related: ['item', 'marker'],
    code: `import { DateSection, TransactionRow } from '@finapp/ui/finance';

<DateSection title="Today">
  <TransactionRow title="Blue Tokai" category="Coffee" categoryIcon="☕"
    account="HDFC Savings" amountMinor={42000n} currency="INR" type="expense" />
  <TransactionRow title="Salary" category="Income" categoryIcon="💼"
    amountMinor={12000000n} currency="INR" type="income" />
</DateSection>`,
  },
  {
    id: 'block-activity',
    title: 'Activity overview',
    category: 'Transactions',
    description:
      'The activity page sections: metric summary with sparklines, top categories with shares and the searchable transaction list.',
    includes: [
      '@finapp/ui/activity: ActivitySummary, ActivityTopCategories, ActivityTransactionList',
    ],
    related: ['chart-sparkline', 'ranked-bars'],
    code: `import {
  ActivitySummary,
  ActivityTopCategories,
  ActivityTransactionList,
} from '@finapp/ui/activity';

<ActivitySummary metrics={metrics} />
<ActivityTopCategories items={categories} rangeLabel="This month" onSelect={openCategory} />
<ActivityTransactionList items={transactions} loading={false} query="" onSelect={openTransaction} />`,
  },
  {
    id: 'block-budget-cards',
    title: 'Budget cards',
    category: 'Budgets',
    description:
      'Category limits act as budgets: meters turn to the warning colour past the alert level. Shown both as meters and as the full categories overview.',
    includes: ['@finapp/ui/charts: Meter', '@finapp/ui/finance: CategoriesOverview'],
    related: ['meter', 'progress'],
    code: `import { Meter } from '@finapp/ui/charts';
import { CategoriesOverview } from '@finapp/ui/finance';

<Meter label="Dining" value={8400} max={10000} detail="₹8,400 of ₹10,000" warnAt={0.8} />

<CategoriesOverview
  items={categories}
  defaultCurrency="INR"
  onOpenCategory={openCategory}
  onAddCategory={addCategory}
  onOpenAnalytics={openAnalytics}
/>`,
  },
  {
    id: 'block-split-form',
    title: 'Split expense form',
    category: 'Splits',
    description:
      'The group expense composer in four steps (amount, details, paid by, split) with equal, exact, percentage, shares and itemized splits, driven by useExpenseComposer.',
    includes: ['@finapp/ui/finance: GroupExpenseFormScreen, useExpenseComposer'],
    related: ['segmented-bar', 'avatar-stack'],
    code: `import { GroupExpenseFormScreen, useExpenseComposer } from '@finapp/ui/finance';

export function NewSplit() {
  const composer = useExpenseComposer({
    currency: 'INR',
    currentUserId: 'me',
    memberIds: members.map((m) => m.userId),
  });
  return (
    <GroupExpenseFormScreen
      signedIn
      groups={groups}
      selectedGroupId="trip"
      currency="INR"
      accounts={accounts}
      members={members}
      currentUserId="me"
      composer={composer}
      payerEditable={false}
      onSubmit={save}
      onBack={goBack}
    />
  );
}`,
  },
  {
    id: 'block-split-summary',
    title: 'Split summary',
    category: 'Splits',
    description:
      'Group card with members and balance, plus a segmented bar showing who owes what for one bill.',
    includes: ['@finapp/ui/finance: GroupCard', '@finapp/ui/charts: SegmentedBar'],
    related: ['segmented-bar', 'avatar-stack'],
    code: `import { GroupCard } from '@finapp/ui/finance';
import { SegmentedBar } from '@finapp/ui/charts';

<GroupCard name="Goa trip" meta="4 members · 12 expenses" balance="₹3,450"
  meaning="you are owed" icon="🏖️" members={members} />
<SegmentedBar caption="Dinner at Thalassa" tall parts={[
  { label: 'You', value: 1800 }, { label: 'Priya', value: 1200 }, { label: 'Sam', value: 1200 },
]} />`,
  },
  {
    id: 'block-goals',
    title: 'Savings goals',
    category: 'Goals',
    description: 'Goals overview with progress, filters and sorting, plus a ring progress card.',
    includes: ['@finapp/ui/finance: GoalsOverviewScreen', '@finapp/ui/charts: RingProgress'],
    related: ['ring-progress'],
    code: `import { GoalsOverviewScreen } from '@finapp/ui/finance';

<GoalsOverviewScreen
  goals={goals}
  totalSaved={total}
  currencyCount={1}
  loading={false}
  connected
  onAdd={addGoal}
  onOpen={openGoal}
  onRetry={retry}
  onSetCurrency={setCurrency}
/>`,
  },
  {
    id: 'block-analytics',
    title: 'Analytics panel',
    category: 'Analytics',
    description:
      'Cash flow columns with a net line, category breakdown donut, cumulative spending and category comparison bars.',
    includes: [
      '@finapp/ui/analytics: CashFlowChart, BreakdownDonut, SpendingLineChart, InsightBars, AnalyticsSummary',
    ],
    related: ['cash-flow-chart', 'breakdown-donut', 'spending-line-chart', 'insight-bars'],
    code: `import {
  AnalyticsSummary,
  BreakdownDonut,
  CashFlowChart,
  InsightBars,
  SpendingLineChart,
} from '@finapp/ui/analytics';

<AnalyticsSummary metrics={metrics} />
<CashFlowChart buckets={buckets} currency="INR" />
<BreakdownDonut items={breakdown} totalMinor={total} currency="INR" />
<SpendingLineChart values={cumulative} xLabels={days} />
<InsightBars items={compare} />`,
  },
  {
    id: 'block-chat',
    title: 'Group chat with FinAI',
    category: 'Social',
    description:
      'The shared chat thread: day separators, grouped bubbles, reactions, read receipts, a FinAI reply and the composer.',
    includes: ['@finapp/ui/chat: ChatThread'],
    related: ['message', 'bubble', 'thinking-orb'],
    code: `import { ChatThread } from '@finapp/ui/chat';

<ChatThread
  mode="group"
  messages={messages}
  loading={false}
  composer={{ draft, onDraftChange: setDraft, onSend: send, placeholder: 'Message Goa trip' }}
/>`,
  },
  {
    id: 'block-empty-states',
    title: 'Empty states',
    category: 'States',
    description:
      'Every finance empty state, each with its theme-token illustration, copy and action.',
    includes: ['@finapp/ui/finance: FinanceEmptyState', '@finapp/ui/illustrations: Illustration'],
    related: ['empty'],
    code: `import { FinanceEmptyState } from '@finapp/ui/finance';
import { Button } from '@finapp/ui/web';

<FinanceEmptyState
  kind="goal"
  title="No goals yet"
  description="Save toward a trip, a laptop or a safety net."
  action={<Button>Add goal</Button>}
/>`,
  },
];

export function getBlock(id: string): BlockMeta | undefined {
  return BLOCKS.find((block) => block.id === id);
}

export function filterBlocks(query: string, category: (typeof BLOCK_CATEGORIES)[number] = 'All') {
  const q = query.trim().toLowerCase();
  return BLOCKS.filter((block) => {
    if (category !== 'All' && block.category !== category) return false;
    if (!q) return true;
    return (
      block.title.toLowerCase().includes(q) ||
      block.description.toLowerCase().includes(q) ||
      block.category.toLowerCase().includes(q) ||
      block.includes.some((name) => name.toLowerCase().includes(q))
    );
  });
}

export function countBlocksByCategory(): Record<BlockCategory, number> {
  const counts = Object.fromEntries(
    BLOCK_CATEGORIES.filter((c) => c !== 'All').map((c) => [c, 0]),
  ) as Record<BlockCategory, number>;
  for (const block of BLOCKS) counts[block.category] += 1;
  return counts;
}
