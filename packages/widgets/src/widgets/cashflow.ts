import { CUR, DAY, NOW, dayLabels, monthLabels, series, walk } from '../sample';
import { defineWidget, type Minor } from '../types';

type Monthly = {
  currency: string;
  months: Array<{ label: string; inMinor: Minor; outMinor: Minor }>;
};
const ins = series(12, 10_000_000, 0.15, 301);
const outs = series(12, 7_400_000, 0.3, 302);

export const monthly = defineWidget<Monthly>({
  domain: 'cashflow',
  name: 'monthly',
  title: 'Cash flow',
  description: 'Money in above the line, money out below, and the net line, month by month.',
  examples: [
    {
      currency: CUR,
      months: monthLabels(12).map((label, i) => ({ label, inMinor: ins[i]!, outMinor: outs[i]! })),
    },
  ],
  empty: { currency: CUR, months: [] },
  render: (d, k) => {
    const months = k.arr(d.months);
    if (!months.length)
      return k.page(
        k.header('Cash flow', 'Monthly'),
        k.empty('No cash flow yet', 'Money in and out will be charted here by month.', 'trend'),
      );
    const income = months.map((m) => k.num(m.inMinor));
    const spending = months.map((m) => k.num(m.outMinor));
    const net = income.map((value, i) => value - spending[i]!);
    const signed = spending.some((n) => n < 0) || income.some((n) => n < 0);
    const negative = net.filter((n) => n < 0).length;
    const average = k.avg(net);
    const best = Math.max(...net);
    const worst = Math.min(...net);
    return k.page(
      k.header(
        'Cash flow',
        months.length + ' months',
        negative
          ? k.pill(k.plural(negative, 'month') + ' negative', 'warn')
          : k.pill('No negative months', 'income'),
      ),
      k.hero({
        label: 'Average monthly net',
        value: k.money(average, d.currency, { sign: true }),
        tone: k.toneOf(average),
      }),
      k.section(
        'Money in and out by month',
        k.card(
          k.columns({
            labels: months.map((m) => m.label),
            series: [
              { name: 'Money in', values: income, tone: 'income' },
              { name: 'Net spending', values: spending, tone: 'expense' },
            ],
            mode: signed ? 'grouped' : 'diverging',
            net,
            currency: d.currency,
            height: 220,
            title: 'Cash flow by month',
          }),
        ),
      ),
      k.stats([
        {
          label: 'Best month · ' + months[net.indexOf(best)]!.label,
          value: k.money(best, d.currency, { sign: true }),
          tone: k.toneOf(best),
        },
        {
          label: 'Lowest month · ' + months[net.indexOf(worst)]!.label,
          value: k.money(worst, d.currency, { sign: true }),
          tone: k.toneOf(worst),
        },
      ]),
    );
  },
});

type Period = {
  currency: string;
  incomeMinor: Minor;
  spentMinor: Minor;
  startAt: number;
  endAt: number;
  pageCount?: number;
  partial?: boolean;
};

/** Linked to `finapp.finance.dashboard.summary`. */
export const periodSummary = defineWidget<Period>({
  domain: 'cashflow',
  name: 'periodSummary',
  title: 'Period summary',
  description:
    'Income, spending and net for a date window, with the split as a bar and a note when the window was partial.',
  examples: [
    {
      currency: CUR,
      incomeMinor: 9_500_000,
      spentMinor: 4_218_050,
      startAt: NOW - 30 * DAY,
      endAt: NOW,
      pageCount: 104,
      partial: false,
    },
  ],
  empty: { currency: CUR, incomeMinor: 0, spentMinor: 0, startAt: NOW - 30 * DAY, endAt: NOW },
  render: (d, k) => {
    const income = k.num(d.incomeMinor);
    const spent = k.num(d.spentMinor);
    const range = k.date(d.startAt, 'day') + ' – ' + k.date(d.endAt, 'day');
    if (!income && !spent)
      return k.page(
        k.header('Summary', range),
        k.empty('No activity in this window', 'Try a longer date range.', 'calendar'),
      );
    return k.page(
      k.header('Period summary', range, d.partial ? k.pill('Partial', 'warn') : ''),
      k.hero({
        label: 'Net cash flow',
        value: k.money(income - spent, d.currency, { sign: true }),
        tone: k.toneOf(income - spent),
        sub: income ? 'Kept ' + k.percent((income - spent) / income) + ' of income' : undefined,
      }),
      k.section(
        'Activity in this period',
        k.list([
          k.row({
            title: 'Income',
            value: k.money(income, d.currency),
            valueTone: 'income',
          }),
          k.row({
            title: 'Net spending',
            value: k.money(spent, d.currency),
            valueTone: spent < 0 ? 'income' : 'expense',
          }),
          ...(d.pageCount === undefined
            ? []
            : [k.row({ title: 'Transactions counted', value: k.number(d.pageCount) })]),
        ]),
      ),
      income > 0 && spent >= 0 && spent <= income
        ? k.section(
            'Where income went',
            k.card(
              k.segments({
                items: [
                  { label: 'Spent', value: spent, tone: 'expense' },
                  { label: 'Kept', value: income - spent, tone: 'income' },
                ],
                currency: d.currency,
                title: 'Income split',
              }),
            ),
          )
        : '',
      d.partial
        ? k.note(
            'Only the first page of transactions was counted. Ask for the next page for an exact total.',
          )
        : '',
    );
  },
});

type Waterfall = {
  currency: string;
  period: string;
  openingMinor: Minor;
  steps: Array<{ label: string; amountMinor: Minor; icon?: string; color?: string }>;
};

export const waterfall = defineWidget<Waterfall>({
  domain: 'cashflow',
  name: 'waterfall',
  title: 'Balance bridge',
  description:
    'How your balance got from the start of the month to now: income up, each spending category down.',
  examples: [
    {
      currency: CUR,
      period: 'November',
      openingMinor: 13_460_350,
      steps: [
        { label: 'Income', amountMinor: 9_500_000 },
        { label: 'Food', amountMinor: -1_120_000 },
        { label: 'Shopping', amountMinor: -1_420_000 },
        { label: 'Bills', amountMinor: -620_000 },
        { label: 'Transport', amountMinor: -436_500 },
        { label: 'Other', amountMinor: -621_550 },
      ],
    },
  ],
  empty: { currency: CUR, period: 'This month', openingMinor: 0, steps: [] },
  render: (d, k) => {
    const steps = k.arr(d.steps);
    if (!steps.length)
      return k.page(
        k.header('Cash flow', 'Balance bridge'),
        k.empty('No movement yet', undefined, 'trend'),
      );
    const opening = k.num(d.openingMinor);
    let running = opening;
    const bars: Array<{
      label: string;
      from: number;
      to: number;
      tone: 'neutral' | 'income' | 'expense' | 'accent';
    }> = [{ label: 'Start', from: 0, to: running, tone: 'neutral' }];
    steps.forEach((s) => {
      const amount = k.num(s.amountMinor);
      const next = running + amount;
      bars.push({
        label: s.label,
        from: running,
        to: next,
        tone: amount >= 0 ? 'income' : 'expense',
      });
      running = next;
    });
    bars.push({ label: 'Now', from: 0, to: running, tone: 'accent' });
    const low = Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
    const high = Math.max(1, ...bars.map((b) => Math.max(b.from, b.to)));
    const ticks = k.niceTicks(low, high, 4);
    const amounts = ticks.map((t) => k.money(t, d.currency));
    const axisWidth = 12 + Math.max(...amounts.map((a) => a.length)) * 8;
    const W = 600;
    const step = W / bars.length;
    const H = 180;
    const bw = Math.min(24, step * 0.65);
    const y = (v: number) =>
      H - 24 - ((v - ticks[0]!) / (ticks[ticks.length - 1]! - ticks[0]!)) * (H - 36);
    let svg = ticks
      .map(
        (t) =>
          '<line class="grid' +
          (t === 0 ? ' zero' : '') +
          '" x1="0" x2="' +
          W +
          '" y1="' +
          k.round(y(t)) +
          '" y2="' +
          k.round(y(t)) +
          '"/>',
      )
      .join('');
    let axes = ticks
      .map(
        (t, i) =>
          '<span class="plot-y" style="--at:' +
          k.round(y(t)) +
          'px">' +
          k.esc(amounts[i]) +
          '</span>',
      )
      .join('');
    const last = bars.length - 1;
    const slots = Math.min(7, last);
    for (let slot = 0; slot <= slots; slot++) {
      const i = Math.round((slot * last) / slots);
      const edge = slot === 0 ? ' first' : slot === slots ? ' last' : '';
      const compact = edge || slot === Math.round(slots / 2) ? ' compact' : '';
      axes +=
        '<span class="plot-x' +
        edge +
        compact +
        '" style="--at:' +
        k.round(((i + 0.5) * 100) / bars.length) +
        '%">' +
        k.esc(bars[i]!.label) +
        '</span>';
    }
    bars.forEach((b, i) => {
      const x = step * i + (step - bw) / 2;
      const balance = k.money(b.to, d.currency);
      const label =
        i === 0 || i === bars.length - 1
          ? balance
          : k.money(b.to - b.from, d.currency, { sign: true }) + ' · balance ' + balance;
      const detail = k.esc(b.label + ': ' + label);
      const mark = k.barPath(x, bw, y(b.from), y(b.to));
      if (mark) svg += '<path d="' + mark + '" style="fill:' + k.color(b.tone) + '"/>';
      svg +=
        '<rect class="hit" x="' +
        k.round(i * step) +
        '" y="0" width="' +
        k.round(step) +
        '" height="' +
        (H - 23) +
        '" tabindex="0" role="img" aria-label="' +
        detail +
        '" data-tip="' +
        detail +
        '"/>';
      if (i < bars.length - 1)
        svg +=
          '<line x1="' +
          k.round(x + bw) +
          '" x2="' +
          k.round(x + step) +
          '" y1="' +
          k.round(y(b.to)) +
          '" y2="' +
          k.round(y(b.to)) +
          '" style="stroke:var(--muted);stroke-width:1;stroke-dasharray:2 2"/>';
    });
    return k.page(
      k.header('Cash flow', 'Balance bridge · ' + d.period),
      k.hero({
        label: 'Closing balance',
        value: k.money(running, d.currency),
        sub: 'Opening balance: ' + k.money(d.openingMinor, d.currency),
        aside: k.delta(opening ? (running - opening) / Math.abs(opening) : null),
      }),
      k.section(
        'How the balance changed',
        k.card(
          '<figure class="fig"><div class="plot-layout" style="--axis-width:' +
            axisWidth +
            'px;--chart-height:' +
            H +
            'px"><div class="plot">' +
            '<svg class="chart plot-svg" viewBox="0 0 ' +
            W +
            ' ' +
            H +
            '" preserveAspectRatio="none" role="group" aria-label="Balance bridge">' +
            svg +
            '</svg><div class="plot-axes" aria-hidden="true">' +
            axes +
            '</div></div></div></figure>',
        ),
      ),
      k.section(
        'Changes and running balances',
        k.list(
          steps.map((s, i) => {
            const b = bars[i + 1]!;
            const amount = b.to - b.from;
            return k.row({
              lead: s.icon || s.color ? k.categoryGlyph(s.label, s.icon, s.color) : undefined,
              title: s.label,
              sub: 'Balance after: ' + k.money(b.to, d.currency),
              value: k.money(amount, d.currency, { sign: true }),
              valueTone: k.toneOf(amount),
            });
          }),
        ),
      ),
    );
  },
});

type Runway = {
  currency: string;
  liquidMinor: Minor;
  monthlyBurnMinor: Minor;
  monthlyIncomeMinor?: Minor;
  history?: number[];
};

export const runway = defineWidget<Runway>({
  domain: 'cashflow',
  name: 'runway',
  title: 'Runway',
  description:
    'How many months your liquid money lasts at your current spending, with and without income.',
  examples: [
    {
      currency: CUR,
      liquidMinor: 25_134_300,
      monthlyBurnMinor: 4_200_000,
      monthlyIncomeMinor: 9_500_000,
      history: [4.8, 5.1, 5.0, 5.4, 5.6, 5.98],
    },
  ],
  empty: { currency: CUR, liquidMinor: 0, monthlyBurnMinor: 0 },
  render: (d, k) => {
    const burn = k.num(d.monthlyBurnMinor);
    if (!burn)
      return k.page(
        k.header('Cash flow', 'Runway'),
        k.empty(
          'Not enough spending history',
          'A month of expenses is needed to estimate runway.',
          'clock',
        ),
      );
    const months = k.num(d.liquidMinor) / burn;
    return k.page(
      k.header('Cash flow', 'Runway'),
      k.hero({
        label: 'Without any income',
        value: months.toFixed(1) + ' months',
        tone: months < 3 ? 'expense' : months < 6 ? 'warn' : 'income',
        sub:
          k.money(d.liquidMinor, d.currency) + ' liquid at ' + k.money(burn, d.currency) + '/month',
        chart: k.arr(d.history).length > 1 ? k.sparkline(k.arr(d.history), { height: 36 }) : '',
      }),
      k.section(
        'Emergency fund target',
        k.card(
          k.meter({
            label: 'Months covered',
            value: months,
            max: 6,
            valueText: months.toFixed(1) + ' mo',
            maxText: '6 mo',
            tone: months >= 6 ? 'accent' : 'warn',
          }),
        ),
      ),
      d.monthlyIncomeMinor !== undefined
        ? k.note(
            k.num(d.monthlyIncomeMinor) >= burn
              ? 'With your current income you are cash-flow positive — runway keeps growing.'
              : 'Income covers ' + k.percent(k.num(d.monthlyIncomeMinor) / burn) + ' of spending.',
          )
        : '',
    );
  },
});

type Projection = {
  currency: string;
  days: string[];
  balanceMinor: number[];
  bills: Array<{ day: number; name: string; amountMinor: Minor }>;
  lowWaterMinor?: Minor;
};
const proj = walk(30, 18_000_000, -120_000, 80_000, 311).map((v, i) =>
  i === 3 ? v + 9_500_000 : v,
);
for (let i = 4; i < 30; i++) proj[i] = proj[i]! + 9_500_000;

export const projection = defineWidget<Projection>({
  domain: 'cashflow',
  name: 'projection',
  title: '30-day projection',
  description:
    'Your projected balance for the next 30 days including scheduled bills and paydays, with the low point.',
  examples: [
    {
      currency: CUR,
      days: dayLabels(30).map((_, i) => String(((26 + i) % 30) + 1)),
      balanceMinor: proj,
      bills: [
        { day: 2, name: 'Rent', amountMinor: 2_800_000 },
        { day: 6, name: 'Card bill', amountMinor: 1_240_000 },
        { day: 12, name: 'SIP', amountMinor: 1_000_000 },
      ],
      lowWaterMinor: 1_000_000,
    },
  ],
  empty: { currency: CUR, days: [], balanceMinor: [], bills: [] },
  render: (d, k) => {
    const v = k.arr(d.balanceMinor);
    if (v.length < 2)
      return k.page(
        k.header('Cash flow', 'Projection'),
        k.empty(
          'Nothing scheduled',
          'Add recurring bills and income to project your balance.',
          'trend',
        ),
      );
    const low = Math.min(...v);
    const lowDay = d.days[v.indexOf(low)];
    const belowBuffer = low < k.num(d.lowWaterMinor);
    return k.page(
      k.header(
        'Cash flow',
        'Next 30 days',
        belowBuffer ? k.pill('Dips below safety', 'expense') : k.pill('Stays healthy', 'income'),
      ),
      k.hero({
        label: 'Lowest projected balance',
        value: k.money(low, d.currency),
        sub: lowDay ? 'Day ' + lowDay : undefined,
        tone: belowBuffer ? 'expense' : null,
      }),
      k.section(
        'Projected balance by day',
        k.card(
          k.lineChart({
            labels: d.days,
            series: [{ name: 'Projected balance', values: v, tone: 'accent' }],
            currency: d.currency,
            zero: false,
            smooth: false,
            ref:
              d.lowWaterMinor !== undefined
                ? { value: k.num(d.lowWaterMinor), label: 'Safety buffer' }
                : undefined,
            title: 'Projected balance',
          }),
        ),
      ),
      k.arr(d.bills).length
        ? k.section(
            'Scheduled bills',
            k.list(
              d.bills.map((b) =>
                k.row({
                  lead: k.tile(k.icon('calendar', 16)),
                  title: b.name,
                  sub: 'Day ' + (b.day + 1),
                  value: '−' + k.money(b.amountMinor, d.currency),
                  valueTone: 'expense',
                }),
              ),
            ),
          )
        : '',
    );
  },
});

type Weekly = {
  currency: string;
  weeks: Array<{ label: string; inMinor: Minor; outMinor: Minor }>;
};

export const weeklyFlow = defineWidget<Weekly>({
  domain: 'cashflow',
  name: 'weekly',
  title: 'Weekly cash flow',
  description: 'Money in and out per week with the net line, for the last 8 weeks.',
  examples: [
    {
      currency: CUR,
      weeks: Array.from({ length: 8 }, (_, i) => ({
        label: 'W' + (41 + i),
        inMinor: i % 4 === 3 ? 9_500_000 : series(8, 300_000, 0.9, 321)[i]!,
        outMinor: series(8, 1_050_000, 0.4, 322)[i]!,
      })),
    },
  ],
  empty: { currency: CUR, weeks: [] },
  render: (d, k) => {
    const weeks = k.arr(d.weeks);
    if (!weeks.length)
      return k.page(
        k.header('Cash flow', 'Weekly'),
        k.empty('No weekly activity yet', undefined, 'trend'),
      );
    const income = weeks.map((w) => k.num(w.inMinor));
    const spending = weeks.map((w) => k.num(w.outMinor));
    const net = income.map((value, i) => value - spending[i]!);
    const latest = net[net.length - 1]!;
    const signed = spending.some((n) => n < 0) || income.some((n) => n < 0);
    return k.page(
      k.header('Cash flow', 'Weekly · ' + k.plural(weeks.length, 'week')),
      k.hero({
        label: 'Net cash flow · ' + weeks[weeks.length - 1]!.label,
        value: k.money(latest, d.currency, { sign: true }),
        tone: k.toneOf(latest),
      }),
      k.section(
        'Money in and out by week',
        k.card(
          k.columns({
            labels: weeks.map((w) => w.label),
            series: [
              { name: 'Money in', values: income, tone: 'income' },
              { name: 'Net spending', values: spending, tone: 'expense' },
            ],
            mode: signed ? 'grouped' : 'diverging',
            net,
            currency: d.currency,
            title: 'Weekly cash flow',
          }),
        ),
      ),
    );
  },
});

type Ratio = {
  currency: string;
  incomeMinor: Minor;
  expenseMinor: Minor;
  fixedMinor: Minor;
  variableMinor: Minor;
};

export const fixedVariable = defineWidget<Ratio>({
  domain: 'cashflow',
  name: 'fixedVsVariable',
  title: 'Fixed vs variable costs',
  description:
    'How much of your income is committed to fixed costs versus flexible spending, and what is left.',
  examples: [
    {
      currency: CUR,
      incomeMinor: 9_500_000,
      expenseMinor: 4_218_050,
      fixedMinor: 2_260_000,
      variableMinor: 1_958_050,
    },
  ],
  empty: { currency: CUR, incomeMinor: 0, expenseMinor: 0, fixedMinor: 0, variableMinor: 0 },
  render: (d, k) => {
    const income = k.num(d.incomeMinor);
    if (!income && !k.num(d.expenseMinor))
      return k.page(
        k.header('Cash flow', 'Fixed vs variable'),
        k.empty('No data yet', undefined, 'spark'),
      );
    const fixed = k.num(d.fixedMinor);
    const variable = k.num(d.variableMinor);
    const left = Math.max(0, income - fixed - variable);
    const parts = [
      { label: 'Fixed costs', value: fixed, tone: 'ink' as const },
      { label: 'Variable costs', value: variable, tone: 'neutral' as const },
      { label: 'Left over', value: left, tone: 'accent' as const },
    ];
    return k.page(
      k.header('Cash flow', 'Fixed vs variable costs'),
      k.section(
        'Cost split',
        k.card(k.segments({ items: parts, currency: d.currency, title: 'Income split' })),
      ),
      k.section(
        'Amounts',
        k.list(parts.map((p) => k.row({ title: p.label, value: k.money(p.value, d.currency) }))),
      ),
      k.note(
        income
          ? 'Fixed costs take ' +
              k.percent(k.num(d.fixedMinor) / income) +
              ' of your income before any choices.'
          : '',
      ),
    );
  },
});

type NetTrend = { currency: string; labels: string[]; netMinor: number[]; cumulative?: boolean };

export const netTrend = defineWidget<NetTrend>({
  domain: 'cashflow',
  name: 'netTrend',
  title: 'Net savings over time',
  description: 'Cumulative net (income minus spending) over the year as an area line.',
  examples: [
    {
      currency: CUR,
      labels: monthLabels(12),
      netMinor: ins
        .map((v, i) => v - outs[i]!)
        .reduce<number[]>((acc, v) => [...acc, (acc[acc.length - 1] || 0) + v], []),
      cumulative: true,
    },
  ],
  empty: { currency: CUR, labels: [], netMinor: [] },
  render: (d, k) => {
    const v = k.arr(d.netMinor);
    if (v.length < 2)
      return k.page(
        k.header('Cash flow', 'Net over time'),
        k.empty('Not enough history', undefined, 'trend'),
      );
    const latest = v[v.length - 1]!;
    const label = d.cumulative ? 'Cumulative net savings' : 'Net cash flow';
    return k.page(
      k.header('Cash flow', d.cumulative ? 'Net savings trend' : 'Net by month'),
      k.hero({
        label: d.cumulative ? 'Saved so far this year' : 'Latest period',
        value: k.money(latest, d.currency, { sign: true }),
        sub: d.labels[v.length - 1],
        tone: k.toneOf(latest),
      }),
      k.section(
        label,
        k.card(
          k.lineChart({
            labels: d.labels,
            series: [{ name: label, values: v, tone: 'accent' }],
            currency: d.currency,
            area: true,
            title: label,
          }),
        ),
      ),
    );
  },
});

export const cashflowWidgets = [
  monthly,
  periodSummary,
  waterfall,
  runway,
  projection,
  weeklyFlow,
  fixedVariable,
  netTrend,
];
