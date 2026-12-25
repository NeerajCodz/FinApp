import { CUR, daysAgo, monthLabels, series } from '../sample';
import { defineWidget, type Minor } from '../types';

/** The list tool omits saved amounts and appearance; richer goal views may supply them. */
type Goal = {
  id: string;
  name: string;
  targetAmountMinor: Minor;
  savedMinor?: Minor;
  currency: string;
  targetDate?: number | null;
  monthlyContributionMinor?: Minor | null;
  completedAt?: number | null;
  icon?: string;
  color?: string;
};

const GOALS: Goal[] = [
  {
    id: 'g1',
    name: 'Emergency fund',
    icon: '🛟',
    color: '#3B82F6',
    targetAmountMinor: 30_000_000,
    savedMinor: 21_400_000,
    currency: CUR,
    targetDate: Date.UTC(2027, 2, 31),
    monthlyContributionMinor: 1_500_000,
  },
  {
    id: 'g2',
    name: 'Japan trip',
    icon: '🗾',
    color: '#EC4899',
    targetAmountMinor: 25_000_000,
    savedMinor: 9_800_000,
    currency: CUR,
    targetDate: Date.UTC(2027, 3, 15),
    monthlyContributionMinor: 2_000_000,
  },
  {
    id: 'g3',
    name: 'New laptop',
    icon: '💻',
    targetAmountMinor: 18_000_000,
    savedMinor: 18_000_000,
    currency: CUR,
    completedAt: daysAgo(12),
  },
  {
    id: 'g4',
    name: 'Home down payment',
    icon: '🏡',
    targetAmountMinor: 300_000_000,
    savedMinor: 46_000_000,
    currency: CUR,
    targetDate: Date.UTC(2029, 11, 31),
    monthlyContributionMinor: 3_500_000,
  },
];

/** Linked to `finapp.finance.goals.list`. */
export const goalList = defineWidget<{ items?: Goal[]; isDone?: boolean }>({
  domain: 'goals',
  name: 'list',
  title: 'Goals',
  description: 'Your savings goals with progress, target dates and monthly contributions.',
  invoking: 'Loading your goals…',
  examples: [{ items: GOALS, isDone: true }],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Planning', 'Savings goals'),
        d.isDone === false
          ? k.empty('No goals on this page', 'Ask for the next page to see more goals.', 'target')
          : k.empty('No goals yet', 'Set a savings target to start tracking progress.', 'target'),
      );
    const completed = items.filter((g) => g.completedAt).length;
    return k.page(
      k.header(
        'Planning',
        'Savings goals',
        k.pill(k.plural(items.length - completed, 'active goal')) +
          (completed ? k.pill(completed + ' completed', 'income') : ''),
      ),
      k.list(
        items.map((g) => {
          const target = k.num(g.targetAmountMinor);
          const saved = g.savedMinor ?? (g.completedAt ? g.targetAmountMinor : undefined);
          const progress = saved !== undefined && target > 0 ? k.num(saved) / target : null;
          return k.row({
            lead:
              g.icon || g.color
                ? k.categoryGlyph(g.name, g.icon, g.color)
                : k.tile(k.icon('target', 16), 'ink'),
            title: g.name,
            sub: [
              g.completedAt ? 'Completed ' + k.date(g.completedAt, 'day') : '',
              g.targetDate ? 'Target ' + k.date(g.targetDate, 'month') : '',
              g.monthlyContributionMinor != null
                ? k.money(g.monthlyContributionMinor, g.currency) + '/mo'
                : '',
            ]
              .filter(Boolean)
              .join(' · '),
            html:
              progress !== null
                ? '<div style="margin-top:6px">' +
                  k.progress(progress, g.completedAt ? 'income' : 'ink') +
                  '</div><div class="sub" style="margin-top:4px">' +
                  k.esc(k.money(saved, g.currency) + ' saved · ' + k.percent(progress)) +
                  '</div>'
                : '',
            value: k.money(target, g.currency),
            valueSub: 'target',
          });
        }),
      ),
      d.isDone === false ? k.note('More goals available — ask for the next page.') : '',
    );
  },
});

export const goalRing = defineWidget<Goal | null>({
  domain: 'goals',
  name: 'progress',
  title: 'Goal progress',
  description:
    'One goal as a large progress ring with saved, remaining, monthly need and expected finish.',
  examples: [GOALS[1]!],
  empty: null,
  render: (d, k) => {
    if (!d || !d.name)
      return k.page(
        k.header('Savings goals', 'Progress'),
        k.empty('Goal not found', 'It may have been archived.', 'target'),
      );
    const target = k.num(d.targetAmountMinor);
    const saved = d.savedMinor ?? (d.completedAt ? d.targetAmountMinor : undefined);
    const left = saved === undefined ? null : Math.max(0, target - k.num(saved));
    const now = Date.now();
    const msPerMonth = 30.4 * 86_400_000;
    const months = d.targetDate ? Math.ceil((d.targetDate - now) / msPerMonth) : 0;
    const need = left !== null && months > 0 ? left / months : null;
    const monthly = k.num(d.monthlyContributionMinor);
    const onTrack = need !== null && d.monthlyContributionMinor != null && monthly >= need;
    return k.page(
      k.header(
        'Savings goal',
        d.name,
        (d.icon || d.color ? k.categoryGlyph(d.name, d.icon, d.color, 30) : '') +
          (d.completedAt ? k.pill('Completed', 'income') : ''),
      ),
      k.card(
        '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">' +
          (saved !== undefined && target > 0
            ? k.ring({
                value: k.num(saved) / target,
                size: 100,
                tone: d.completedAt ? 'income' : 'ink',
              })
            : k.tile(k.icon('target', 20), 'ink', 44)) +
          '<div style="flex:1 1 130px;min-width:0;overflow-wrap:anywhere">' +
          '<p class="eyebrow">' +
          (saved === undefined ? 'Target amount' : 'Saved so far') +
          '</p><div class="big">' +
          k.esc(k.money(saved ?? target, d.currency)) +
          '</div>' +
          (saved === undefined
            ? '<p class="note">Saved amount unavailable</p>'
            : '<p class="note">of ' + k.esc(k.money(target, d.currency)) + '</p>') +
          '</div></div>',
      ),
      k.section(
        'Goal details',
        k.card(
          k.kv([
            left !== null ? ['Remaining', k.esc(k.money(left, d.currency))] : null,
            d.targetDate ? ['Target date', k.esc(k.date(d.targetDate))] : null,
            d.completedAt ? ['Completed', k.esc(k.date(d.completedAt))] : null,
            need !== null && need > 0
              ? ['Needed per month', k.text(k.money(need, d.currency), onTrack ? null : 'warn')]
              : null,
            d.monthlyContributionMinor != null
              ? ['Contributing', k.esc(k.money(monthly, d.currency) + '/mo')]
              : null,
            !d.completedAt && left !== null && left > 0 && monthly > 0
              ? [
                  'Estimated finish',
                  k.esc(k.date(now + Math.ceil(left / monthly) * msPerMonth, 'month')),
                ]
              : null,
          ]),
        ),
      ),
    );
  },
});

type Timeline = {
  currency: string;
  goal: string;
  targetMinor: Minor;
  months: string[];
  savedMinor: Array<number | null>;
  projectedMinor: Array<number | null>;
  targetDateLabel?: string;
  icon?: string;
  color?: string;
};
const saved8 = [2_000_000, 3_400_000, 4_100_000, 5_900_000, 7_200_000, 8_100_000, 9_800_000];

export const goalTimeline = defineWidget<Timeline>({
  domain: 'goals',
  name: 'timeline',
  title: 'Goal timeline',
  description: 'Saved so far and the projected path to the target, with the finish month.',
  examples: [
    {
      currency: CUR,
      goal: 'Japan trip',
      targetMinor: 25_000_000,
      months: [
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
      ],
      savedMinor: [...saved8, null, null, null, null, null, null, null],
      projectedMinor: [
        null,
        null,
        null,
        null,
        null,
        null,
        9_800_000,
        11_800_000,
        13_800_000,
        15_800_000,
        17_800_000,
        19_800_000,
        21_800_000,
        23_800_000,
      ],
      targetDateLabel: 'Apr 2027',
      icon: GOALS[1]!.icon,
      color: GOALS[1]!.color,
    },
  ],
  empty: {
    currency: CUR,
    goal: 'Goal',
    targetMinor: 0,
    months: [],
    savedMinor: [],
    projectedMinor: [],
  },
  render: (d, k) => {
    const saved = k.arr(d.savedMinor);
    const proj = k.arr(d.projectedMinor);
    if (!k.arr(d.months).length || (!saved.some((v) => v != null) && !proj.some((v) => v != null)))
      return k.page(
        k.header('Goal timeline', d.goal),
        k.empty('No savings history yet', 'Record a contribution to start the timeline.', 'target'),
      );
    const target = k.num(d.targetMinor);
    const reachedAt = d.months.findIndex((_, i) => saved[i] != null && saved[i]! >= target);
    const projectedAt = d.months.findIndex((_, i) => proj[i] != null && proj[i]! >= target);
    const lastProjected = d.months.findLastIndex((_, i) => proj[i] != null);
    return k.page(
      k.header(
        'Goal timeline',
        d.goal,
        d.icon || d.color ? k.categoryGlyph(d.goal, d.icon, d.color, 30) : '',
      ),
      k.stats(
        [
          { label: 'Target', value: k.money(target, d.currency), sub: d.targetDateLabel },
          reachedAt >= 0
            ? { label: 'Reached', value: d.months[reachedAt]!, tone: 'income' }
            : projectedAt >= 0
              ? { label: 'Estimated finish', value: d.months[projectedAt]! }
              : lastProjected >= 0
                ? {
                    label: 'Estimated finish',
                    value: 'After ' + d.months[lastProjected],
                    tone: 'warn',
                  }
                : null,
        ],
        105,
      ),
      k.section(
        'Saved and projected',
        k.card(
          k.lineChart({
            labels: d.months,
            series: [
              { name: 'Saved', values: saved, tone: 'ink' },
              { name: 'Projected', values: proj, tone: 'muted', dashed: true },
            ],
            currency: d.currency,
            area: false,
            ref: { value: target, label: 'Target' },
            title: 'Goal savings over time',
          }),
        ),
      ),
    );
  },
});

/** Shape of `finapp.finance.goal_contributions.list` (goalName is optional). */
type Contributions = {
  items?: Array<{
    id: string;
    goalId: string;
    goalName?: string;
    goalIcon?: string;
    goalColor?: string;
    amountMinor: Minor;
    currency: string;
    accountId?: string;
    accountName?: string;
    occurredAt: number;
  }>;
  isDone?: boolean;
};

export const contributions = defineWidget<Contributions>({
  domain: 'goals',
  name: 'contributions',
  title: 'Goal contributions',
  description: 'Money added to goals, newest first, with the total for the page.',
  examples: [
    {
      items: [0, 1, 2, 3, 4, 5].map((i) => ({
        id: 'gc' + i,
        goalId: GOALS[i % 2]!.id,
        goalName: GOALS[i % 2]!.name,
        goalIcon: GOALS[i % 2]!.icon,
        goalColor: GOALS[i % 2]!.color,
        amountMinor: i % 2 ? 2_000_000 : 1_500_000,
        currency: CUR,
        accountName: 'HDFC Savings',
        occurredAt: daysAgo(i * 15 + 2),
      })),
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Goals', 'Contributions'),
        d.isDone === false
          ? k.empty('No entries on this page', 'Ask for the next contribution page.', 'target')
          : k.empty(
              'No contributions yet',
              'Money you set aside for goals will be listed here.',
              'target',
            ),
      );
    const totals = new Map<string, number>();
    for (const c of items)
      totals.set(c.currency, (totals.get(c.currency) ?? 0) + k.num(c.amountMinor));
    return k.page(
      k.header(
        'Savings goals',
        'Contributions',
        k.pill(k.plural(items.length, 'entry', 'entries')),
      ),
      k.stats(
        Array.from(totals, ([currency, amount]) => ({
          label: 'Page total · ' + currency,
          value: k.money(amount, currency),
          tone: k.toneOf(amount),
        })),
        105,
      ),
      k.list(
        items.map((c) =>
          k.row({
            lead:
              c.goalIcon || c.goalColor
                ? k.categoryGlyph(c.goalName, c.goalIcon, c.goalColor)
                : k.tile(k.icon('target', 16)),
            title: c.goalName || 'Goal contribution',
            sub: [k.date(c.occurredAt, 'day'), c.accountName].filter(Boolean).join(' · '),
            value: k.money(c.amountMinor, c.currency, { sign: true }),
            valueTone: k.toneOf(k.num(c.amountMinor)),
          }),
        ),
      ),
      d.isDone === false ? k.note('More contributions available — ask for the next page.') : '',
    );
  },
});

type ContribChart = {
  currency: string;
  months: Array<{
    label: string;
    goals: Array<{ name: string; amountMinor: Minor; icon?: string; color?: string }>;
  }>;
};

export const contributionChart = defineWidget<ContribChart>({
  domain: 'goals',
  name: 'contributionChart',
  title: 'Monthly contributions',
  description: 'How much you put toward each goal every month, as stacked columns.',
  examples: [
    {
      currency: CUR,
      months: monthLabels(6).map((label, i) => ({
        label,
        goals: [
          { name: 'Emergency fund', amountMinor: 1_500_000 },
          { name: 'Japan trip', amountMinor: i === 2 ? 0 : 2_000_000 },
          { name: 'Home', amountMinor: series(6, 3_000_000, 0.4, 501)[i]! },
        ],
      })),
    },
  ],
  empty: { currency: CUR, months: [] },
  render: (d, k) => {
    const months = k.arr(d.months);
    if (!months.length)
      return k.page(
        k.header('Goals', 'Contributions by month'),
        k.empty('No contributions yet', undefined, 'target'),
      );
    const totalsByGoal = new Map<string, { value: number; icon?: string; color?: string }>();
    const byMonth = months.map((m) => {
      const amounts = new Map<string, number>();
      for (const g of k.arr(m.goals)) {
        const amount = k.num(g.amountMinor);
        amounts.set(g.name, (amounts.get(g.name) ?? 0) + amount);
        const total = totalsByGoal.get(g.name);
        if (total) {
          total.value += amount;
          total.icon ??= g.icon;
          total.color ??= g.color;
        } else {
          totalsByGoal.set(g.name, { value: amount, icon: g.icon, color: g.color });
        }
      }
      return amounts;
    });
    if (!totalsByGoal.size)
      return k.page(
        k.header('Goals', 'Contributions by month'),
        k.empty('No contributions yet', undefined, 'target'),
      );
    const goals = Array.from(totalsByGoal, ([label, { value, icon, color }]) => ({
      label,
      value,
      lead:
        icon || color
          ? k.categoryGlyph(label, icon, color, 30)
          : k.tile(k.icon('target', 15), undefined, 30),
      tone: 'ink' as const,
    }));
    const folded = k.fold(goals, 8, 'Other goals');
    const visible = new Set(folded.filter((g) => !('other' in g)).map((g) => g.label));
    const data = folded.map((g) => ({
      name: g.label,
      tone: 'other' in g ? ('neutral' as const) : undefined,
      values: byMonth.map((amounts) => {
        if (!('other' in g)) return amounts.get(g.label) ?? 0;
        let remainder = 0;
        for (const [name, amount] of amounts) {
          if (!visible.has(name)) remainder += amount;
        }
        return remainder;
      }),
    }));
    return k.page(
      k.header('Savings goals', 'Contributions by month'),
      k.section(
        'Monthly deposits',
        k.card(
          k.columns({
            labels: months.map((m) => m.label),
            series: data,
            mode: 'stacked',
            currency: d.currency,
            title: 'Goal contributions by month',
          }),
        ),
      ),
      k.section(
        'Period total by goal',
        k.card(
          k.barList({
            items: goals,
            limit: goals.length,
            currency: d.currency,
          }),
        ),
      ),
    );
  },
});

type Summary = {
  currency: string;
  totalSavedMinor: Minor;
  totalTargetMinor: Minor;
  active: number;
  completed: number;
  monthlyMinor: Minor;
  goals: Array<{
    name: string;
    savedMinor: Minor;
    targetMinor: Minor;
    icon?: string;
    color?: string;
  }>;
};

export const goalsSummary = defineWidget<Summary>({
  domain: 'goals',
  name: 'summary',
  title: 'Goals overview',
  description:
    'All goals together: total saved of total targets, monthly commitment and each goal’s share.',
  examples: [
    {
      currency: CUR,
      totalSavedMinor: 95_200_000,
      totalTargetMinor: 373_000_000,
      active: 3,
      completed: 1,
      monthlyMinor: 7_000_000,
      goals: GOALS.map((g) => ({
        name: g.name,
        savedMinor: g.savedMinor!,
        targetMinor: g.targetAmountMinor,
        icon: g.icon,
        color: g.color,
      })),
    },
  ],
  empty: {
    currency: CUR,
    totalSavedMinor: 0,
    totalTargetMinor: 0,
    active: 0,
    completed: 0,
    monthlyMinor: 0,
    goals: [],
  },
  render: (d, k) => {
    const goals = k.arr(d.goals);
    if (!d.active && !d.completed && !goals.length && !k.num(d.totalTargetMinor))
      return k.page(k.header('Goals', 'Overview'), k.empty('No goals yet', undefined, 'target'));
    return k.page(
      k.header('Savings goals', 'Overview', k.pill(k.plural(d.active, 'active goal'))),
      k.hero({
        label: 'Saved toward goals',
        value: k.money(d.totalSavedMinor, d.currency),
        sub: 'of ' + k.money(d.totalTargetMinor, d.currency) + ' across all goals',
        chart: k.progress(
          k.num(d.totalTargetMinor) > 0 ? k.num(d.totalSavedMinor) / k.num(d.totalTargetMinor) : 0,
          'ink',
        ),
      }),
      k.stats(
        [
          { label: 'Monthly commitment', value: k.money(d.monthlyMinor, d.currency) },
          { label: 'Completed', value: k.number(d.completed), tone: 'income' },
        ],
        105,
      ),
      goals.length
        ? k.section(
            'Saved by goal',
            k.card(
              goals
                .map((g) =>
                  k.meter({
                    label: g.name,
                    lead:
                      g.icon || g.color
                        ? k.categoryGlyph(g.name, g.icon, g.color, 28)
                        : k.tile(k.icon('target', 15), undefined, 28),
                    value: k.num(g.savedMinor),
                    max: k.num(g.targetMinor),
                    valueText: k.money(g.savedMinor, d.currency, { compact: true }),
                    maxText: k.money(g.targetMinor, d.currency, { compact: true }),
                    tone: 'ink',
                  }),
                )
                .join(''),
            ),
          )
        : '',
    );
  },
});

type Status = {
  currency: string;
  goals: Array<{
    name: string;
    icon?: string;
    color?: string;
    status: 'ahead' | 'on_track' | 'behind' | 'at_risk';
    neededMinor: Minor;
    contributingMinor: Minor;
  }>;
};

export const onTrack = defineWidget<Status>({
  domain: 'goals',
  name: 'onTrack',
  title: 'Are my goals on track?',
  description:
    'Each goal’s status with the monthly amount needed versus what you are contributing.',
  examples: [
    {
      currency: CUR,
      goals: [
        {
          name: 'Emergency fund',
          icon: '🛟',
          status: 'ahead',
          neededMinor: 1_200_000,
          contributingMinor: 1_500_000,
        },
        {
          name: 'Japan trip',
          icon: '🗾',
          status: 'behind',
          neededMinor: 3_040_000,
          contributingMinor: 2_000_000,
        },
        {
          name: 'Home down payment',
          icon: '🏡',
          status: 'on_track',
          neededMinor: 6_930_000,
          contributingMinor: 7_000_000,
        },
      ],
    },
  ],
  empty: { currency: CUR, goals: [] },
  render: (d, k) => {
    const goals = k.arr(d.goals);
    if (!goals.length)
      return k.page(
        k.header('Goals', 'Status'),
        k.empty('No dated goals', 'Give a goal a target date to check its pace.', 'target'),
      );
    const label: Record<string, string> = {
      ahead: 'Ahead',
      on_track: 'On track',
      behind: 'Behind',
      at_risk: 'At risk',
    };
    const tone: Record<string, 'income' | 'warn' | 'expense'> = {
      ahead: 'income',
      on_track: 'income',
      behind: 'warn',
      at_risk: 'expense',
    };
    return k.page(
      k.header('Savings goals', 'Monthly pace', k.pill(k.plural(goals.length, 'dated goal'))),
      k.list(
        goals.map((g) =>
          k.row({
            lead:
              g.icon || g.color
                ? k.categoryGlyph(g.name, g.icon, g.color)
                : k.tile(k.icon('target', 16), 'ink'),
            title: g.name,
            sub: k.money(g.neededMinor, d.currency) + '/mo needed',
            html:
              '<div class="chips" style="margin-top:5px">' +
              k.pill(label[g.status], tone[g.status]) +
              '</div>',
            value: k.money(g.contributingMinor, d.currency),
            valueSub: 'per month',
          }),
        ),
      ),
    );
  },
});

type Done = {
  currency: string;
  goal: string;
  icon?: string;
  color?: string;
  targetMinor: Minor;
  startedAt: number;
  completedAt: number;
  contributions: number;
};

export const goalCompleted = defineWidget<Done | null>({
  domain: 'goals',
  name: 'completed',
  title: 'Goal reached',
  description:
    'A celebration card for a completed goal: amount, how long it took and how many contributions.',
  examples: [
    {
      currency: CUR,
      goal: 'New laptop',
      icon: '💻',
      targetMinor: 18_000_000,
      startedAt: Date.UTC(2026, 1, 1),
      completedAt: daysAgo(12),
      contributions: 9,
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.goal)
      return k.page(
        k.header('Savings goals', 'Goal reached'),
        k.empty(
          'No completed goals yet',
          'Keep going — your first finished goal will be celebrated here.',
          'star',
        ),
      );
    const months = Math.max(1, Math.round((d.completedAt - d.startedAt) / (30.4 * 86400000)));
    return k.page(
      k.header('Goal reached', d.goal, k.pill('Completed', 'income')),
      k.hero({
        label: 'Amount saved',
        value: k.money(d.targetMinor, d.currency),
        sub: 'Reached ' + k.date(d.completedAt),
        aside:
          d.icon || d.color
            ? k.categoryGlyph(d.goal, d.icon, d.color)
            : k.tile(k.icon('check', 20), 'income', 44),
      }),
      k.stats(
        [
          { label: 'Time to goal', value: k.plural(months, 'month') },
          { label: 'Contributions', value: k.number(d.contributions) },
        ],
        105,
      ),
    );
  },
});

type Compare = { currency: string; goals: Goal[] };

export const goalCompare = defineWidget<Compare>({
  domain: 'goals',
  name: 'compare',
  title: 'Goals compared',
  description: 'Goals ranked by percent complete, as bars with amounts left.',
  examples: [{ currency: CUR, goals: GOALS }],
  empty: { currency: CUR, goals: [] },
  render: (d, k) => {
    const goals = k.arr(d.goals);
    if (!goals.length)
      return k.page(k.header('Goals', 'Compared'), k.empty('No goals yet', undefined, 'target'));
    const lead = (g: Goal) =>
      g.icon || g.color
        ? k.categoryGlyph(g.name, g.icon, g.color)
        : k.tile(k.icon('target', 16), 'ink');
    const history = goals.flatMap((g) => {
      const target = k.num(g.targetAmountMinor);
      const saved = g.savedMinor ?? (g.completedAt ? g.targetAmountMinor : undefined);
      if (saved === undefined || target <= 0) return [];
      const left = Math.max(0, target - k.num(saved));
      return [
        {
          label: g.name,
          lead: lead(g),
          value: k.num(saved) / target,
          sub: k.money(left, g.currency) + ' left',
          tone: g.completedAt ? ('income' as const) : ('ink' as const),
        },
      ];
    });
    const unknown = goals.filter(
      (g) => k.num(g.targetAmountMinor) <= 0 || (g.savedMinor === undefined && !g.completedAt),
    );
    return k.page(
      k.header('Savings goals', 'Progress compared', k.pill(k.plural(goals.length, 'goal'))),
      history.length
        ? k.section(
            'Percent of target saved',
            k.card(
              history
                .sort((a, b) => b.value - a.value)
                .map((g) =>
                  k.meter({
                    label: g.label,
                    lead: g.lead,
                    value: g.value,
                    max: 1,
                    valueText: k.percent(g.value),
                    sub: g.sub,
                    tone: g.tone,
                  }),
                )
                .join(''),
            ),
          )
        : '',
      unknown.length
        ? k.section(
            'Progress unavailable',
            k.list(
              unknown.map((g) =>
                k.row({
                  lead: lead(g),
                  title: g.name,
                  value: k.money(g.targetAmountMinor, g.currency),
                  valueSub: 'target',
                }),
              ),
            ),
          )
        : '',
    );
  },
});

type Milestones = {
  currency: string;
  goal: string;
  targetMinor: Minor;
  savedMinor: Minor;
  icon?: string;
  color?: string;
  milestones: Array<{ pct: number; reachedAt?: number }>;
};

export const milestones = defineWidget<Milestones>({
  domain: 'goals',
  name: 'milestones',
  title: 'Goal milestones',
  description: 'Quarter-way milestones for a goal and when each was reached.',
  examples: [
    {
      currency: CUR,
      goal: 'Emergency fund',
      targetMinor: 30_000_000,
      savedMinor: 21_400_000,
      icon: GOALS[0]!.icon,
      color: GOALS[0]!.color,
      milestones: [
        { pct: 0.25, reachedAt: Date.UTC(2026, 1, 10) },
        { pct: 0.5, reachedAt: Date.UTC(2026, 5, 2) },
        { pct: 0.75 },
        { pct: 1 },
      ],
    },
  ],
  empty: { currency: CUR, goal: 'Goal', targetMinor: 0, savedMinor: 0, milestones: [] },
  render: (d, k) => {
    if (!k.num(d.targetMinor))
      return k.page(k.header('Goal', 'Milestones'), k.empty('No milestones', undefined, 'target'));
    return k.page(
      k.header('Milestones', d.goal),
      k.card(
        k.meter({
          label: 'Saved toward goal',
          lead:
            d.icon || d.color
              ? k.categoryGlyph(d.goal, d.icon, d.color, 30)
              : k.tile(k.icon('target', 15), undefined, 30),
          value: k.num(d.savedMinor),
          max: k.num(d.targetMinor),
          valueText: k.money(d.savedMinor, d.currency, { compact: true }),
          maxText: k.money(d.targetMinor, d.currency, { compact: true }),
          tone: 'ink',
        }),
      ),
      k.section(
        'Milestone history',
        k.arr(d.milestones).length
          ? k.card(
              k.timeline(
                d.milestones.map((m) => {
                  const amount = k.num(d.targetMinor) * m.pct;
                  return {
                    title: k.percent(m.pct) + ' of target',
                    time: k.money(amount, d.currency),
                    sub: m.reachedAt
                      ? 'Reached ' + k.date(m.reachedAt)
                      : k.money(Math.max(0, amount - k.num(d.savedMinor)), d.currency) + ' to go',
                    icon: m.reachedAt ? 'check' : 'target',
                    tone: m.reachedAt ? 'income' : 'muted',
                  };
                }),
              ),
            )
          : k.muted('No milestones provided'),
      ),
    );
  },
});

export const goalWidgets = [
  goalList,
  goalRing,
  goalTimeline,
  contributions,
  contributionChart,
  goalsSummary,
  onTrack,
  goalCompleted,
  goalCompare,
  milestones,
];
