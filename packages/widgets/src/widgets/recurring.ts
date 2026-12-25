import { CUR, daysAgo, daysAhead, monthLabels } from '../sample';
import { defineWidget, type Minor } from '../types';

/** Shape of `finapp.finance.recurring.list` items (amount/type/category are optional extras). */
type Rule = {
  id: string;
  name: string;
  frequency: string;
  interval?: number;
  nextOccurrence?: number | null;
  endDate?: number | null;
  enabled?: boolean;
  autoCreate?: boolean;
  amountMinor?: Minor;
  currency?: string;
  type?: string;
  icon?: string;
  categoryName?: string;
  categoryIcon?: string;
  categoryColor?: string;
};

const RULES: Rule[] = [
  {
    id: 'r1',
    name: 'Rent',
    frequency: 'monthly',
    interval: 1,
    nextOccurrence: daysAhead(5),
    enabled: true,
    autoCreate: true,
    amountMinor: 2_800_000,
    currency: CUR,
    type: 'expense',
    icon: '🏠',
  },
  {
    id: 'r2',
    name: 'Salary',
    frequency: 'monthly',
    interval: 1,
    nextOccurrence: daysAhead(4),
    enabled: true,
    autoCreate: true,
    amountMinor: 9_500_000,
    currency: CUR,
    type: 'income',
    icon: '💼',
  },
  {
    id: 'r3',
    name: 'Netflix',
    frequency: 'monthly',
    interval: 1,
    nextOccurrence: daysAhead(9),
    enabled: true,
    autoCreate: false,
    amountMinor: 64_900,
    currency: CUR,
    type: 'expense',
    icon: '🎬',
  },
  {
    id: 'r4',
    name: 'SIP — index fund',
    frequency: 'monthly',
    interval: 1,
    nextOccurrence: daysAhead(16),
    enabled: true,
    autoCreate: true,
    amountMinor: 1_000_000,
    currency: CUR,
    type: 'expense',
    icon: '📈',
  },
  {
    id: 'r5',
    name: 'Car insurance',
    frequency: 'yearly',
    interval: 1,
    nextOccurrence: daysAhead(64),
    enabled: true,
    autoCreate: false,
    amountMinor: 1_850_000,
    currency: CUR,
    type: 'expense',
    icon: '🚗',
  },
  {
    id: 'r6',
    name: 'Gym',
    frequency: 'monthly',
    interval: 1,
    nextOccurrence: null,
    enabled: false,
    autoCreate: false,
    amountMinor: 250_000,
    currency: CUR,
    type: 'expense',
    icon: '🏋️',
  },
];

/** Linked to `finapp.finance.recurring.list`. */
export const rules = defineWidget<{ items?: Rule[]; isDone?: boolean }>({
  domain: 'recurring',
  name: 'rules',
  title: 'Recurring',
  description:
    'Recurring bills, subscriptions and income with frequency, next date and whether they auto-post.',
  invoking: 'Loading recurring rules…',
  examples: [{ items: RULES, isDone: true }],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .slice()
      .sort(
        (a, b) =>
          (a.enabled === false ? 1 : 0) - (b.enabled === false ? 1 : 0) ||
          (a.nextOccurrence ?? Infinity) - (b.nextOccurrence ?? Infinity),
      );
    if (!items.length)
      return k.page(
        k.header('Recurring', 'Bills & subscriptions'),
        d.isDone === false
          ? k.empty('No rules on this page', 'Ask for the next recurring rules page.', 'repeat')
          : k.empty(
              'Nothing recurring yet',
              'Add rent, subscriptions or salary to see what is coming.',
              'repeat',
            ),
      );
    const units: Record<string, string> = {
      daily: 'day',
      weekly: 'week',
      monthly: 'month',
      yearly: 'year',
    };
    const every = (r: Rule) => {
      const unit = units[r.frequency];
      return unit && r.interval && r.interval > 1
        ? 'Every ' + k.plural(r.interval, unit)
        : r.frequency.charAt(0).toUpperCase() + r.frequency.slice(1);
    };
    const active = items.filter((r) => r.enabled !== false);
    const row = (r: Rule) =>
      k.row({
        lead:
          r.categoryName || r.categoryIcon || r.categoryColor || r.icon
            ? k.categoryGlyph(r.categoryName || r.name, r.categoryIcon || r.icon, r.categoryColor)
            : k.tile(k.icon(r.type === 'income' ? 'cash' : 'repeat', 16)),
        title: r.name,
        badge: r.enabled === false ? k.pill('Paused') : r.autoCreate ? k.pill('Auto-posts') : '',
        sub: [
          every(r),
          r.categoryName,
          r.nextOccurrence ? 'Next ' + k.date(r.nextOccurrence, 'day') : '',
          r.endDate ? 'Ends ' + k.date(r.endDate, 'month') : '',
        ]
          .filter(Boolean)
          .join(' · '),
        value:
          r.amountMinor == null
            ? undefined
            : r.currency
              ? (r.type === 'income' ? '+' : '') + k.money(r.amountMinor, r.currency)
              : String(r.amountMinor),
        valueSub: r.amountMinor != null && !r.currency ? 'minor units' : undefined,
        valueTone: r.type === 'income' ? 'income' : r.type === 'expense' ? 'expense' : null,
        muted: r.enabled === false,
      });
    return k.page(
      k.header('Recurring', 'Bills & schedules', k.pill(k.plural(active.length, 'active rule'))),
      k.section('Active rules', k.list(active.map(row))),
      k.section('Paused rules', k.list(items.filter((r) => r.enabled === false).map(row))),
      d.isDone === false ? k.note('More rules available — ask for the next page.') : '',
    );
  },
});

type Calendar = {
  currency: string;
  year: number;
  month: number;
  today?: number;
  items: Array<{
    day: number;
    name: string;
    amountMinor: Minor;
    type?: string;
    icon?: string;
    color?: string;
  }>;
};

export const billsCalendar = defineWidget<Calendar>({
  domain: 'recurring',
  name: 'calendar',
  title: 'Bills calendar',
  description:
    'A month calendar of upcoming bills and paydays, with totals for the rest of the month.',
  examples: [
    {
      currency: CUR,
      year: 2026,
      month: 11,
      today: 0,
      items: [
        { day: 1, name: 'Rent', amountMinor: 2_800_000 },
        { day: 1, name: 'Salary', amountMinor: 9_500_000, type: 'income' },
        { day: 5, name: 'Card bill', amountMinor: 1_240_000 },
        { day: 5, name: 'Netflix', amountMinor: 64_900 },
        { day: 12, name: 'SIP', amountMinor: 1_000_000 },
        { day: 18, name: 'Airtel', amountMinor: 99_900 },
        { day: 22, name: 'Spotify', amountMinor: 11_900 },
        { day: 28, name: 'Electricity', amountMinor: 240_000 },
      ],
    },
  ],
  empty: { currency: CUR, year: 2026, month: 11, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    const title = k.date(Date.UTC(d.year, d.month, 15), 'month');
    if (!items.length)
      return k.page(
        k.header('Bills', title),
        k.empty('No bills scheduled', 'Recurring bills will appear on the calendar.', 'calendar'),
      );
    const marks: Record<string, Array<{ label: string; tone: 'income' | 'expense' }>> = {};
    for (const i of items) {
      (marks[String(i.day)] ??= []).push({
        label: i.name + ' ' + k.money(i.amountMinor, d.currency),
        tone: i.type === 'income' ? 'income' : 'expense',
      });
    }
    const out = k.sum(items.filter((i) => i.type !== 'income').map((i) => i.amountMinor));
    const inc = k.sum(items.filter((i) => i.type === 'income').map((i) => i.amountMinor));
    return k.page(
      k.header('Bills', title),
      k.stats([
        { label: 'Bills', value: k.money(out, d.currency), tone: 'expense' },
        { label: 'Income', value: k.money(inc, d.currency), tone: 'income' },
      ]),
      k.section(
        'Month at a glance',
        k.card(
          k.calendar({ year: d.year, month: d.month, marks, today: d.today }) +
            k.legend([
              { label: 'Bill', tone: 'expense' },
              { label: 'Income', tone: 'income' },
            ]),
        ),
      ),
      k.section(
        'Scheduled entries',
        k.list(
          items
            .slice()
            .sort((a, b) => a.day - b.day)
            .map((i) =>
              k.row({
                lead:
                  i.icon || i.color
                    ? k.categoryGlyph(i.name, i.icon, i.color, 30)
                    : k.tile(k.icon(i.type === 'income' ? 'cash' : 'receipt', 15), undefined, 30),
                title: i.name,
                sub: k.date(Date.UTC(d.year, d.month, i.day, 12), 'weekday'),
                value: k.money(i.amountMinor, d.currency),
                valueTone: i.type === 'income' ? 'income' : 'expense',
              }),
            ),
        ),
      ),
    );
  },
});

type Upcoming = {
  currency: string;
  items: Array<{
    name: string;
    dueAt: number;
    amountMinor: Minor;
    account?: string;
    autopay?: boolean;
    icon?: string;
    color?: string;
  }>;
};

export const upcoming = defineWidget<Upcoming>({
  domain: 'recurring',
  name: 'upcoming',
  title: 'Upcoming bills',
  description: 'Bills due soon in date order with days left, autopay status and the total due.',
  examples: [
    {
      currency: CUR,
      items: RULES.filter((r) => r.type === 'expense' && r.nextOccurrence).map((r) => ({
        name: r.name,
        dueAt: r.nextOccurrence!,
        amountMinor: r.amountMinor!,
        account: 'HDFC Savings',
        autopay: r.autoCreate,
        icon: r.icon,
      })),
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .slice()
      .sort((a, b) => a.dueAt - b.dueAt);
    if (!items.length)
      return k.page(
        k.header('Bills', 'Upcoming'),
        k.empty(
          'No upcoming bills',
          'Scheduled bills will appear here as their due dates approach.',
          'calendar',
        ),
      );
    return k.page(
      k.header('Bills', 'Coming up', k.pill(k.plural(items.length, 'bill'))),
      k.hero({
        label: 'Total due',
        value: k.money(k.sum(items.map((i) => i.amountMinor)), d.currency),
        tone: 'expense',
        aside: k.tile(k.icon('calendar', 20), undefined, 42),
      }),
      k.section(
        'By due date',
        k.list(
          items.map((b) => {
            const days = k.daysUntil(b.dueAt);
            return k.row({
              lead:
                b.icon || b.color
                  ? k.categoryGlyph(b.name, b.icon, b.color)
                  : k.tile(k.icon('receipt', 16)),
              title: b.name,
              badge: b.autopay ? k.pill('Autopay') : '',
              sub: k.date(b.dueAt, 'weekday') + (b.account ? ' · ' + b.account : ''),
              value: k.money(b.amountMinor, d.currency),
              valueSub:
                days < 0
                  ? k.plural(-days, 'day') + ' late'
                  : days === 0
                    ? 'Today'
                    : 'In ' + k.plural(days, 'day'),
              valueTone: days < 0 ? 'expense' : days <= 3 ? 'warn' : null,
            });
          }),
        ),
      ),
    );
  },
});

type Subs = {
  currency: string;
  items: Array<{
    name: string;
    amountMinor: Minor;
    cycle: 'monthly' | 'yearly' | 'weekly';
    nextAt?: number;
    category?: string;
    categoryIcon?: string;
    categoryColor?: string;
    lastUsedAt?: number;
  }>;
};
const SUBS: Subs['items'] = [
  {
    name: 'Netflix',
    amountMinor: 64_900,
    cycle: 'monthly',
    nextAt: daysAhead(9),
    category: 'Streaming',
    categoryIcon: '🎬',
    categoryColor: '#7956B3',
    lastUsedAt: daysAgo(1),
  },
  {
    name: 'Spotify',
    amountMinor: 11_900,
    cycle: 'monthly',
    nextAt: daysAhead(22),
    category: 'Music',
    lastUsedAt: daysAgo(0),
  },
  {
    name: 'YouTube Premium',
    amountMinor: 14_900,
    cycle: 'monthly',
    nextAt: daysAhead(14),
    category: 'Streaming',
    categoryIcon: '🎬',
    categoryColor: '#7956B3',
    lastUsedAt: daysAgo(3),
  },
  {
    name: 'iCloud 200GB',
    amountMinor: 21_900,
    cycle: 'monthly',
    nextAt: daysAhead(2),
    category: 'Storage',
    lastUsedAt: daysAgo(0),
  },
  {
    name: 'Amazon Prime',
    amountMinor: 149_900,
    cycle: 'yearly',
    nextAt: daysAhead(120),
    category: 'Shopping',
    lastUsedAt: daysAgo(4),
  },
  {
    name: 'Cult.fit',
    amountMinor: 250_000,
    cycle: 'monthly',
    nextAt: daysAhead(6),
    category: 'Fitness',
    lastUsedAt: daysAgo(47),
  },
  {
    name: 'Notion Plus',
    amountMinor: 82_000,
    cycle: 'monthly',
    nextAt: daysAhead(17),
    category: 'Productivity',
    lastUsedAt: daysAgo(9),
  },
];

export const subscriptions = defineWidget<Subs>({
  domain: 'recurring',
  name: 'subscriptions',
  title: 'Subscriptions',
  description:
    'Every subscription with its monthly-equivalent cost, next charge, and ones you have not used lately.',
  examples: [{ currency: CUR, items: SUBS }],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Subscriptions', 'Your subscriptions'),
        k.empty(
          'No subscriptions found',
          'Mark recurring expenses as subscriptions to track them.',
          'repeat',
        ),
      );
    const monthly = (s: (typeof items)[number]) =>
      s.cycle === 'yearly'
        ? k.num(s.amountMinor) / 12
        : s.cycle === 'weekly'
          ? (k.num(s.amountMinor) * 52) / 12
          : k.num(s.amountMinor);
    const total = k.sum(items.map(monthly));
    const idle = items.filter((s) => s.lastUsedAt && k.daysUntil(s.lastUsedAt) < -30);
    return k.page(
      k.header('Recurring', 'Subscriptions', k.pill(k.plural(items.length, 'subscription'))),
      k.hero({
        label: 'Monthly equivalent',
        value: k.money(total, d.currency),
        sub: k.money(total * 12, d.currency) + ' per year',
        aside: idle.length ? k.pill(idle.length + ' unused 30+ days', 'warn') : '',
      }),
      k.list(
        items
          .slice()
          .sort((a, b) => monthly(b) - monthly(a))
          .map((s) =>
            k.row({
              lead:
                s.category || s.categoryIcon || s.categoryColor
                  ? k.categoryGlyph(s.category, s.categoryIcon, s.categoryColor)
                  : k.tile(k.icon('repeat', 16)),
              title: s.name,
              badge:
                s.lastUsedAt && k.daysUntil(s.lastUsedAt) < -30 ? k.pill('Unused', 'warn') : '',
              sub: [
                s.category,
                s.nextAt ? 'Next ' + k.date(s.nextAt, 'day') : '',
                s.lastUsedAt ? 'Used ' + k.ago(s.lastUsedAt) : '',
              ]
                .filter(Boolean)
                .join(' · '),
              value: k.money(s.amountMinor, d.currency),
              valueSub:
                s.cycle === 'monthly'
                  ? s.cycle
                  : s.cycle + ' · ' + k.money(monthly(s), d.currency) + '/mo',
            }),
          ),
      ),
    );
  },
});

export const subscriptionCost = defineWidget<Subs>({
  domain: 'recurring',
  name: 'subscriptionCost',
  title: 'Subscription costs',
  description:
    'Monthly-equivalent subscription spend by category as a donut, and annual cost ranked.',
  examples: [{ currency: CUR, items: SUBS }],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Subscriptions', 'Costs'),
        k.empty('No subscriptions', undefined, 'repeat'),
      );
    const monthly = (s: (typeof items)[number]) =>
      s.cycle === 'yearly'
        ? k.num(s.amountMinor) / 12
        : s.cycle === 'weekly'
          ? (k.num(s.amountMinor) * 52) / 12
          : k.num(s.amountMinor);
    const byCat = new Map<string, number>();
    for (const s of items) {
      const category = s.category || 'Uncategorized';
      byCat.set(category, (byCat.get(category) ?? 0) + monthly(s));
    }
    const categories = Array.from(byCat, ([label, value]) => ({ label, value }));
    const breakdown = k.donut({
      items: categories,
      currency: d.currency,
      centerLabel: 'Per month',
      title: 'Subscriptions by category',
    });
    return k.page(
      k.header('Subscriptions', 'Where the money goes'),
      k.section(
        'Monthly by category',
        breakdown ? k.card(breakdown) : k.notice('No positive monthly subscription charges.'),
      ),
      k.section(
        'Per year',
        k.card(
          k.barList({
            items: items.map((s) => ({
              label: s.name,
              value: monthly(s) * 12,
              sub: s.category,
              lead:
                s.category || s.categoryIcon || s.categoryColor
                  ? k.categoryGlyph(s.category, s.categoryIcon, s.categoryColor, 30)
                  : k.tile(k.icon('repeat', 15), undefined, 30),
            })),
            limit: items.length,
            tone: 'ink',
            currency: d.currency,
            title: 'Annual cost by subscription',
          }),
        ),
      ),
    );
  },
});

type Changes = {
  currency: string;
  items: Array<{ name: string; oldMinor: Minor; newMinor: Minor; changedAt: number }>;
};

export const priceChanges = defineWidget<Changes>({
  domain: 'recurring',
  name: 'priceChanges',
  title: 'Price changes',
  description:
    'Recurring charges whose amount changed, with old and new price and the yearly impact.',
  examples: [
    {
      currency: CUR,
      items: [
        { name: 'Netflix', oldMinor: 49_900, newMinor: 64_900, changedAt: daysAgo(40) },
        { name: 'Airtel postpaid', oldMinor: 79_900, newMinor: 99_900, changedAt: daysAgo(18) },
        { name: 'Cult.fit', oldMinor: 300_000, newMinor: 250_000, changedAt: daysAgo(70) },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Recurring', 'Price changes'),
        k.empty('No price changes', 'Your recurring charges have stayed the same.', 'check'),
      );
    const yearly = k.sum(items.map((i) => (k.num(i.newMinor) - k.num(i.oldMinor)) * 12));
    return k.page(
      k.header('Recurring', 'Price changes', k.pill(k.plural(items.length, 'change'))),
      k.hero({
        label: 'Estimated annual impact',
        value: k.money(yearly, d.currency, { sign: true }),
        tone: yearly > 0 ? 'expense' : yearly < 0 ? 'income' : null,
        sub: 'Based on monthly charges',
        aside: k.tile(k.icon('trend', 20), undefined, 42),
      }),
      k.list(
        items.map((i) => {
          const diff = k.num(i.newMinor) - k.num(i.oldMinor);
          return k.row({
            lead: k.tile(k.icon(diff > 0 ? 'up' : diff < 0 ? 'down' : 'repeat', 16)),
            title: i.name,
            sub:
              k.money(i.oldMinor, d.currency) +
              ' → ' +
              k.money(i.newMinor, d.currency) +
              ' · ' +
              k.date(i.changedAt, 'day'),
            value: k.money(diff, d.currency, { sign: true }),
            valueSub: k.num(i.oldMinor) ? k.percent(diff / k.num(i.oldMinor)) : 'No prior price',
            valueTone: diff > 0 ? 'expense' : diff < 0 ? 'income' : null,
          });
        }),
      ),
    );
  },
});

type Week = {
  currency: string;
  days: Array<{ label: string; bills: Array<{ name: string; amountMinor: Minor }> }>;
  balanceMinor?: Minor;
};

export const billsThisWeek = defineWidget<Week>({
  domain: 'recurring',
  name: 'dueThisWeek',
  title: 'Due this week',
  description:
    'The next seven days of bills as columns per day, against the balance available to pay them.',
  examples: [
    {
      currency: CUR,
      balanceMinor: 4_210_000,
      days: ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'].map((label, i) => ({
        label,
        bills:
          i === 0
            ? [{ name: 'iCloud', amountMinor: 21_900 }]
            : i === 5
              ? [
                  { name: 'Rent', amountMinor: 2_800_000 },
                  { name: 'Cult.fit', amountMinor: 250_000 },
                ]
              : i === 3
                ? [{ name: 'Electricity', amountMinor: 240_000 }]
                : [],
      })),
    },
  ],
  empty: { currency: CUR, days: [] },
  render: (d, k) => {
    const days = k.arr(d.days);
    const dueByDay = days.map((x) => k.sum(k.arr(x.bills).map((b) => b.amountMinor)));
    const total = k.sum(dueByDay);
    if (!days.some((x) => k.arr(x.bills).length))
      return k.page(
        k.header('Bills', 'This week'),
        k.empty('Nothing due this week', undefined, 'check'),
      );
    return k.page(
      k.header('Bills', 'Due this week'),
      k.stats(
        [
          { label: 'Due', value: k.money(total, d.currency), tone: 'expense' },
          d.balanceMinor !== undefined
            ? { label: 'Available to pay', value: k.money(d.balanceMinor, d.currency) }
            : null,
        ],
        105,
      ),
      d.balanceMinor !== undefined && total > k.num(d.balanceMinor)
        ? k.notice(
            k.money(total - k.num(d.balanceMinor), d.currency) + ' short of the amount due.',
            'warn',
            'alert',
          )
        : '',
      k.section(
        'Due by day',
        k.card(
          k.columns({
            labels: days.map((x) => x.label),
            series: [
              {
                name: 'Due',
                values: dueByDay,
                tone: 'ink',
              },
            ],
            currency: d.currency,
            height: 150,
            title: 'Bills due by day',
          }),
        ),
      ),
      k.section(
        'Scheduled bills',
        k.list(
          days.flatMap((x) =>
            k.arr(x.bills).map((b) =>
              k.row({
                lead: k.tile(k.icon('receipt', 15), undefined, 30),
                title: b.name,
                sub: x.label,
                value: k.money(b.amountMinor, d.currency),
              }),
            ),
          ),
        ),
      ),
    );
  },
});

type Missed = {
  currency: string;
  items: Array<{ name: string; expectedAt: number; amountMinor: Minor; reason: string }>;
};

export const missed = defineWidget<Missed>({
  domain: 'recurring',
  name: 'missed',
  title: 'Missed or late',
  description: 'Recurring items that did not happen on schedule, so you can record or skip them.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          name: 'Electricity (BESCOM)',
          expectedAt: daysAgo(3),
          amountMinor: 240_000,
          reason: 'No matching payment found',
        },
        {
          name: 'Rent from flat 2A',
          expectedAt: daysAgo(6),
          amountMinor: 1_500_000,
          reason: 'Income not received yet',
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Recurring', 'Missed'),
        k.empty('Nothing missed', 'Every recurring item happened on time.', 'check'),
      );
    return k.page(
      k.header('Recurring', 'Missed or late', k.pill(k.plural(items.length, 'item'), 'warn')),
      k.section(
        'Needs review',
        k.list(
          items.map((i) => {
            const daysLate = -k.daysUntil(i.expectedAt);
            return k.row({
              lead: k.tile(k.icon('clock', 16)),
              title: i.name,
              sub: i.reason + ' · Expected ' + k.date(i.expectedAt, 'day'),
              badge: daysLate > 0 ? k.pill(k.plural(daysLate, 'day') + ' late', 'warn') : '',
              value: k.money(i.amountMinor, d.currency),
              valueTone: 'warn',
            });
          }),
        ),
      ),
    );
  },
});

type Committed = {
  currency: string;
  months: Array<{
    label: string;
    billsMinor: Minor;
    subscriptionsMinor: Minor;
    savingsMinor: Minor;
  }>;
};

export const committed = defineWidget<Committed>({
  domain: 'recurring',
  name: 'committed',
  title: 'Committed spending',
  description:
    'How much of each month is already spoken for by bills, subscriptions and automatic savings.',
  examples: [
    {
      currency: CUR,
      months: monthLabels(6).map((label, i) => ({
        label,
        billsMinor: 3_380_000 + (i === 4 ? 1_850_000 : 0),
        subscriptionsMinor: 445_500 + i * 4_000,
        savingsMinor: 1_000_000,
      })),
    },
  ],
  empty: { currency: CUR, months: [] },
  render: (d, k) => {
    const months = k.arr(d.months);
    if (!months.length)
      return k.page(
        k.header('Recurring', 'Committed'),
        k.empty('No recurring commitments', undefined, 'repeat'),
      );
    return k.page(
      k.header('Recurring', 'Committed each month'),
      k.hero({
        label: 'Committed in ' + months[months.length - 1]!.label,
        value: k.money(
          k.sum([
            months[months.length - 1]!.billsMinor,
            months[months.length - 1]!.subscriptionsMinor,
            months[months.length - 1]!.savingsMinor,
          ]),
          d.currency,
        ),
        sub: 'Bills, subscriptions and automatic savings',
        aside: k.tile(k.icon('repeat', 20), undefined, 42),
      }),
      k.section(
        'Commitments by month',
        k.card(
          k.columns({
            labels: months.map((m) => m.label),
            series: [
              { name: 'Bills', values: months.map((m) => k.num(m.billsMinor)) },
              { name: 'Subscriptions', values: months.map((m) => k.num(m.subscriptionsMinor)) },
              { name: 'Auto-savings', values: months.map((m) => k.num(m.savingsMinor)) },
            ],
            mode: 'stacked',
            currency: d.currency,
            title: 'Committed spending by month',
          }),
        ),
      ),
    );
  },
});

export const recurringWidgets = [
  rules,
  billsCalendar,
  upcoming,
  subscriptions,
  subscriptionCost,
  priceChanges,
  billsThisWeek,
  missed,
  committed,
];
