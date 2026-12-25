/** Insights, FinAI summaries, settings and security. */
import { CUR, daysAgo, monthLabels, series, walk } from '../sample';
import { defineWidget, type Minor } from '../types';

type Insight = {
  kind: 'saving' | 'warning' | 'trend' | 'win' | 'tip';
  title: string;
  body: string;
  amountMinor?: Minor;
  prompt?: string;
};
type Feed = { currency: string; items: Insight[] };

export const feed = defineWidget<Feed>({
  domain: 'insights',
  name: 'feed',
  title: 'Insights',
  description:
    'A feed of personalised insights — wins, warnings, trends and tips — each with a follow-up question.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          kind: 'warning',
          title: 'Shopping is 18% over its limit',
          body: 'Two Amazon orders this week pushed you past ₹12,000.',
          amountMinor: 220_000,
          prompt: 'Show my shopping this month',
        },
        {
          kind: 'win',
          title: 'Food spending down 25%',
          body: 'Your lowest food month since March.',
          prompt: 'How did my food spending change?',
        },
        {
          kind: 'saving',
          title: 'Cult.fit unused for 47 days',
          body: 'Cancelling saves ₹30,000 a year.',
          amountMinor: 3_000_000,
          prompt: 'List my unused subscriptions',
        },
        {
          kind: 'trend',
          title: 'Weekends cost 2.7× weekdays',
          body: 'Mostly dining out and cabs on Saturdays.',
          prompt: 'Break down my weekend spending',
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Insights', 'For you'),
        k.empty(
          'No insights yet',
          'A few weeks of activity will surface patterns worth knowing.',
          'spark',
        ),
      );
    const icon: Record<string, string> = {
      saving: 'cash',
      warning: 'alert',
      trend: 'trend',
      win: 'star',
      tip: 'info',
    };
    const labels: Record<string, string> = {
      saving: 'Savings opportunity',
      warning: 'Needs attention',
      trend: 'Trend',
      win: 'Win',
      tip: 'Tip',
    };
    return k.page(
      k.header('Insights', 'For you', k.pill(k.plural(items.length, 'insight'))),
      items
        .map((i) => {
          const status = i.kind === 'warning' ? 'warn' : i.kind === 'win' ? 'income' : null;
          return k.card(
            '<div style="display:flex;gap:10px;align-items:flex-start">' +
              k.tile(k.icon(icon[i.kind] || 'spark', 16)) +
              '<div class="grow" style="display:grid;gap:5px">' +
              '<div class="chips">' +
              k.pill(labels[i.kind] || 'Insight', status) +
              '</div>' +
              '<h3>' +
              k.esc(i.title) +
              '</h3><div class="sub">' +
              k.esc(i.body) +
              '</div>' +
              (i.amountMinor !== undefined
                ? '<div class="amount">' +
                  k.text(
                    k.money(i.amountMinor, d.currency),
                    i.kind === 'warning'
                      ? 'warn'
                      : i.kind === 'saving'
                        ? 'income'
                        : k.toneOf(k.num(i.amountMinor)),
                  ) +
                  '</div>'
                : '') +
              (i.prompt ? k.actions(k.ask(i.prompt, i.prompt)) : '') +
              '</div></div>',
          );
        })
        .join(''),
    );
  },
});

type Score = {
  score: number;
  previous?: number;
  factors: Array<{ label: string; score: number; note: string }>;
};

export const healthScore = defineWidget<Score>({
  domain: 'insights',
  name: 'healthScore',
  title: 'Money health score',
  description:
    'A 0–100 score from savings rate, limits, emergency fund, debt and bills on time, with each factor shown.',
  examples: [
    {
      score: 74,
      previous: 69,
      factors: [
        { label: 'Savings rate', score: 0.92, note: '56% of income kept' },
        { label: 'Category limits', score: 0.62, note: '2 of 8 over' },
        { label: 'Emergency fund', score: 0.71, note: '4.3 of 6 months' },
        { label: 'Debt', score: 0.8, note: 'Card at 21% utilization' },
        { label: 'Bills on time', score: 1, note: 'No late payments' },
      ],
    },
  ],
  empty: { score: 0, factors: [] },
  render: (d, k) => {
    if (!k.arr(d.factors).length)
      return k.page(
        k.header('Insights', 'Health score'),
        k.empty('Not enough data', 'Your score appears after a month of activity.', 'shield'),
      );
    const tone = d.score >= 75 ? 'income' : d.score >= 50 ? 'warn' : 'expense';
    return k.page(
      k.header(
        'Insights',
        'Money health',
        d.previous !== undefined ? k.delta((d.score - d.previous) / Math.max(1, d.previous)) : '',
      ),
      k.hero({
        label: 'Current score',
        value: k.number(Math.round(d.score)) + ' / 100',
        sub: d.previous !== undefined ? 'Previous score: ' + k.number(d.previous) : '',
        tone,
        aside: k.ring({ value: d.score / 100, size: 88, tone, center: k.percent(d.score / 100) }),
      }),
      k.section(
        'What affects your score',
        k.card(
          d.factors
            .map((f) =>
              k.meter({
                label: f.label,
                value: f.score,
                max: 1,
                valueText: k.percent(f.score),
                sub: f.note,
                tone: f.score >= 0.75 ? 'income' : f.score >= 0.5 ? 'warn' : 'expense',
              }),
            )
            .join(''),
        ),
      ),
    );
  },
});

type Monthly = {
  currency: string;
  month: string;
  incomeMinor: Minor;
  spentMinor: Minor;
  savedMinor: Minor;
  topCategories: Array<{ name: string; amountMinor: Minor; icon?: string; color?: string }>;
  biggest?: { title: string; amountMinor: Minor };
  noSpendDays?: number;
  vsLastMonthPct?: number;
};

export const monthlyReport = defineWidget<Monthly>({
  domain: 'insights',
  name: 'monthlyReport',
  title: 'Monthly report',
  description:
    'The month in review: income, spending, savings, top categories, biggest purchase and no-spend days.',
  examples: [
    {
      currency: CUR,
      month: 'October 2026',
      incomeMinor: 10_200_000,
      spentMinor: 3_904_000,
      savedMinor: 6_296_000,
      topCategories: [
        { name: 'Food & dining', amountMinor: 1_120_000, icon: '🍔', color: '#9D4A05' },
        { name: 'Shopping', amountMinor: 980_000, icon: '🛍️', color: '#8E456F' },
        { name: 'Groceries', amountMinor: 820_000, icon: '🥦', color: '#347454' },
      ],
      biggest: { title: 'IndiGo — BLR → GOI', amountMinor: 812_000 },
      noSpendDays: 5,
      vsLastMonthPct: -0.07,
    },
  ],
  empty: {
    currency: CUR,
    month: 'This month',
    incomeMinor: 0,
    spentMinor: 0,
    savedMinor: 0,
    topCategories: [],
  },
  render: (d, k) => {
    const cats = k.arr(d.topCategories);
    if (
      !k.num(d.incomeMinor) &&
      !k.num(d.spentMinor) &&
      !k.num(d.savedMinor) &&
      !cats.length &&
      !d.biggest &&
      d.noSpendDays === undefined &&
      d.vsLastMonthPct === undefined
    )
      return k.page(
        k.header('Report', d.month),
        k.empty('No activity this month', undefined, 'calendar'),
      );
    return k.page(
      k.header('Monthly report', d.month),
      k.hero({
        label: 'Saved this month',
        value: k.money(d.savedMinor, d.currency),
        tone: k.toneOf(k.num(d.savedMinor)),
        sub: k.num(d.incomeMinor)
          ? k.percent(k.num(d.savedMinor) / k.num(d.incomeMinor)) + ' of income'
          : 'No income recorded',
        aside: k.tile(k.icon('wallet', 20), undefined, 42),
      }),
      k.stats(
        [
          { label: 'Income', value: k.money(d.incomeMinor, d.currency), tone: 'income' },
          {
            label: 'Spent',
            value: k.money(d.spentMinor, d.currency),
            tone: 'expense',
            delta: d.vsLastMonthPct,
            goodWhen: 'down',
          },
        ],
        105,
      ),
      cats.length
        ? k.section(
            'Top categories',
            k.card(
              k.barList({
                items: cats.map((c) => ({
                  label: c.name,
                  value: k.num(c.amountMinor),
                  lead: k.categoryGlyph(c.name, c.icon, c.color, 30),
                })),
                limit: cats.length,
                tone: 'ink',
                currency: d.currency,
                title: 'Top categories',
              }),
            ),
          )
        : '',
      k.section(
        'Month highlights',
        k.list(
          [
            d.biggest
              ? k.row({
                  lead: k.tile(k.icon('receipt', 16)),
                  title: d.biggest.title,
                  sub: 'Biggest purchase',
                  value: k.money(d.biggest.amountMinor, d.currency),
                  valueTone: 'expense',
                })
              : '',
            d.noSpendDays !== undefined
              ? k.row({
                  lead: k.tile(k.icon('calendar', 16)),
                  title: 'No-spend days',
                  value: k.number(d.noSpendDays),
                })
              : '',
          ].filter(Boolean),
        ),
      ),
    );
  },
});

type Peers = {
  currency: string;
  items: Array<{
    category: string;
    youMinor: Minor;
    typicalMinor: Minor;
    icon?: string;
    color?: string;
  }>;
};

export const vsTypical = defineWidget<Peers>({
  domain: 'insights',
  name: 'vsTypical',
  title: 'You vs your usual',
  description: 'This month per category against your own 6-month typical, as grouped columns.',
  examples: [
    {
      currency: CUR,
      items: [
        { category: 'Food', youMinor: 845_000, typicalMinor: 1_050_000 },
        { category: 'Groceries', youMinor: 910_000, typicalMinor: 820_000 },
        { category: 'Transport', youMinor: 436_500, typicalMinor: 390_000 },
        { category: 'Shopping', youMinor: 1_420_000, typicalMinor: 960_000 },
        { category: 'Bills', youMinor: 620_000, typicalMinor: 610_000 },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Insights', 'You vs usual'),
        k.empty('Not enough history', undefined, 'trend'),
      );
    const differences = items
      .map((item) => ({
        item,
        diff: k.num(item.youMinor) - k.num(item.typicalMinor),
      }))
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    return k.page(
      k.header('Insights', 'This month vs your usual'),
      k.section(
        'Spending compared',
        k.card(
          k.columns({
            labels: items.map((i) => i.category),
            series: [
              { name: 'Usual', values: items.map((i) => k.num(i.typicalMinor)), tone: 1 },
              { name: 'This month', values: items.map((i) => k.num(i.youMinor)), tone: 'ink' },
            ],
            currency: d.currency,
            title: 'This month vs usual by category',
          }),
        ),
      ),
      k.section(
        'Difference by category',
        k.list(
          differences.map(({ item, diff }) =>
            k.row({
              lead: k.categoryGlyph(item.category, item.icon, item.color, 30),
              title: item.category,
              sub:
                k.money(item.youMinor, d.currency) +
                ' now · ' +
                k.money(item.typicalMinor, d.currency) +
                ' usual',
              value: k.money(diff, d.currency, { sign: true }),
              valueTone: diff > 0 ? 'expense' : diff < 0 ? 'income' : null,
            }),
          ),
        ),
      ),
    );
  },
});

type Streaks = {
  items: Array<{ label: string; days: number; best: number; icon: string; active: boolean }>;
};

export const streaks = defineWidget<Streaks>({
  domain: 'insights',
  name: 'streaks',
  title: 'Streaks',
  description:
    'Good-habit streaks — no-spend days, staying under limits, logging daily — with personal bests.',
  examples: [
    {
      items: [
        { label: 'Logging every day', days: 23, best: 41, icon: 'flame', active: true },
        { label: 'Under food limit (weeks)', days: 4, best: 6, icon: 'target', active: true },
        { label: 'No-spend days in a row', days: 0, best: 3, icon: 'sun', active: false },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Insights', 'Streaks'),
        k.empty('No streaks yet', 'Log daily or stay under a limit to start one.', 'flame'),
      );
    return k.page(
      k.header('Insights', 'Streaks'),
      k.section(
        'Current vs personal best',
        k.card(
          items
            .map((s) =>
              k.meter({
                lead: k.tile(k.icon(s.icon, 16)),
                label: s.label,
                value: s.days,
                max: s.best,
                valueText: k.number(s.days),
                maxText: k.number(s.best),
                sub: s.active ? 'Active streak' : 'Not active',
                tone: s.active ? 'ink' : 'muted',
              }),
            )
            .join(''),
        ),
      ),
    );
  },
});

type Opps = {
  currency: string;
  items: Array<{
    title: string;
    detail: string;
    yearlyMinor: Minor;
    effort: 'easy' | 'medium' | 'hard';
  }>;
};

export const savingsOpportunities = defineWidget<Opps>({
  domain: 'insights',
  name: 'savingsOpportunities',
  title: 'Ways to save',
  description: 'Concrete savings opportunities ranked by yearly impact, with effort level.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          title: 'Cancel Cult.fit',
          detail: 'Unused for 47 days',
          yearlyMinor: 3_000_000,
          effort: 'easy',
        },
        {
          title: 'Cook two more dinners a week',
          detail: 'Swiggy averages ₹398 an order',
          yearlyMinor: 4_100_000,
          effort: 'medium',
        },
        {
          title: 'Switch to a yearly Spotify plan',
          detail: 'Save two months',
          yearlyMinor: 23_800,
          effort: 'easy',
        },
        {
          title: 'Move savings to a sweep FD',
          detail: '₹1.5L idle in savings at 3%',
          yearlyMinor: 450_000,
          effort: 'easy',
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Insights', 'Ways to save'),
        k.empty('Nothing obvious to cut', 'Your spending is already lean.', 'check'),
      );
    const total = k.sum(items.map((i) => i.yearlyMinor));
    return k.page(
      k.header(
        'Insights',
        'Ways to save',
        k.pill(k.plural(items.length, 'opportunity', 'opportunities')),
      ),
      k.hero({
        label: 'Potential annual savings',
        value: k.money(total, d.currency),
        tone: k.toneOf(total),
        aside: k.tile(k.icon('wallet', 20), undefined, 42),
      }),
      k.section(
        'Ranked by yearly impact',
        k.card(
          k.barList({
            items: items.map((i) => ({
              label: i.title,
              value: k.num(i.yearlyMinor),
              sub: i.detail + ' · ' + i.effort + ' effort',
              tone: 'ink',
            })),
            currency: d.currency,
            title: 'Yearly savings by opportunity',
            limit: items.length,
          }),
        ),
      ),
    );
  },
});

type Achieve = {
  items: Array<{ title: string; earnedAt?: number; icon: string; progress?: number }>;
};

export const achievements = defineWidget<Achieve>({
  domain: 'insights',
  name: 'achievements',
  title: 'Milestones reached',
  description: 'Money milestones earned and the next ones in progress.',
  examples: [
    {
      items: [
        { title: 'First ₹1L saved', earnedAt: Date.UTC(2026, 3, 2), icon: 'star' },
        { title: '3 months under all limits', earnedAt: Date.UTC(2026, 8, 30), icon: 'target' },
        { title: 'Emergency fund: 6 months', icon: 'shield', progress: 0.71 },
        { title: '100 days of logging', icon: 'flame', progress: 0.41 },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Insights', 'Milestones'),
        k.empty('Your first milestone is close', undefined, 'star'),
      );
    const earned = items.filter((a) => a.earnedAt);
    const remaining = items.filter((a) => !a.earnedAt);
    return k.page(
      k.header(
        'Insights',
        'Milestones',
        k.pill(earned.length + ' earned', earned.length ? 'income' : null),
      ),
      k.section(
        'Earned',
        k.list(
          earned.map((a) =>
            k.row({
              lead: k.tile(k.icon(a.icon, 16)),
              title: a.title,
              sub: k.date(a.earnedAt),
              value: 'Earned',
              valueTone: 'income',
            }),
          ),
        ),
      ),
      remaining.length
        ? k.section(
            'In progress',
            k.card(
              remaining
                .map((a) =>
                  k.meter({
                    lead: k.tile(k.icon(a.icon, 16)),
                    label: a.title,
                    value: a.progress ?? 0,
                    max: 1,
                    valueText: a.progress === undefined ? 'Not measured' : k.percent(a.progress),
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

type Checkup = { items: Array<{ label: string; done: boolean; sub?: string }> };

export const checkup = defineWidget<Checkup>({
  domain: 'insights',
  name: 'checkup',
  title: 'Monthly checkup',
  description: 'A checklist of money housekeeping for the month and what is left.',
  examples: [
    {
      items: [
        { label: 'Categorize all transactions', done: true },
        { label: 'Reconcile HDFC Savings', done: true, sub: 'Balanced on Nov 25' },
        { label: 'Settle up Goa trip', done: false, sub: '₹3,450 still owed to you' },
        { label: 'Review subscriptions', done: false, sub: '1 unused' },
        { label: 'Top up emergency fund', done: true },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Checkup', 'This month'),
        k.empty('Nothing to check', undefined, 'check'),
      );
    const done = items.filter((i) => i.done).length;
    return k.page(
      k.header(
        'Checkup',
        'This month',
        k.pill(done + '/' + items.length, done === items.length ? 'income' : null),
      ),
      k.hero({
        label: 'Tasks completed',
        value: done + ' of ' + items.length,
        sub:
          done === items.length
            ? 'Everything is complete'
            : k.plural(items.length - done, 'task') + ' left',
        chart: k.progress(done / items.length, done === items.length ? 'income' : 'ink'),
      }),
      k.section(
        'Checklist',
        k.list(
          items.map((i) =>
            k.row({
              lead: k.tile(k.icon(i.done ? 'check' : 'clock', 16)),
              title: i.label,
              sub: i.sub,
              value: i.done ? 'Done' : 'Open',
              valueTone: i.done ? 'income' : null,
            }),
          ),
        ),
      ),
    );
  },
});

// ---------- FinAI ----------

type Answer = {
  question: string;
  answer: string;
  figures?: Array<{ label: string; valueMinor: Minor; tone?: 'income' | 'expense' }>;
  chart?: { labels: string[]; valuesMinor: number[]; label: string };
  currency: string;
  followUps?: string[];
  sources?: string[];
};

export const answer = defineWidget<Answer>({
  domain: 'finai',
  name: 'answer',
  title: 'FinAI answer',
  description:
    'A FinAI answer card: the question, a plain-language answer, key figures, an optional chart and follow-ups.',
  examples: [
    {
      question: 'How much did I spend on food this year?',
      answer:
        'You spent ₹1.12L on food & dining in 2026 — 14% less than 2025, mostly from fewer delivery orders since August.',
      currency: CUR,
      figures: [
        { label: '2026', valueMinor: 11_200_000, tone: 'expense' },
        { label: '2025', valueMinor: 13_020_000 },
        { label: 'Monthly avg', valueMinor: 1_018_000 },
      ],
      chart: {
        labels: monthLabels(11),
        valuesMinor: series(11, 1_018_000, 0.25, 701),
        label: 'Food spending',
      },
      followUps: ['Which restaurants did I order from most?', 'Set a food limit of ₹9,000'],
      sources: ['412 transactions', 'Food & dining, Groceries excluded'],
    },
  ],
  empty: { question: '', answer: '', currency: CUR },
  render: (d, k) => {
    if (!d.answer)
      return k.page(
        k.header('FinAI', 'Ask about your money'),
        k.empty(
          'No answer yet',
          'Your answers can include key figures, a chart and follow-up questions.',
          'spark',
        ),
      );
    return k.page(
      k.header('FinAI answer', d.question || 'Your answer'),
      k.card(
        '<div style="display:flex;align-items:flex-start;gap:10px">' +
          k.tile(k.icon('spark', 16)) +
          '<p class="grow" style="margin:0;white-space:pre-wrap">' +
          k.esc(d.answer) +
          '</p></div>',
      ),
      k.arr(d.figures).length
        ? k.stats(
            d.figures!.map((f) => ({
              label: f.label,
              value: k.money(f.valueMinor, d.currency),
              tone: f.tone,
            })),
          )
        : '',
      d.chart && k.arr(d.chart.labels).length
        ? k.section(
            d.chart.label,
            k.card(
              k.columns({
                labels: d.chart.labels,
                series: [{ name: d.chart.label, values: d.chart.valuesMinor, tone: 'ink' }],
                currency: d.currency,
                height: 160,
                title: d.chart.label,
              }),
            ),
          )
        : '',
      k.arr(d.sources).length ? k.note('Based on ' + d.sources!.join(' · ')) : '',
      k.section(
        'Ask a follow-up',
        k.arr(d.followUps).length ? k.actions(...d.followUps!.map((q) => k.ask(q, q))) : '',
      ),
    );
  },
});

type Plan = {
  currency: string;
  title: string;
  incomeMinor: Minor;
  rows: Array<{
    category: string;
    currentMinor: Minor;
    suggestedMinor: Minor;
    icon?: string;
    color?: string;
  }>;
  note?: string;
};

export const plan = defineWidget<Plan>({
  domain: 'finai',
  name: 'plan',
  title: 'FinAI spending plan',
  description:
    'A suggested monthly plan per category against current spending, with what it frees up.',
  examples: [
    {
      currency: CUR,
      title: 'Plan to save ₹15,000 more a month',
      incomeMinor: 9_500_000,
      rows: [
        { category: 'Food & dining', currentMinor: 1_120_000, suggestedMinor: 800_000 },
        { category: 'Shopping', currentMinor: 1_420_000, suggestedMinor: 900_000 },
        { category: 'Transport', currentMinor: 436_500, suggestedMinor: 380_000 },
        { category: 'Entertainment', currentMinor: 380_000, suggestedMinor: 250_000 },
        { category: 'Subscriptions', currentMinor: 445_500, suggestedMinor: 195_500 },
      ],
      note: 'Keeps groceries, bills and rent unchanged.',
    },
  ],
  empty: { currency: CUR, title: 'Plan', incomeMinor: 0, rows: [] },
  render: (d, k) => {
    const rows = k.arr(d.rows);
    if (!rows.length)
      return k.page(
        k.header('FinAI', 'Plan'),
        k.empty('No plan yet', 'Ask FinAI to build a spending plan.', 'spark'),
      );
    const freed = k.sum(rows.map((r) => k.num(r.currentMinor) - k.num(r.suggestedMinor)));
    return k.page(
      k.header('FinAI plan', d.title),
      k.stats(
        [
          { label: 'Monthly income', value: k.money(d.incomeMinor, d.currency) },
          {
            label: 'Monthly savings change',
            value: k.money(freed, d.currency, { sign: true }),
            tone: k.toneOf(freed),
          },
        ],
        105,
      ),
      k.section(
        'Suggested category limits',
        k.list(
          rows.map((r) => {
            const diff = k.num(r.suggestedMinor) - k.num(r.currentMinor);
            return k.row({
              lead: k.categoryGlyph(r.category, r.icon, r.color, 30),
              title: r.category,
              sub: k.money(r.currentMinor, d.currency) + ' now',
              html:
                '<div class="sub">' +
                k.text(
                  k.money(diff, d.currency, { sign: true }) + ' change',
                  diff < 0 ? 'income' : diff > 0 ? 'expense' : null,
                ) +
                '</div>',
              value: k.money(r.suggestedMinor, d.currency),
              valueSub: 'plan',
            });
          }),
        ),
      ),
      d.note ? k.note(d.note) : '',
      k.actions(k.ask('Apply as category limits', 'Apply this plan as my category limits.')),
    );
  },
});

type WhatIf = {
  currency: string;
  scenario: string;
  months: string[];
  baselineMinor: number[];
  scenarioMinor: number[];
  deltaMinor: Minor;
};

export const whatIf = defineWidget<WhatIf>({
  domain: 'finai',
  name: 'whatIf',
  title: 'What if…',
  description:
    'A scenario projection: your savings on the current path versus with a change, over the next year.',
  examples: [
    {
      currency: CUR,
      scenario: 'If I invest ₹10,000 more a month at 10%',
      months: monthLabels(12),
      baselineMinor: walk(12, 25_000_000, 5_000_000, 0, 1),
      scenarioMinor: walk(12, 25_000_000, 5_000_000, 0, 1).map(
        (v, i) => v + Math.round(1_000_000 * (i + 1) * (1 + 0.004 * i)),
      ),
      deltaMinor: 12_640_000,
    },
  ],
  empty: {
    currency: CUR,
    scenario: '',
    months: [],
    baselineMinor: [],
    scenarioMinor: [],
    deltaMinor: 0,
  },
  render: (d, k) => {
    if (!k.arr(d.months).length)
      return k.page(
        k.header('FinAI', 'What if'),
        k.empty(
          'Try a what-if',
          'Compare a change in saving or spending with your current path.',
          'spark',
        ),
      );
    return k.page(
      k.header('FinAI · What if', d.scenario),
      k.hero({
        label: 'Difference after ' + d.months.length + ' months',
        value: k.money(d.deltaMinor, d.currency, { sign: true }),
        tone: k.toneOf(k.num(d.deltaMinor)),
      }),
      k.section(
        'Projected savings',
        k.card(
          k.lineChart({
            labels: d.months,
            series: [
              { name: 'Current path', values: d.baselineMinor, tone: 'muted', dashed: true },
              { name: 'With change', values: d.scenarioMinor, tone: 'ink' },
            ],
            currency: d.currency,
            area: false,
            zero: false,
            title: 'Projected savings',
          }),
        ),
      ),
    );
  },
});

type Actions = { items: Array<{ title: string; detail?: string; prompt: string; done?: boolean }> };

export const actionItems = defineWidget<Actions>({
  domain: 'finai',
  name: 'actions',
  title: 'Suggested actions',
  description: 'Next steps FinAI suggests, each one a tap away from asking the assistant to do it.',
  examples: [
    {
      items: [
        {
          title: 'Remind Kabir about ₹1,200',
          detail: 'Goa trip · 9 days',
          prompt: 'Remind Kabir about what he owes in Goa trip',
        },
        {
          title: 'Pause Cult.fit',
          detail: 'Unused 47 days',
          prompt: 'Pause my Cult.fit recurring payment',
        },
        {
          title: 'Move ₹20,000 to Japan trip',
          detail: 'You are ₹10,400 behind',
          prompt: 'Contribute ₹20,000 to my Japan trip goal',
        },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('FinAI', 'Suggested actions'),
        k.empty('Nothing needs doing', 'You are on top of things.', 'check'),
      );
    const pending = items.filter((a) => !a.done);
    const done = items.filter((a) => a.done);
    return k.page(
      k.header('FinAI', 'Suggested actions', k.pill(k.plural(pending.length, 'open action'))),
      pending.length
        ? k.section(
            'Next steps',
            k.list(
              pending.map((a) =>
                k.row({
                  lead: k.tile(k.icon('spark', 16)),
                  title: a.title,
                  sub: a.detail,
                  html: k.actions(k.ask('Do it', a.prompt)),
                }),
              ),
            ),
          )
        : '',
      k.section(
        'Completed',
        k.list(
          done.map((a) =>
            k.row({
              lead: k.tile(k.icon('check', 16)),
              title: a.title,
              sub: a.detail,
              value: 'Done',
              valueTone: 'income',
            }),
          ),
        ),
      ),
    );
  },
});

type Quick = {
  currency: string;
  greeting: string;
  tiles: Array<{ label: string; valueMinor: Minor; tone?: 'income' | 'expense' }>;
  line: string;
};

export const briefing = defineWidget<Quick>({
  domain: 'finai',
  name: 'briefing',
  title: 'Daily briefing',
  description:
    'A short morning briefing: yesterday’s spend, what is due, balance and one line of advice.',
  examples: [
    {
      currency: CUR,
      greeting: 'Good morning',
      line: 'Rent is due Monday — HDFC Savings has plenty to cover it. You have ₹3,970 left in Food for the week.',
      tiles: [
        { label: 'Spent yesterday', valueMinor: 186_000, tone: 'expense' },
        { label: 'Due this week', valueMinor: 3_311_900 },
        { label: 'Balance', valueMinor: 18_742_300 },
      ],
    },
  ],
  empty: { currency: CUR, greeting: 'Hello', tiles: [], line: '' },
  render: (d, k) => {
    const tiles = k.arr(d.tiles);
    if (!tiles.length && !d.line)
      return k.page(
        k.header('FinAI', 'Daily briefing'),
        k.empty(
          'No briefing yet',
          'A daily snapshot will appear when there is activity to review.',
          'sun',
        ),
      );
    return k.page(
      k.header('FinAI · Daily briefing', d.greeting),
      d.line
        ? k.section(
            'What to know',
            k.card(
              '<div style="display:flex;align-items:flex-start;gap:10px">' +
                k.tile(k.icon('sun', 16)) +
                '<div class="grow">' +
                k.esc(d.line) +
                '</div></div>',
            ),
          )
        : '',
      k.section(
        'Your snapshot',
        k.stats(
          tiles.map((t) => ({
            label: t.label,
            value: k.money(t.valueMinor, d.currency),
            tone: t.tone,
          })),
          105,
        ),
      ),
    );
  },
});

// ---------- Settings ----------

/** Linked to `finapp.personal.profile.get`. */
type ProfileData = {
  id?: string;
  displayName?: string;
  username?: string;
  avatarDataUri?: string | null;
  defaultCurrency?: string;
  timezone?: string;
  defaultAccountId?: string | null;
  defaultAccountName?: string;
  defaultExpenseCategoryId?: string | null;
  defaultExpenseCategoryName?: string;
  defaultExpenseCategoryIcon?: string;
  defaultExpenseCategoryColor?: string;
  defaultIncomeCategoryId?: string | null;
  defaultIncomeCategoryName?: string;
  defaultIncomeCategoryIcon?: string;
  defaultIncomeCategoryColor?: string;
  accent?: string;
} | null;

export const profileSettings = defineWidget<ProfileData>({
  domain: 'settings',
  name: 'profile',
  title: 'Your profile',
  description:
    'Your name, username, default currency, timezone and the defaults used when adding transactions.',
  examples: [
    {
      id: 'me',
      displayName: 'Neha Kapoor',
      username: 'neha',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      defaultAccountId: 'a1',
      defaultAccountName: 'HDFC Savings',
      defaultExpenseCategoryId: 'c1',
      defaultExpenseCategoryName: 'Food & dining',
      defaultExpenseCategoryIcon: '🍔',
      defaultExpenseCategoryColor: '#9D4A05',
      defaultIncomeCategoryId: null,
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.displayName)
      return k.page(
        k.header('Settings', 'Your profile'),
        k.empty('Profile unavailable', 'Sign in again to load your profile.', 'user'),
      );
    return k.page(
      k.header('Settings', 'Your profile'),
      k.card(
        '<div style="display:flex;gap:14px;align-items:center">' +
          k.avatar(d.displayName, 48, d.avatarDataUri) +
          '<div class="grow"><h3>' +
          k.esc(d.displayName) +
          '</h3><div class="sub">' +
          k.esc(d.username ? '@' + d.username : 'No username yet') +
          '</div></div></div>',
      ),
      k.section(
        'Preferences',
        k.card(
          k.kv([
            ['Currency', k.esc(d.defaultCurrency || '—')],
            ['Timezone', k.esc(d.timezone || '—')],
            d.accent ? ['Accent', k.esc(d.accent)] : null,
          ]),
        ),
      ),
      k.section(
        'Defaults for new transactions',
        k.list([
          k.row({
            lead: k.tile(k.icon('wallet', 16)),
            title: 'Account',
            value: d.defaultAccountName || (d.defaultAccountId ? 'Set' : 'Not set'),
          }),
          k.row({
            lead: k.categoryGlyph(
              d.defaultExpenseCategoryName,
              d.defaultExpenseCategoryIcon,
              d.defaultExpenseCategoryColor,
            ),
            title: 'Expense category',
            value: d.defaultExpenseCategoryName || (d.defaultExpenseCategoryId ? 'Set' : 'Not set'),
          }),
          k.row({
            lead: k.categoryGlyph(
              d.defaultIncomeCategoryName,
              d.defaultIncomeCategoryIcon,
              d.defaultIncomeCategoryColor,
            ),
            title: 'Income category',
            value: d.defaultIncomeCategoryName || (d.defaultIncomeCategoryId ? 'Set' : 'Not set'),
          }),
        ]),
      ),
    );
  },
});

type Privacy = {
  showOnline?: boolean;
  showActive?: boolean;
  showLastSeen?: boolean;
  discoverable?: boolean;
  readReceipts?: boolean;
  allowFriendRequests?: boolean;
  friendRequests?: 'everyone' | 'nobody';
  shareActivity?: boolean;
  signInAlerts?: boolean;
  deletionRequestedAt?: number;
};

export const privacy = defineWidget<Privacy>({
  domain: 'settings',
  name: 'privacy',
  title: 'Privacy',
  description:
    'Who can find you and see your status: discoverability, online status, last seen and read receipts.',
  examples: [
    {
      discoverable: true,
      showOnline: true,
      showLastSeen: false,
      readReceipts: true,
      allowFriendRequests: true,
      shareActivity: false,
    },
  ],
  empty: {},
  render: (d, k) => {
    const discovery: Array<[string, boolean | undefined, string]> = [
      ['People search', d.discoverable, 'Exact username or email can still find your profile'],
      [
        'Friend requests',
        d.friendRequests ? d.friendRequests === 'everyone' : d.allowFriendRequests,
        'Anyone can send you a request when this is on',
      ],
    ];
    const visibility: Array<[string, boolean | undefined, string]> = [
      ['Online status', d.showActive ?? d.showOnline, 'Friends see when you are active'],
      ['Last seen', d.showLastSeen, 'Friends see when you were last active'],
      ['Read receipts', d.readReceipts, 'Others see when you read messages'],
      ['Group activity', d.shareActivity, 'Group members see your recent activity'],
    ];
    const rows = (items: typeof discovery) =>
      k.list(
        items.flatMap(([title, enabled, sub]) =>
          enabled === undefined ? [] : [k.row({ title, sub, value: enabled ? 'On' : 'Off' })],
        ),
      );
    const discoveryRows = rows(discovery);
    const visibilityRows = rows(visibility);
    return k.page(
      k.header('Settings', 'Privacy'),
      !discoveryRows && !visibilityRows && d.signInAlerts === undefined && !d.deletionRequestedAt
        ? k.empty(
            'No privacy settings to show',
            'Open Finapp to review your current preferences.',
            'eye',
          )
        : '',
      k.section('Who can find you', discoveryRows),
      k.section('What people can see', visibilityRows),
      k.section(
        'Account',
        k.list(
          [
            d.signInAlerts !== undefined
              ? k.row({ title: 'New-device alerts', value: d.signInAlerts ? 'On' : 'Off' })
              : '',
            d.deletionRequestedAt
              ? k.row({
                  title: 'Deletion requested',
                  sub: k.date(d.deletionRequestedAt),
                  value: 'Pending',
                  valueTone: 'warn',
                })
              : '',
          ].filter(Boolean),
        ),
      ),
    );
  },
});

type Connected = {
  items: Array<{
    client: string;
    scopes: string[];
    connectedAt: number;
    lastUsedAt?: number;
    calls?: number;
  }>;
};

export const connectedApps = defineWidget<Connected>({
  domain: 'settings',
  name: 'connectedApps',
  title: 'Connected AI apps',
  description: 'AI clients connected to FinApp over MCP, with permissions and recent use.',
  examples: [
    {
      items: [
        {
          client: 'Claude',
          scopes: ['read', 'write:finance', 'write:groups'],
          connectedAt: daysAgo(40),
          lastUsedAt: daysAgo(0),
          calls: 214,
        },
        {
          client: 'ChatGPT',
          scopes: ['read'],
          connectedAt: daysAgo(12),
          lastUsedAt: daysAgo(3),
          calls: 31,
        },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Settings', 'Connected apps'),
        k.empty(
          'No AI apps connected',
          'Connect Claude or ChatGPT to FinApp from Settings → AI.',
          'link',
        ),
      );
    return k.page(
      k.header('Settings', 'Connected AI apps', k.pill(k.plural(items.length, 'connection'))),
      k.section(
        'Access and recent use',
        k.list(
          items.map((a) =>
            k.row({
              lead: k.tile(k.icon('link', 16)),
              title: a.client,
              sub:
                'Connected ' +
                k.date(a.connectedAt, 'day') +
                (a.lastUsedAt ? ' · used ' + k.ago(a.lastUsedAt) : ''),
              html: k.arr(a.scopes).length
                ? '<div class="chips" style="margin-top:6px">' +
                  a.scopes
                    .map((s) => k.pill(s, /^(?:finapp:)?write(?:[:.]|$)/.test(s) ? 'warn' : null))
                    .join('') +
                  '</div>'
                : '',
              value: a.calls !== undefined ? k.number(a.calls) : undefined,
              valueSub: 'calls',
            }),
          ),
        ),
      ),
    );
  },
});

type Export = {
  lastExportAt?: number;
  format?: string;
  rows?: number;
  sizeKb?: number;
  includes: string[];
};

export const dataExport = defineWidget<Export>({
  domain: 'settings',
  name: 'dataExport',
  title: 'Data export',
  description: 'What a FinApp export contains and when you last downloaded one.',
  examples: [
    {
      lastExportAt: daysAgo(21),
      format: 'ZIP (CSV + JSON)',
      rows: 4182,
      sizeKb: 812,
      includes: [
        'Transactions',
        'Accounts',
        'Categories & limits',
        'Goals',
        'Recurring rules',
        'Groups & settlements',
      ],
    },
  ],
  empty: { includes: [] },
  render: (d, k) => {
    const includes = k.arr(d.includes);
    if (
      !includes.length &&
      !d.lastExportAt &&
      !d.format &&
      d.rows === undefined &&
      d.sizeKb === undefined
    )
      return k.page(
        k.header('Settings', 'Export'),
        k.empty('No exports yet', 'Export everything from Settings → Data.', 'download'),
      );
    return k.page(
      k.header('Settings', 'Data export'),
      k.hero({
        label: 'Last export',
        value: d.lastExportAt ? k.date(d.lastExportAt) : 'Never',
        sub: d.format,
        aside: k.tile(k.icon('download', 20), undefined, 42),
      }),
      k.stats(
        [
          d.rows !== undefined ? { label: 'Rows', value: k.number(d.rows) } : null,
          d.sizeKb !== undefined ? { label: 'File size', value: k.number(d.sizeKb) + ' KB' } : null,
        ],
        105,
      ),
      k.section(
        'Included data',
        k.list(
          includes.map((title) =>
            k.row({ title, lead: k.tile(k.icon('check', 15), undefined, 28) }),
          ),
        ),
      ),
    );
  },
});

type Appearance = {
  theme: 'system' | 'light' | 'dark';
  accent: string;
  currencyFormat: string;
  weekStartsOn: string;
  language: string;
  haptics?: boolean;
  sounds?: boolean;
};

export const appearance = defineWidget<Appearance>({
  domain: 'settings',
  name: 'appearance',
  title: 'App preferences',
  description: 'Theme, accent, number format, week start, language, haptics and sounds.',
  examples: [
    {
      theme: 'dark',
      accent: 'Blue',
      currencyFormat: '₹1,23,456.00',
      weekStartsOn: 'Monday',
      language: 'English',
      haptics: true,
      sounds: false,
    },
  ],
  empty: {
    theme: 'system',
    accent: '',
    currencyFormat: '',
    weekStartsOn: 'Monday',
    language: 'English',
  },
  render: (d, k) =>
    !d.accent && !d.currencyFormat && d.haptics === undefined && d.sounds === undefined
      ? k.page(
          k.header('Settings', 'App preferences'),
          k.empty(
            'Default preferences',
            'Theme follows your device; nothing customised yet.',
            'gear',
          ),
        )
      : k.page(
          k.header('Settings', 'App preferences'),
          k.card(
            k.kv([
              ['Theme', k.esc(d.theme)],
              d.accent ? ['Accent', k.esc(d.accent)] : null,
              d.currencyFormat ? ['Numbers', k.esc(d.currencyFormat)] : null,
              ['Week starts', k.esc(d.weekStartsOn)],
              ['Language', k.esc(d.language)],
            ]),
          ),
          k.section(
            'Feedback',
            k.list(
              [
                d.haptics !== undefined
                  ? k.row({ title: 'Haptics', value: d.haptics ? 'On' : 'Off' })
                  : '',
                d.sounds !== undefined
                  ? k.row({ title: 'Sounds', value: d.sounds ? 'On' : 'Off' })
                  : '',
              ].filter(Boolean),
            ),
          ),
        ),
});

type Defaults = {
  currency: string;
  items: Array<{
    label: string;
    value: string;
    hint?: string;
    kind?: 'account' | 'category' | 'split' | 'reminder' | 'retention';
    icon?: string;
    color?: string;
  }>;
};

export const defaults = defineWidget<Defaults>({
  domain: 'settings',
  name: 'defaults',
  title: 'Defaults',
  description:
    'Defaults applied when you add things: account, categories, split method, reminders and Trash retention.',
  examples: [
    {
      currency: CUR,
      items: [
        { label: 'Default account', value: 'HDFC Savings', kind: 'account' },
        {
          label: 'Expense category',
          value: 'Food & dining',
          kind: 'category',
          icon: '🍔',
          color: '#9D4A05',
        },
        { label: 'Split method', value: 'Equally', hint: 'For new group expenses', kind: 'split' },
        { label: 'Payment reminders', value: 'After 7 days', kind: 'reminder' },
        { label: 'Trash retention', value: '30 days', kind: 'retention' },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Settings', 'Defaults'),
        k.empty('Using FinApp defaults', undefined, 'gear'),
      );
    return k.page(
      k.header('Settings', 'Defaults', d.currency ? k.pill(d.currency) : ''),
      k.section(
        'Applied to new activity',
        k.list(
          items.map((i) => {
            const icons = {
              account: 'wallet',
              split: 'split',
              reminder: 'bell',
              retention: 'trash',
            };
            return k.row({
              lead:
                i.kind === 'category'
                  ? k.categoryGlyph(i.value, i.icon, i.color)
                  : k.tile(k.icon(i.kind ? icons[i.kind] : 'gear', 16)),
              title: i.label,
              sub: i.hint,
              value: i.value,
            });
          }),
        ),
      ),
    );
  },
});

// ---------- Security ----------

type SecurityOverview = {
  score: number;
  checks: Array<{ label: string; done: boolean; sub?: string }>;
  lastSignInAt?: number;
  lastSignInPlace?: string;
};

export const securityOverview = defineWidget<SecurityOverview>({
  domain: 'security',
  name: 'overview',
  title: 'Security',
  description:
    'Account security at a glance: score, two-factor, app lock, recovery and last sign-in.',
  examples: [
    {
      score: 0.8,
      lastSignInAt: daysAgo(0, 8),
      lastSignInPlace: 'Bengaluru · Chrome on Windows',
      checks: [
        { label: 'Two-factor authentication', done: true, sub: 'Authenticator app' },
        { label: 'App lock', done: true, sub: 'Locks after 5 minutes away' },
        { label: 'Recovery codes saved', done: true },
        { label: 'Passkey', done: false, sub: 'Sign in without a password' },
        { label: 'Review connected apps', done: true },
      ],
    },
  ],
  empty: { score: 0, checks: [] },
  render: (d, k) => {
    const checks = k.arr(d.checks);
    if (!checks.length && !d.lastSignInAt && !d.lastSignInPlace && !d.score)
      return k.page(
        k.header('Security', 'Overview'),
        k.empty(
          'Security status unavailable',
          'Open Finapp to review your account safeguards.',
          'shield',
        ),
      );
    const done = checks.filter((c) => c.done).length;
    const tone = done === checks.length ? 'income' : 'warn';
    return k.page(
      k.header('Security', 'Overview'),
      checks.length || d.score
        ? k.hero({
            label: 'Security score',
            value: k.percent(d.score),
            sub: checks.length ? done + ' of ' + checks.length + ' safeguards complete' : '',
            aside: k.ring({ value: d.score, size: 86, tone, center: k.percent(d.score) }),
          })
        : '',
      k.section(
        'Safeguards',
        k.list(
          checks.map((c) =>
            k.row({
              lead: k.tile(k.icon(c.done ? 'check' : 'shield', 16)),
              title: c.label,
              sub: c.sub,
              value: c.done ? 'Complete' : 'Review',
              valueTone: c.done ? 'income' : 'warn',
            }),
          ),
        ),
      ),
      d.lastSignInAt || d.lastSignInPlace
        ? k.section(
            'Recent sign-in',
            k.list([
              k.row({
                lead: k.tile(k.icon('clock', 16)),
                title: d.lastSignInPlace || 'Last sign-in',
                sub: d.lastSignInAt ? k.date(d.lastSignInAt, 'datetime') : undefined,
                value: d.lastSignInAt ? k.ago(d.lastSignInAt) : undefined,
              }),
            ]),
          )
        : '',
    );
  },
});

type Devices = {
  items: Array<{
    name: string;
    kind: 'phone' | 'laptop' | 'tablet' | 'browser';
    place?: string;
    lastActiveAt: number;
    current?: boolean;
  }>;
};

export const devices = defineWidget<Devices>({
  domain: 'security',
  name: 'devices',
  title: 'Signed-in devices',
  description:
    'Devices and browsers signed in to your account, with where and when they were last active.',
  examples: [
    {
      items: [
        {
          name: 'Chrome on Windows',
          kind: 'browser',
          place: 'Bengaluru',
          lastActiveAt: daysAgo(0, 10),
          current: true,
        },
        { name: 'Pixel 9', kind: 'phone', place: 'Bengaluru', lastActiveAt: daysAgo(0, 9) },
        { name: 'iPad Air', kind: 'tablet', place: 'Mysuru', lastActiveAt: daysAgo(18) },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(k.header('Security', 'Devices'), k.empty('No devices', undefined, 'device'));
    const sorted = items
      .slice()
      .sort(
        (a, b) =>
          Number(Boolean(b.current)) - Number(Boolean(a.current)) ||
          b.lastActiveAt - a.lastActiveAt,
      );
    return k.page(
      k.header('Security', 'Signed-in devices', k.pill(k.plural(items.length, 'device'))),
      k.list(
        sorted.map((x) =>
          k.row({
            lead: k.tile(
              k.icon(
                x.kind === 'phone' || x.kind === 'tablet'
                  ? 'device'
                  : x.kind === 'laptop'
                    ? 'laptop'
                    : 'globe',
                16,
              ),
            ),
            title: x.name,
            badge: x.current ? k.pill('This device') : '',
            sub: x.place,
            value: k.ago(x.lastActiveAt),
            valueSub: 'last active',
          }),
        ),
      ),
    );
  },
});

type Logins = {
  matrix: number[][];
  events: Array<{ at: number; place: string; method: string; ok: boolean }>;
};
const loginRows = [0, 1, 2, 3, 4, 5, 6].map((r) =>
  Array.from({ length: 24 }, (_, h) =>
    h >= 8 && h <= 23 ? ((r * 7 + h * 3) % 5 === 0 ? 2 : (r + h) % 4 === 0 ? 1 : 0) : 0,
  ),
);

export const loginActivity = defineWidget<Logins>({
  domain: 'security',
  name: 'loginActivity',
  title: 'Sign-in activity',
  description:
    'When you sign in (weekday × hour heatmap) and the latest sign-in attempts, including failures.',
  examples: [
    {
      matrix: loginRows,
      events: [
        { at: daysAgo(0, 8), place: 'Bengaluru', method: 'Passkey', ok: true },
        { at: daysAgo(2, 3), place: 'Unknown (VPN)', method: 'Password', ok: false },
        { at: daysAgo(3, 21), place: 'Bengaluru', method: 'Password + 2FA', ok: true },
      ],
    },
  ],
  empty: { matrix: [], events: [] },
  render: (d, k) => {
    const events = k.arr(d.events);
    const matrix = k.arr(d.matrix);
    if (!events.length && !matrix.length)
      return k.page(
        k.header('Security', 'Sign-ins'),
        k.empty('No sign-in history', undefined, 'lock'),
      );
    const failed = events.filter((e) => !e.ok).length;
    return k.page(
      k.header(
        'Security',
        'Sign-in activity',
        failed ? k.pill(k.plural(failed, 'failed attempt'), 'expense') : '',
      ),
      matrix.length
        ? k.section(
            'When sign-ins occur',
            k.card(
              k.heatmap({
                rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                cols: Array.from({ length: 24 }, (_, h) => String(h)),
                values: matrix,
                format: 'number',
                colStride: 3,
                tone: 'ink',
                title: 'Sign-ins by weekday and hour',
              }),
            ),
          )
        : '',
      k.section(
        'Recent attempts',
        k.list(
          events.map((e) =>
            k.row({
              lead: k.tile(k.icon(e.ok ? 'check' : 'alert', 16)),
              title: e.ok ? 'Signed in' : 'Failed sign-in',
              sub: e.place + ' · ' + e.method + ' · ' + k.date(e.at, 'datetime'),
              value: e.ok ? 'Success' : 'Failed',
              valueTone: e.ok ? 'income' : 'expense',
            }),
          ),
        ),
      ),
    );
  },
});

/** `finapp.personal.security.get` supplies 2FA and authenticator status, not local app lock settings. */
type Lock = {
  appLockEnabled?: boolean;
  lockAfterMinutes?: number;
  biometrics?: boolean;
  mfaEnabled?: boolean;
  mfaMethod?: string;
  hideBalances?: boolean;
  twoFactorEnabled?: boolean;
  authenticator?: {
    available?: boolean;
    totp: boolean;
    totpSince?: number | null;
    recoveryTotal?: number;
    recoveryRemaining?: number;
    recoveryCreatedAt?: number | null;
  } | null;
};

export const lockSettings = defineWidget<Lock>({
  domain: 'security',
  name: 'lock',
  title: 'App lock & 2FA',
  description: 'App lock timing, biometrics, two-factor method and balance hiding.',
  examples: [
    {
      appLockEnabled: true,
      lockAfterMinutes: 5,
      biometrics: true,
      mfaEnabled: true,
      mfaMethod: 'Authenticator app',
      hideBalances: false,
    },
  ],
  empty: {},
  render: (d, k) => {
    const mfa = d.twoFactorEnabled ?? d.mfaEnabled;
    const auth = d.authenticator;
    const deviceSettings: Array<[string, boolean | undefined, string?]> = [
      [
        'App lock',
        d.appLockEnabled,
        d.lockAfterMinutes !== undefined
          ? 'After ' + k.plural(d.lockAfterMinutes, 'minute') + ' away'
          : undefined,
      ],
      ['Biometric unlock', d.biometrics],
      ['Hide balances on open', d.hideBalances],
    ];
    const deviceRows = deviceSettings.flatMap(([title, enabled, sub]) =>
      enabled === undefined ? [] : [k.row({ title, sub, value: enabled ? 'On' : 'Off' })],
    );
    if (!deviceRows.length && mfa === undefined && !auth)
      return k.page(
        k.header('Security', 'App lock & 2FA'),
        k.empty(
          'Security settings unavailable',
          'Open Finapp to check your sign-in and app lock settings.',
          'lock',
        ),
      );
    return k.page(
      k.header('Security', 'App lock & 2FA'),
      k.section(
        'Sign-in safeguards',
        k.list(
          [
            mfa !== undefined
              ? k.row({
                  lead: k.tile(k.icon('shield', 16)),
                  title: 'Two-factor authentication',
                  sub: d.mfaMethod,
                  value: mfa ? 'On' : 'Off',
                  valueTone: mfa ? 'income' : null,
                })
              : '',
            auth
              ? k.row({
                  lead: k.tile(k.icon('lock', 16)),
                  title: 'Authenticator app',
                  sub: auth.totpSince ? 'Enabled ' + k.date(auth.totpSince) : undefined,
                  value: auth.totp ? 'On' : auth.available === false ? 'Unavailable' : 'Off',
                  valueTone: auth.totp ? 'income' : null,
                })
              : '',
            auth?.recoveryRemaining !== undefined
              ? k.row({
                  lead: k.tile(k.icon('receipt', 16)),
                  title: 'Recovery codes left',
                  sub: auth.recoveryCreatedAt
                    ? 'Generated ' + k.date(auth.recoveryCreatedAt)
                    : undefined,
                  value:
                    k.number(auth.recoveryRemaining) +
                    (auth.recoveryTotal !== undefined ? ' / ' + k.number(auth.recoveryTotal) : ''),
                  valueTone: auth.recoveryRemaining <= 2 ? 'warn' : null,
                })
              : '',
          ].filter(Boolean),
        ),
      ),
      k.section('On this device', k.list(deviceRows)),
    );
  },
});

type Recovery = {
  codesLeft: number;
  codesTotal: number;
  generatedAt?: number;
  recoveryEmail?: string;
};

export const recovery = defineWidget<Recovery>({
  domain: 'security',
  name: 'recovery',
  title: 'Account recovery',
  description: 'Recovery codes remaining and the recovery email on file.',
  examples: [
    {
      codesLeft: 7,
      codesTotal: 10,
      generatedAt: Date.UTC(2026, 1, 12),
      recoveryEmail: 'n•••@gmail.com',
    },
  ],
  empty: { codesLeft: 0, codesTotal: 0 },
  render: (d, k) => {
    const tone = d.codesLeft <= 2 ? 'expense' : d.codesLeft <= 4 ? 'warn' : 'ink';
    const details = k.kv([
      d.generatedAt ? ['Generated', k.esc(k.date(d.generatedAt))] : null,
      d.recoveryEmail ? ['Recovery email', k.esc(d.recoveryEmail)] : null,
    ]);
    return k.page(
      k.header('Security', 'Account recovery'),
      d.codesTotal
        ? k.hero({
            label: 'Recovery codes remaining',
            value: k.number(d.codesLeft) + ' / ' + k.number(d.codesTotal),
            tone,
            aside: k.tile(k.icon('shield', 20), undefined, 42),
            chart: k.progress(d.codesLeft / d.codesTotal, tone),
          })
        : k.empty(
            'No recovery codes',
            'Generate recovery codes in Finapp to help you get back in.',
            'shield',
          ),
      k.section('Recovery details', details ? k.card(details) : ''),
    );
  },
});

type Alerts = {
  items: Array<{
    title: string;
    at: number;
    severity: 'info' | 'warn' | 'critical';
    detail?: string;
  }>;
};

export const securityAlerts = defineWidget<Alerts>({
  domain: 'security',
  name: 'alerts',
  title: 'Security alerts',
  description:
    'Recent security events: new devices, password changes, failed sign-ins and new app connections.',
  examples: [
    {
      items: [
        {
          title: 'Failed sign-in from a new location',
          at: daysAgo(2, 3),
          severity: 'critical',
          detail: 'Unknown (VPN) · blocked by 2FA',
        },
        { title: 'ChatGPT connected with read access', at: daysAgo(12), severity: 'info' },
        { title: 'New device: Pixel 9', at: daysAgo(30), severity: 'warn', detail: 'Bengaluru' },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Security', 'Alerts'),
        k.empty('No security alerts', 'Nothing unusual on your account.', 'shield'),
      );
    const critical = items.filter((a) => a.severity === 'critical').length;
    return k.page(
      k.header('Security', 'Alerts', critical ? k.pill(critical + ' critical', 'expense') : ''),
      k.section(
        'Recent events',
        k.card(
          k.timeline(
            items
              .slice()
              .sort((a, b) => b.at - a.at)
              .map((a) => ({
                title: a.title,
                time: k.date(a.at, 'day'),
                sub: [
                  a.severity === 'critical'
                    ? 'Critical'
                    : a.severity === 'warn'
                      ? 'Warning'
                      : 'Info',
                  a.detail,
                  k.ago(a.at),
                ]
                  .filter(Boolean)
                  .join(' · '),
                tone:
                  a.severity === 'critical' ? 'expense' : a.severity === 'warn' ? 'warn' : 'ink',
                icon: a.severity === 'info' ? 'info' : 'alert',
              })),
          ),
        ),
      ),
    );
  },
});

export const insightWidgets = [
  feed,
  healthScore,
  monthlyReport,
  vsTypical,
  streaks,
  savingsOpportunities,
  achievements,
  checkup,
];
export const finaiWidgets = [answer, plan, whatIf, actionItems, briefing];
export const settingsWidgets = [
  profileSettings,
  privacy,
  connectedApps,
  dataExport,
  appearance,
  defaults,
];
export const securityWidgets = [
  securityOverview,
  devices,
  loginActivity,
  lockSettings,
  recovery,
  securityAlerts,
];
