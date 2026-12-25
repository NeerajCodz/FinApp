'use client';

import React from 'react';
import { ArrowDownRight, ArrowUpRight, PiggyBank } from 'lucide-react';
import { Button, StatTile, useTheme } from '@finapp/ui/web';
import { Meter, RingProgress, SegmentedBar } from '@finapp/ui/charts';
import {
  AnalyticsSummary,
  BreakdownDonut,
  CashFlowChart,
  InsightBars,
  SpendingLineChart,
} from '@finapp/ui/analytics';
import {
  ActivitySummary,
  ActivityTopCategories,
  ActivityTransactionList,
} from '@finapp/ui/activity';
import { HomeDashboard, type HomeDashboardData } from '@finapp/ui/home';
import {
  AccountCard,
  BalanceHero,
  CategoriesOverview,
  DateSection,
  FinanceEmptyState,
  GoalsOverviewScreen,
  GroupCard,
  GroupExpenseFormScreen,
  MetricPair,
  TransactionRow,
  useExpenseComposer,
  type FinanceEmptyKind,
} from '@finapp/ui/finance';
import { ChatThread } from '@finapp/ui/chat';
import type { ChatMessage } from '@finapp/ui/chat/model';
import {
  CURRENCY,
  NOW,
  accounts,
  cashFlowBuckets,
  categories,
  cumulative,
  dailySpend,
  formatInr,
  goals,
  inr,
  people,
  spendByMonth,
  transactions,
} from './data';

const DAY = 86_400_000;
const noop = () => {};

const homeData: HomeDashboardData = {
  balanceMinor: inr(497_750),
  spentMinor: inr(42_180),
  incomeMinor: inr(132_000),
  netMinor: inr(89_820),
  upcomingBillsMinor: inr(18_499),
  upcomingBillsCount: 3,
  cashFlow: cashFlowBuckets,
  cashFlowRanges: {
    week: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({
      startAt: NOW - (6 - i) * DAY,
      endAt: NOW - (5 - i) * DAY,
      amountMinor: inr(dailySpend[i]!),
      incomeMinor: i === 4 ? inr(132_000) : 0n,
      label,
    })),
    month: cashFlowBuckets,
    year: cashFlowBuckets,
  },
  categoryLimits: categories
    .filter((category) => category.limit)
    .map((category) => ({
      id: category.id,
      name: category.name,
      icon: category.icon,
      spentMinor: inr(category.spent),
      limitMinor: inr(category.limit!),
      currency: CURRENCY,
      alertPercent: 80,
    })),
  upcomingBills: [
    {
      id: 'b1',
      name: 'Rent',
      amountMinor: inr(15_000),
      currency: CURRENCY,
      nextOccurrence: NOW + 4 * DAY,
    },
    {
      id: 'b2',
      name: 'Netflix',
      amountMinor: inr(649),
      currency: CURRENCY,
      nextOccurrence: NOW + 9 * DAY,
    },
    {
      id: 'b3',
      name: 'Electricity',
      amountMinor: inr(2_850),
      currency: CURRENCY,
      nextOccurrence: NOW + 12 * DAY,
    },
  ],
  goals: goals.map((goal) => ({
    id: goal.id,
    name: goal.name,
    savedMinor: inr(goal.saved),
    targetMinor: inr(goal.target),
    currency: CURRENCY,
    targetDate: 'date' in goal ? goal.date : undefined,
  })),
  categories: categories.map((category) => ({
    id: category.id,
    name: category.name,
    icon: category.icon,
    amountMinor: inr(category.spent),
  })),
  groups: [
    { id: 'goa', name: 'Goa trip', currency: CURRENCY, memberCount: 4, spentMinor: inr(48_600) },
    { id: 'flat', name: 'Flat 4B', currency: CURRENCY, memberCount: 3, spentMinor: inr(31_200) },
  ],
  transactions: transactions.map((t) => ({
    id: t.id,
    title: t.title,
    category: t.category,
    categoryIcon: t.categoryIcon,
    currency: CURRENCY,
    amountMinor: inr(t.amount),
    type: t.type,
    status: 'posted',
    occurredAt: t.at,
    hasTime: true,
    timeZone: 'Asia/Kolkata',
  })),
};

function HomeDashboardBlock() {
  const [search, setSearch] = React.useState('');
  const [account, setAccount] = React.useState('');
  return (
    <HomeDashboard
      data={homeData}
      currency={CURRENCY}
      accounts={accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency }))}
      selectedAccountId={account}
      search={search}
      dateLabel="May 2026"
      onSearchChange={setSearch}
      onAccountChange={setAccount}
      onChooseDate={noop}
      notificationCount={2}
      onOpenNotifications={noop}
      onOpenTransaction={noop}
      onSeeAllTransactions={noop}
      onOpenCategory={noop}
      onSeeAllCategories={noop}
      onSeeAllBills={noop}
    />
  );
}

function BalanceCardsBlock() {
  return (
    <div className="sc-stack" style={{ gap: 16 }}>
      <BalanceHero amountMinor={inr(497_750)} currency={CURRENCY} delta="+₹12,400 this month" />
      <div className="sc-grid">
        <StatTile
          label="Spent"
          value={formatInr(42_180)}
          tone="expense"
          icon={<ArrowDownRight size={20} />}
          series={spendByMonth}
          trend={{ label: '6% more than April', direction: 'up', good: false }}
        />
        <StatTile
          label="Income"
          value={formatInr(132_000)}
          tone="income"
          icon={<ArrowUpRight size={20} />}
          trend={{ label: '10% raise', direction: 'up', good: true }}
        />
        <StatTile
          label="Saved"
          value={formatInr(38_500)}
          tone="accent"
          icon={<PiggyBank size={20} />}
          trend={{ label: 'On track', direction: 'flat' }}
        />
      </div>
      <div className="sc-grid">
        {accounts.map((account) => (
          <AccountCard
            key={account.id}
            name={account.name}
            balanceMinor={inr(account.balance)}
            currency={CURRENCY}
            kind={account.kind}
          />
        ))}
      </div>
      <MetricPair
        left={{ label: 'Income', value: formatInr(132_000) }}
        right={{ label: 'Saved', value: formatInr(38_500) }}
      />
    </div>
  );
}

const dayLabel = (at: number) =>
  new Date(at).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

function TransactionListBlock() {
  const days = [...new Set(transactions.map((t) => dayLabel(t.at)))];
  return (
    <div className="sc-stack">
      {days.map((day) => (
        <DateSection key={day} title={day}>
          {transactions
            .filter((t) => dayLabel(t.at) === day)
            .map((t) => (
              <TransactionRow
                key={t.id}
                title={t.title}
                category={t.category}
                categoryIcon={t.categoryIcon}
                account={t.account}
                amountMinor={inr(t.amount)}
                currency={CURRENCY}
                type={t.type}
                semanticType={'semantic' in t ? t.semantic : undefined}
                onPress={noop}
              />
            ))}
        </DateSection>
      ))}
    </div>
  );
}

function ActivityBlock() {
  const { tokens } = useTheme();
  const total = categories.reduce((sum, c) => sum + c.spent, 0);
  const selectableIds = React.useMemo(
    () => new Set(transactions.filter((t) => t.id !== 't3').map((t) => t.id)),
    [],
  );
  const [selectedIds, setSelectedIds] = React.useState<string[]>(['t1', 't2']);
  return (
    <div className="sc-stack" style={{ gap: 20 }}>
      <ActivitySummary
        metrics={[
          {
            label: 'Total Spent',
            value: formatInr(42_180),
            color: tokens.expense,
            spark: [42, 68, 54, 88, 36],
            icon: 'spent',
            delta: { label: '↓ 8% from last month', tone: 'positive' },
          },
          {
            label: 'Total Income',
            value: formatInr(132_000),
            color: tokens.income,
            spark: [34, 52, 66, 78, 96],
            icon: 'income',
            delta: { label: '↑ 5% from last month', tone: 'positive' },
          },
          {
            label: 'Net',
            value: formatInr(89_820),
            color: tokens.primary,
            spark: [40, 46, 64, 76, 94],
            icon: 'net',
            delta: { label: '↑ 11% from last month', tone: 'positive' },
          },
          {
            label: 'Transactions',
            value: '63',
            color: tokens.split,
            spark: [52, 74, 44, 66, 78],
            icon: 'transactions',
            subtitle: '51 expenses · 12 income',
          },
        ]}
      />
      <ActivityTopCategories
        rangeLabel="May 2026"
        onSelect={noop}
        items={categories.slice(0, 5).map((c) => ({
          id: c.id,
          name: c.name,
          icon: c.icon,
          amount: formatInr(c.spent),
          share: c.spent / total,
        }))}
      />
      <ActivityTransactionList
        loading={false}
        query=""
        onSelect={noop}
        selectableIds={selectableIds}
        selectedIds={selectedIds}
        onToggleSelect={(id) =>
          setSelectedIds((current) =>
            current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
          )
        }
        onClearSelection={() => setSelectedIds([])}
        onDeleteSelected={() => setSelectedIds([])}
        items={transactions.map((t) => ({
          id: t.id,
          title: t.title,
          category: t.category,
          categoryIcon: t.categoryIcon,
          account: t.account,
          date: dayLabel(t.at),
          amountMinor: inr(t.amount),
          currency: CURRENCY,
          type: t.type,
        }))}
      />
    </div>
  );
}

function BudgetBlock() {
  return (
    <div className="sc-stack" style={{ gap: 24 }}>
      <div className="sc-grid">
        {categories
          .filter((c) => c.limit)
          .map((c) => (
            <div key={c.id} className="sc-panel">
              <Meter
                label={`${c.icon} ${c.name}`}
                value={c.spent}
                max={c.limit!}
                detail={`${formatInr(c.spent)} of ${formatInr(c.limit!)}`}
              />
            </div>
          ))}
      </div>
      <CategoriesOverview
        defaultCurrency={CURRENCY}
        onOpenCategory={noop}
        onAddCategory={noop}
        onOpenAnalytics={noop}
        items={categories.map((c, index) => ({
          id: c.id,
          name: c.name,
          icon: c.icon,
          kind: 'expense',
          currency: CURRENCY,
          monthSpentMinor: inr(c.spent),
          monthReceivedMinor: 0n,
          recentSpendMinor: inr(c.spent),
          monthlyLimitMinor: c.limit ? inr(c.limit) : undefined,
          limitAlertPercent: 80,
          transactionCount: c.count,
          lastActivityAt: NOW - index * DAY,
        }))}
      />
    </div>
  );
}

const members = people.map((p) => ({ userId: p.userId, name: p.name, avatarId: p.avatarId }));

function SplitFormBlock() {
  const composer = useExpenseComposer({
    currency: CURRENCY,
    currentUserId: 'me',
    memberIds: members.slice(0, 4).map((m) => m.userId),
  });
  const [saved, setSaved] = React.useState(false);
  return (
    <div className="sc-stack">
      <GroupExpenseFormScreen
        signedIn
        groups={[
          { id: 'goa', name: 'Goa trip', currency: CURRENCY },
          { id: 'flat', name: 'Flat 4B', currency: CURRENCY },
        ]}
        selectedGroupId="goa"
        groupName="Goa trip"
        groupIcon="🏖️"
        currency={CURRENCY}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
        categories={categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon }))}
        members={members.slice(0, 4)}
        currentUserId="me"
        composer={composer}
        payerEditable={true}
        onSubmit={() => setSaved(true)}
        onBack={noop}
      />
      {saved ? <p className="sc-subtle">Submitted (demo only, nothing is saved).</p> : null}
    </div>
  );
}

function SplitSummaryBlock() {
  return (
    <div className="sc-grid sc-grid--wide">
      <GroupCard
        name="Goa trip"
        meta="4 members · 12 expenses"
        balance={formatInr(3_450)}
        meaning="you are owed"
        icon="🏖️"
        role="admin"
        description="Beach house, scooters and too much seafood."
        members={people.slice(0, 4).map((p) => ({ name: p.name, avatarId: p.avatarId }))}
        onPress={noop}
        onOpenChat={noop}
      />
      <div className="sc-panel sc-stack">
        <strong>Dinner at Thalassa · {formatInr(4_200)}</strong>
        <SegmentedBar
          caption="Dinner at Thalassa"
          tall
          parts={[
            { label: 'You', value: 1_800 },
            { label: 'Priya', value: 1_200 },
            { label: 'Sam', value: 1_200 },
          ]}
        />
      </div>
    </div>
  );
}

function GoalsBlock() {
  return (
    <div className="sc-stack" style={{ gap: 20 }}>
      <div className="sc-row" style={{ gap: 20 }}>
        {goals.map((goal) => (
          <div key={goal.id} className="sc-panel sc-stack" style={{ justifyItems: 'center' }}>
            <RingProgress
              value={goal.saved / goal.target}
              size={92}
              stroke={9}
              label={`${goal.name}: ${Math.round((goal.saved / goal.target) * 100)}% saved`}
            >
              <span style={{ fontSize: 26 }}>{goal.icon}</span>
            </RingProgress>
            <strong>{goal.name}</strong>
            <span className="sc-subtle">
              {formatInr(goal.saved)} of {formatInr(goal.target)}
            </span>
          </div>
        ))}
      </div>
      <GoalsOverviewScreen
        goals={goals.map((goal) => ({
          id: goal.id,
          name: goal.name,
          icon: goal.icon,
          saved: inr(goal.saved),
          target: inr(goal.target),
          currency: CURRENCY,
          percent: Math.round((goal.saved / goal.target) * 100),
          targetDate: 'date' in goal ? goal.date : undefined,
          completed: goal.saved >= goal.target,
        }))}
        totalSaved={inr(goals.reduce((sum, goal) => sum + goal.saved, 0))}
        currencyCount={1}
        loading={false}
        connected
        defaultCurrency={CURRENCY}
        onAdd={noop}
        onOpen={noop}
        onRetry={noop}
        onSetCurrency={noop}
        onAnalytics={noop}
      />
    </div>
  );
}

function AnalyticsBlock() {
  const { tokens } = useTheme();
  const total = categories.reduce((sum, c) => sum + c.spent, 0);
  const values = cumulative(dailySpend);
  return (
    <div className="sc-stack" style={{ gap: 24 }}>
      <AnalyticsSummary
        metrics={[
          {
            label: 'Spent',
            value: formatInr(42_180),
            color: tokens.expense,
            detail: '63 transactions',
            icon: 'spent',
          },
          { label: 'Income', value: formatInr(132_000), color: tokens.income, icon: 'income' },
          { label: 'Net', value: formatInr(89_820), color: tokens.primary, icon: 'net' },
          { label: 'Savings rate', value: '68%', color: tokens.split, icon: 'savings' },
        ]}
      />
      <CashFlowChart buckets={cashFlowBuckets} currency={CURRENCY} timeZone="Asia/Kolkata" />
      <div className="sc-grid sc-grid--2">
        <BreakdownDonut
          items={categories.map((c) => ({ id: c.id, label: c.name, amountMinor: inr(c.spent) }))}
          totalMinor={inr(total)}
          currency={CURRENCY}
          iconForCategory={(id) => categories.find((c) => c.id === id)?.icon}
        />
        <div className="sc-stack">
          <SpendingLineChart
            values={values}
            labels={['1 May', '15 May']}
            xLabels={values.map((_, i) => `${i + 1} May`)}
            amounts={values.map((v) => formatInr(v))}
          />
          <InsightBars
            items={categories.slice(0, 4).map((c) => ({
              label: `${c.icon} ${c.name}`,
              value: c.spent,
              amount: formatInr(c.spent),
            }))}
          />
        </div>
      </div>
    </div>
  );
}

const chatMessages: ChatMessage[] = [
  {
    id: 'm1',
    kind: 'system',
    createdAt: NOW - DAY - 3_600_000,
    mine: false,
    text: 'Sam joined Goa trip',
  },
  {
    id: 'm2',
    kind: 'text',
    createdAt: NOW - DAY,
    mine: false,
    senderId: 'priya',
    senderName: 'Priya Nair',
    senderAvatarId: 'AV21',
    text: 'Who paid for the ferry?',
  },
  {
    id: 'm3',
    kind: 'text',
    createdAt: NOW - DAY + 60_000,
    mine: true,
    senderId: 'me',
    senderName: 'You',
    text: 'Me, ₹1,600 for the four of us',
    status: 'sent',
    seenBy: [{ id: 'priya', name: 'Priya Nair', avatarId: 'AV21' }],
  },
  {
    id: 'm4',
    kind: 'event',
    createdAt: NOW - DAY + 120_000,
    mine: true,
    senderId: 'me',
    senderName: 'You',
    event: {
      label: 'Expense added',
      title: 'Ferry to Divar',
      amount: formatInr(1_600),
      icon: '⛴️',
    },
  },
  {
    id: 'm5',
    kind: 'text',
    createdAt: NOW - 3_600_000,
    mine: false,
    senderId: 'sam',
    senderName: 'Sam Fernandes',
    senderAvatarId: 'AV44',
    text: 'Thanks! Settling up tonight 🙏',
    reactions: [{ emoji: '👍', count: 2 }],
  },
];

function ChatBlock() {
  const [draft, setDraft] = React.useState('');
  const [messages, setMessages] = React.useState(chatMessages);
  return (
    <div style={{ height: 520, display: 'flex', flexDirection: 'column' }}>
      <ChatThread
        mode="group"
        messages={messages}
        loading={false}
        style={{ flex: 1, minHeight: 0 }}
        composer={{
          draft,
          onDraftChange: setDraft,
          placeholder: 'Message Goa trip',
          onSend: () => {
            if (!draft.trim()) return;
            setMessages((current) => [
              ...current,
              {
                id: `local-${current.length}`,
                kind: 'text',
                createdAt: NOW + current.length * 1000,
                mine: true,
                senderId: 'me',
                senderName: 'You',
                text: draft.trim(),
                status: 'sent',
              },
            ]);
            setDraft('');
          },
        }}
      />
    </div>
  );
}

const EMPTY_KINDS: readonly [FinanceEmptyKind, string, string][] = [
  ['transaction', 'No transactions yet', 'Add one, or import a statement.'],
  ['goal', 'No goals yet', 'Save toward a trip, a laptop or a safety net.'],
  ['group', 'No groups yet', 'Split rent, trips and dinners with friends.'],
  ['recurring', 'Nothing repeats yet', 'Add rent, salary or subscriptions once.'],
  ['search', 'No matches', 'Try another word or clear the filters.'],
  ['analytics', 'Not enough data', 'Charts appear after a few transactions.'],
];

function EmptyStatesBlock() {
  return (
    <div className="sc-grid sc-grid--wide">
      {EMPTY_KINDS.map(([kind, title, description]) => (
        <FinanceEmptyState
          key={kind}
          kind={kind}
          title={title}
          description={description}
          compact
          action={<Button size="sm">Add</Button>}
        />
      ))}
    </div>
  );
}

/** Live renders keyed by block id (see lib/blocks.ts). */
export const BLOCK_RENDERS: Readonly<Record<string, React.ComponentType>> = {
  'block-home-dashboard': HomeDashboardBlock,
  'block-balance-cards': BalanceCardsBlock,
  'block-transaction-list': TransactionListBlock,
  'block-activity': ActivityBlock,
  'block-budget-cards': BudgetBlock,
  'block-split-form': SplitFormBlock,
  'block-split-summary': SplitSummaryBlock,
  'block-goals': GoalsBlock,
  'block-analytics': AnalyticsBlock,
  'block-chat': ChatBlock,
  'block-empty-states': EmptyStatesBlock,
};
