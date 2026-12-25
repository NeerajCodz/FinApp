import { CUR, MERCHANTS, daysAgo, monthLabels, series, walk } from '../sample';
import { defineWidget, type Minor } from '../types';

type Account = {
  id: string;
  name: string;
  type: string;
  customType?: string;
  currency: string;
  balanceMinor?: Minor;
  balanceFormatted?: string;
  balanceStatus?: 'ready' | 'pending_migration';
  icon?: string;
  color?: string;
  isIncludedInTotal?: boolean;
};

const ACCOUNTS: Account[] = [
  {
    id: 'a1',
    name: 'HDFC Savings',
    type: 'bank',
    currency: CUR,
    balanceMinor: 15_420_000,
    isIncludedInTotal: true,
  },
  {
    id: 'a2',
    name: 'ICICI Salary',
    type: 'bank',
    currency: CUR,
    balanceMinor: 4_210_000,
    isIncludedInTotal: true,
  },
  {
    id: 'a3',
    name: 'HDFC Regalia',
    type: 'card',
    currency: CUR,
    balanceMinor: -1_240_000,
    isIncludedInTotal: true,
  },
  {
    id: 'a4',
    name: 'Paytm wallet',
    type: 'wallet',
    icon: 'wallet',
    color: '#0EA5E9',
    currency: CUR,
    balanceMinor: 182_000,
    isIncludedInTotal: true,
  },
  {
    id: 'a5',
    name: 'Cash',
    type: 'cash',
    currency: CUR,
    balanceMinor: 322_300,
    isIncludedInTotal: true,
  },
  {
    id: 'a6',
    name: 'Wise USD',
    type: 'bank',
    currency: 'USD',
    balanceMinor: 245_000,
    isIncludedInTotal: false,
  },
];

/** Linked to `finapp.finance.accounts.list` ({ items: AccountSummary[] }). */
export const accountList = defineWidget<{ items?: Account[] }>({
  domain: 'accounts',
  name: 'list',
  title: 'Accounts',
  description:
    'All your accounts with balances, grouped totals per currency and which ones count toward your total.',
  invoking: 'Loading your accounts…',
  examples: [{ items: ACCOUNTS }],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Accounts', 'Your accounts'),
        k.empty(
          'No accounts yet',
          'Add a bank account, card, wallet or cash to start tracking.',
          'wallet',
        ),
      );
    const totals: Record<string, { sum: number; ready: number; pending: number }> =
      Object.create(null);
    items.forEach((a) => {
      if (a.isIncludedInTotal === false) return;
      const entry = totals[a.currency] || (totals[a.currency] = { sum: 0, ready: 0, pending: 0 });
      const pending =
        a.balanceStatus === 'pending_migration' ||
        (a.balanceMinor === undefined && !a.balanceFormatted);
      if (pending) {
        entry.pending += 1;
      } else {
        entry.sum += k.num(a.balanceMinor);
        entry.ready += 1;
      }
    });
    return k.page(
      k.header('Accounts', 'Your accounts', k.pill(k.plural(items.length, 'account'))),
      k.section(
        'Included balances',
        k.list(
          Object.entries(totals).map(([currency, entry]) =>
            k.row({
              lead: k.tile(k.icon(entry.pending ? 'clock' : 'wallet')),
              title: (entry.pending && entry.ready ? 'Known subtotal ' : 'Total ') + currency,
              sub: entry.pending ? k.plural(entry.pending, 'account') + ' updating' : '',
              value: entry.pending && !entry.ready ? 'Updating…' : k.money(entry.sum, currency),
              valueTone: entry.pending ? 'muted' : entry.sum < 0 ? 'expense' : null,
            }),
          ),
          'No accounts count toward your total',
        ),
      ),
      k.section(
        'Accounts',
        k.list(
          items.map((a) => {
            const pending =
              a.balanceStatus === 'pending_migration' ||
              (a.balanceMinor === undefined && !a.balanceFormatted);
            const kind = (a.customType || a.type).replace(/^./, (letter) => letter.toUpperCase());
            return k.row({
              lead:
                a.icon || a.color
                  ? k.glyph(
                      a.name,
                      a.icon || (a.type === 'loan' ? 'swap' : a.type),
                      undefined,
                      34,
                      a.color,
                    )
                  : k.accountIcon(a.type),
              title: a.name,
              sub: kind + ' · ' + a.currency,
              value: pending ? 'Updating…' : k.amount(a, 'balance'),
              valueSub: a.isIncludedInTotal === false ? 'Excluded from total' : '',
              valueTone: pending ? 'muted' : k.num(a.balanceMinor) < 0 ? 'expense' : null,
            });
          }),
        ),
      ),
    );
  },
});

type AccountCard = Account & {
  trend?: number[];
  inflowMinor?: Minor;
  outflowMinor?: Minor;
  lastActivityAt?: number;
  mask?: string;
};

export const accountCard = defineWidget<AccountCard | null>({
  domain: 'accounts',
  name: 'card',
  title: 'Account card',
  description: 'One account as a card: balance, 30-day trend, money in and out, and last activity.',
  examples: [
    {
      ...ACCOUNTS[0]!,
      mask: '4821',
      trend: walk(30, 15_000_000, 14_000, 180_000, 11),
      inflowMinor: 9_500_000,
      outflowMinor: 9_080_000,
      lastActivityAt: daysAgo(0, 8),
    },
    {
      ...ACCOUNTS[2]!,
      mask: '0094',
      trend: walk(30, -400_000, -28_000, 90_000, 12),
      inflowMinor: 2_000_000,
      outflowMinor: 2_840_000,
      lastActivityAt: daysAgo(1),
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.name)
      return k.page(
        k.empty('Account not found', 'It may have been archived or deleted.', 'wallet'),
      );
    const pending =
      d.balanceStatus === 'pending_migration' ||
      (d.balanceMinor === undefined && !d.balanceFormatted);
    const trend = k.arr(d.trend);
    return k.page(
      k.header('Account', d.name, k.pill(d.currency)),
      k.hero({
        label: 'Current balance',
        value: pending ? 'Updating…' : k.amount(d, 'balance'),
        tone: pending ? 'muted' : k.num(d.balanceMinor) < 0 ? 'expense' : undefined,
        sub: [
          d.customType || d.type,
          d.mask ? '•••• ' + d.mask : '',
          d.isIncludedInTotal === false ? 'Excluded from total' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        aside:
          d.icon || d.color
            ? k.glyph(
                d.name,
                d.icon || (d.type === 'loan' ? 'swap' : d.type),
                undefined,
                40,
                d.color,
              )
            : k.accountIcon(d.type),
        chart: trend.length > 1 ? k.sparkline(trend, { tone: 'accent', height: 36 }) : '',
      }),
      k.list([
        ...(d.inflowMinor !== undefined
          ? [
              k.row({
                lead: k.tile(k.icon('down')),
                title: 'Money in (30d)',
                value: k.money(d.inflowMinor, d.currency, { sign: true }),
                valueTone: 'income',
              }),
            ]
          : []),
        ...(d.outflowMinor !== undefined
          ? [
              k.row({
                lead: k.tile(k.icon('up')),
                title: 'Money out (30d)',
                value: '−' + k.money(Math.abs(k.num(d.outflowMinor)), d.currency),
                valueTone: 'expense',
              }),
            ]
          : []),
        ...(d.lastActivityAt
          ? [
              k.row({
                lead: k.tile(k.icon('clock')),
                title: 'Last activity',
                value: k.ago(d.lastActivityAt),
              }),
            ]
          : []),
      ]),
    );
  },
});

type Flow = {
  account: Pick<Account, 'name' | 'currency'> & Partial<Pick<Account, 'type' | 'icon' | 'color'>>;
  months: Array<{ label: string; inMinor: Minor; outMinor: Minor }>;
};

const fin = series(6, 9_800_000, 0.12, 21);
const fout = series(6, 8_600_000, 0.2, 22);

export const accountCashFlow = defineWidget<Flow>({
  domain: 'accounts',
  name: 'cashFlow',
  title: 'Account cash flow',
  description: 'Money in and out of one account by month as diverging columns with the net line.',
  examples: [
    {
      account: { name: 'HDFC Savings', currency: CUR },
      months: monthLabels(6).map((label, i) => ({ label, inMinor: fin[i]!, outMinor: fout[i]! })),
    },
  ],
  empty: { account: { name: 'Account', currency: CUR }, months: [] },
  render: (d, k) => {
    const months = k.arr(d.months);
    const cur = d.account.currency;
    if (!months.length)
      return k.page(
        k.header('Cash flow', d.account.name),
        k.empty(
          'No activity yet',
          'Transactions in this account will show up here by month.',
          'trend',
        ),
      );
    const totalIn = k.sum(months.map((m) => m.inMinor));
    const totalOut = k.sum(months.map((m) => m.outMinor));
    return k.page(
      k.header('Cash flow', d.account.name, k.pill(k.plural(months.length, 'month'))),
      k.hero({
        label: 'Net cash flow',
        value: k.money(totalIn - totalOut, cur, { sign: true }),
        tone: k.toneOf(totalIn - totalOut),
        aside:
          d.account.icon || d.account.color
            ? k.glyph(
                d.account.name,
                d.account.icon || d.account.type || 'wallet',
                undefined,
                40,
                d.account.color,
              )
            : k.accountIcon(d.account.type),
      }),
      k.list([
        k.row({
          lead: k.tile(k.icon('down')),
          title: 'Money in',
          value: k.money(totalIn, cur),
          valueTone: 'income',
        }),
        k.row({
          lead: k.tile(k.icon('up')),
          title: 'Money out',
          value: k.money(totalOut, cur),
          valueTone: 'expense',
        }),
      ]),
      k.card(
        k.columns({
          labels: months.map((m) => m.label),
          series: [
            { name: 'In', values: months.map((m) => k.num(m.inMinor)), tone: 'income' },
            { name: 'Out', values: months.map((m) => k.num(m.outMinor)), tone: 'expense' },
          ],
          mode: 'diverging',
          currency: cur,
          title: 'Money in and out by month',
        }),
      ),
    );
  },
});

type History = {
  currency: string;
  labels: string[];
  accounts: Array<
    Pick<Account, 'name'> & Partial<Pick<Account, 'type' | 'icon' | 'color'>> & { values: number[] }
  >;
};

export const balanceHistory = defineWidget<History>({
  domain: 'accounts',
  name: 'balanceHistory',
  title: 'Balance history',
  description: 'Month-end balances of each account on one chart, so you can see where money moved.',
  examples: [
    {
      currency: CUR,
      labels: monthLabels(8),
      accounts: [
        { name: 'HDFC Savings', values: walk(8, 12_000_000, 420_000, 300_000, 31) },
        { name: 'ICICI Salary', values: walk(8, 3_000_000, 150_000, 500_000, 32) },
        { name: 'Paytm wallet', values: walk(8, 150_000, 4_000, 40_000, 33) },
      ],
    },
  ],
  empty: { currency: CUR, labels: [], accounts: [] },
  render: (d, k) => {
    const accounts = k.arr(d.accounts).slice(0, 8);
    const labels = k.arr(d.labels);
    if (!accounts.length || !labels.length)
      return k.page(
        k.header('Accounts', 'Balance history'),
        k.empty(
          'No history yet',
          'Month-end balances appear after your first full month.',
          'trend',
        ),
      );
    return k.page(
      k.header('Accounts', 'Balance history', k.pill(k.plural(labels.length, 'month'))),
      k.section(
        'Latest month-end',
        k.list(
          accounts.map((a) => {
            const value = a.values[labels.length - 1];
            return k.row({
              lead:
                a.icon || a.color
                  ? k.glyph(a.name, a.icon || a.type || 'wallet', undefined, 34, a.color)
                  : k.accountIcon(a.type),
              title: a.name,
              sub: labels[labels.length - 1],
              value: value === undefined ? 'No balance' : k.money(value, d.currency),
              valueTone: value === undefined ? 'muted' : value < 0 ? 'expense' : null,
            });
          }),
        ),
      ),
      labels.length > 1
        ? k.card(
            k.lineChart({
              labels,
              series: accounts.map((a) => ({ name: a.name, values: a.values })),
              currency: d.currency,
              area: false,
              title: 'Month-end balance by account',
            }),
          )
        : '',
    );
  },
});

export const accountCompare = defineWidget<{ items?: Account[] }>({
  domain: 'accounts',
  name: 'compare',
  title: 'Accounts ranked',
  description:
    'Accounts ranked by balance in each currency, with each one’s share of positive balances.',
  examples: [{ items: ACCOUNTS.filter((a) => a.currency === CUR) }],
  empty: { items: [] },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .filter((a) => a.balanceStatus !== 'pending_migration' && k.num(a.balanceMinor) > 0)
      .sort((a, b) => k.num(b.balanceMinor) - k.num(a.balanceMinor));
    if (!items.length)
      return k.page(
        k.header('Accounts', 'Ranked by balance'),
        k.empty('No positive balances', 'Accounts with money in them are ranked here.', 'wallet'),
      );
    const groups = new Map<string, Account[]>();
    for (const a of items) {
      const group = groups.get(a.currency);
      if (group) group.push(a);
      else groups.set(a.currency, [a]);
    }
    return k.page(
      k.header('Accounts', 'Ranked by balance'),
      Array.from(groups, ([currency, accounts]) => {
        const total = k.sum(accounts.map((a) => a.balanceMinor));
        return k.section(
          currency,
          k.list(
            accounts.map((a) => {
              const share = k.num(a.balanceMinor) / total;
              return k.row({
                lead:
                  a.icon || a.color
                    ? k.glyph(a.name, a.icon || a.type, undefined, 34, a.color)
                    : k.accountIcon(a.type),
                title: a.name,
                sub: a.customType || a.type,
                value: k.amount(a, 'balance'),
                valueSub: k.percent(share) + ' of positive balances',
                html: '<div style="margin-top:5px">' + k.progress(share, 'neutral') + '</div>',
              });
            }),
          ),
          k.text(k.money(total, currency)),
        );
      }).join(''),
    );
  },
});

type Utilization = {
  currency: string;
  cards: Array<{
    name: string;
    icon?: string;
    color?: string;
    balanceMinor: Minor;
    limitMinor: Minor;
    statementDay?: number;
    dueAt?: number;
  }>;
};

export const creditUtilization = defineWidget<Utilization>({
  domain: 'accounts',
  name: 'creditUtilization',
  title: 'Credit utilization',
  description:
    'How much of each card’s limit you are using, with the overall ratio and the 30% guideline.',
  examples: [
    {
      currency: CUR,
      cards: [
        {
          name: 'HDFC Regalia',
          balanceMinor: 1_240_000,
          limitMinor: 30_000_000,
          dueAt: Date.UTC(2026, 11, 5),
        },
        {
          name: 'Amazon Pay ICICI',
          balanceMinor: 3_620_000,
          limitMinor: 10_000_000,
          dueAt: Date.UTC(2026, 11, 12),
        },
        {
          name: 'OneCard',
          balanceMinor: 4_480_000,
          limitMinor: 5_000_000,
          dueAt: Date.UTC(2026, 11, 2),
        },
      ],
    },
  ],
  empty: { currency: CUR, cards: [] },
  render: (d, k) => {
    const cards = k.arr(d.cards);
    if (!cards.length)
      return k.page(
        k.header('Credit', 'Utilization'),
        k.empty('No credit cards', 'Add a card with a limit to track utilization.', 'card'),
      );
    const used = k.sum(cards.map((c) => Math.abs(k.num(c.balanceMinor))));
    const limit = k.sum(cards.map((c) => c.limitMinor));
    const ratio = limit > 0 ? used / limit : null;
    return k.page(
      k.header('Credit', 'Utilization', ratio === null ? '' : k.pill('Guideline: under 30%')),
      k.hero({
        label: 'Credit used',
        value: ratio === null ? 'No limit available' : k.percent(ratio),
        tone: ratio !== null && ratio > 0.3 ? 'warn' : undefined,
        sub: k.money(used, d.currency) + ' used of ' + k.money(limit, d.currency),
        aside: k.tile(k.icon('card', 19)),
      }),
      k.section(
        'Cards',
        k.list(
          cards.map((c) => {
            const balance = Math.abs(k.num(c.balanceMinor));
            const max = k.num(c.limitMinor);
            const share = max > 0 ? balance / max : null;
            return k.row({
              lead: k.glyph(c.name, c.icon || 'card', undefined, 34, c.color),
              title: c.name,
              sub: [
                c.statementDay ? 'Statement day ' + c.statementDay : '',
                c.dueAt ? 'Payment due ' + k.date(c.dueAt, 'day') : '',
              ]
                .filter(Boolean)
                .join(' · '),
              value: k.money(balance, d.currency),
              valueSub:
                share === null
                  ? 'No limit available'
                  : k.percent(share) + ' of ' + k.money(max, d.currency),
              valueTone: share !== null && share > 0.3 ? 'warn' : null,
              html:
                share === null
                  ? ''
                  : '<div style="margin-top:5px">' +
                    k.progress(share, share > 0.3 ? 'warn' : 'neutral') +
                    '</div>',
            });
          }),
        ),
      ),
    );
  },
});

export const accountTypes = defineWidget<{ items?: Account[] }>({
  domain: 'accounts',
  name: 'typeMix',
  title: 'Account types',
  description: 'How many accounts of each type you have and what they hold, as a segmented bar.',
  examples: [{ items: ACCOUNTS.filter((a) => a.currency === CUR) }],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(k.header('Accounts', 'Types'), k.empty('No accounts yet', undefined, 'wallet'));
    const currencies = new Map<
      string,
      Map<string, { type: string; value: number; pending: number; names: string[] }>
    >();
    for (const a of items) {
      let types = currencies.get(a.currency);
      if (!types) {
        types = new Map();
        currencies.set(a.currency, types);
      }
      const title = a.customType || a.type;
      let entry = types.get(title);
      if (!entry) {
        entry = { type: a.type, value: 0, pending: 0, names: [] };
        types.set(title, entry);
      }
      entry.names.push(a.name);
      if (
        a.balanceStatus === 'pending_migration' ||
        (a.balanceMinor === undefined && !a.balanceFormatted)
      )
        entry.pending += 1;
      else entry.value += Math.max(0, k.num(a.balanceMinor));
    }
    return k.page(
      k.header('Accounts', 'Account types', k.pill(k.plural(items.length, 'account'))),
      Array.from(currencies, ([currency, types]) => {
        const groups = Array.from(types).sort((a, b) => b[1].value - a[1].value);
        return k.section(
          currency,
          (groups.some(([, group]) => group.value > 0)
            ? k.card(
                k.segments({
                  items: groups.map(([label, group]) => ({ label, value: group.value })),
                  currency,
                  title: 'Known positive balances by account type',
                }),
              )
            : '') +
            k.list(
              groups.map(([label, group]) =>
                k.row({
                  lead: k.accountIcon(group.type),
                  title: label.replace(/^./, (letter) => letter.toUpperCase()),
                  sub: group.names.join(', '),
                  value:
                    group.pending === group.names.length
                      ? 'Updating…'
                      : k.money(group.value, currency),
                  valueSub: group.pending
                    ? k.plural(group.pending, 'account') + ' updating'
                    : k.plural(group.names.length, 'account'),
                  valueTone: group.pending ? 'muted' : null,
                }),
              ),
            ),
        );
      }).join(''),
    );
  },
});

type Activity = {
  account: Account;
  balanceMinor?: Minor;
  balanceStatus?: Account['balanceStatus'];
  transactions: Array<{
    id: string;
    title: string;
    type: string;
    amountMinor: Minor;
    currency: string;
    occurredAt: number;
    amountFormatted?: string;
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
    status?: string;
  }>;
};

export const accountActivity = defineWidget<Activity>({
  domain: 'accounts',
  name: 'activity',
  title: 'Account activity',
  description:
    'Recent transactions in one account with its balance and money in and out for the displayed activity.',
  examples: [
    {
      account: ACCOUNTS[0]!,
      transactions: MERCHANTS.slice(0, 6).map((m, i) => ({
        id: 't' + i,
        title: m,
        type: i === 3 ? 'refund' : 'expense',
        amountMinor: series(6, 120_000, 0.8, 41)[i]!,
        currency: CUR,
        occurredAt: daysAgo(i),
        categoryName: i === 3 ? 'Refund' : undefined,
      })),
    },
  ],
  empty: { account: ACCOUNTS[0]!, transactions: [] },
  render: (d, k) => {
    const txs = k.arr(d.transactions);
    const inflow = k.sum(
      txs.filter((t) => t.type === 'income' || t.type === 'refund').map((t) => t.amountMinor),
    );
    const outflow = k.sum(txs.filter((t) => t.type === 'expense').map((t) => t.amountMinor));
    const a = d.account;
    const balance = d.balanceMinor ?? a.balanceMinor;
    const pending =
      (d.balanceStatus ?? a.balanceStatus) === 'pending_migration' ||
      (balance === undefined && !a.balanceFormatted);
    return k.page(
      k.header('Activity', a.name, k.pill(a.currency)),
      k.hero({
        label: 'Current balance',
        value: pending
          ? 'Updating…'
          : d.balanceMinor !== undefined
            ? k.money(d.balanceMinor, a.currency)
            : k.amount(a, 'balance'),
        tone: pending ? 'muted' : k.num(balance) < 0 ? 'expense' : undefined,
        sub: a.customType || a.type,
        aside:
          a.icon || a.color
            ? k.glyph(
                a.name,
                a.icon || (a.type === 'loan' ? 'swap' : a.type),
                undefined,
                40,
                a.color,
              )
            : k.accountIcon(a.type),
      }),
      txs.length
        ? k.list([
            k.row({ title: 'Money in', value: k.money(inflow, a.currency), valueTone: 'income' }),
            k.row({
              title: 'Money out',
              value: k.money(outflow, a.currency),
              valueTone: 'expense',
            }),
          ])
        : '',
      k.section(
        'Recent transactions',
        k.txList(
          txs,
          'No activity in this account',
          'Transactions you add to ' + a.name + ' appear here.',
        ),
      ),
    );
  },
});

type Low = {
  currency: string;
  accounts: Array<{
    name: string;
    type?: string;
    icon?: string;
    color?: string;
    balanceMinor: Minor;
    thresholdMinor: Minor;
    upcomingMinor?: Minor;
  }>;
};

export const lowBalance = defineWidget<Low>({
  domain: 'accounts',
  name: 'lowBalance',
  title: 'Low balance alerts',
  description: 'Accounts below their alert threshold, including bills due before the next payday.',
  examples: [
    {
      currency: CUR,
      accounts: [
        { name: 'Paytm wallet', balanceMinor: 18_200, thresholdMinor: 50_000 },
        {
          name: 'ICICI Salary',
          balanceMinor: 420_000,
          thresholdMinor: 500_000,
          upcomingMinor: 389_000,
        },
      ],
    },
  ],
  empty: { currency: CUR, accounts: [] },
  render: (d, k) => {
    const accounts = k.arr(d.accounts);
    if (!accounts.length)
      return k.page(
        k.header('Alerts', 'Low balances'),
        k.empty('All accounts are healthy', 'No account is below its alert threshold.', 'check'),
      );
    return k.page(
      k.header('Alerts', 'Low balances', k.pill(k.plural(accounts.length, 'account'), 'warn')),
      k.list(
        accounts.map((a) =>
          k.row({
            lead: k.glyph(a.name, a.icon || a.type || 'wallet', undefined, 34, a.color),
            title: a.name,
            sub: a.upcomingMinor
              ? k.money(a.upcomingMinor, d.currency) + ' in bills due before payday'
              : 'Below your alert threshold',
            value: k.money(a.balanceMinor, d.currency),
            valueSub: k.money(a.thresholdMinor, d.currency) + ' threshold',
            valueTone: 'warn',
            html:
              k.num(a.thresholdMinor) > 0
                ? '<div style="margin-top:5px">' +
                  k.progress(k.num(a.balanceMinor) / k.num(a.thresholdMinor), 'warn') +
                  '</div>'
                : '',
          }),
        ),
      ),
    );
  },
});

type Transfers = {
  currency: string;
  transfers: Array<{
    from: string;
    to: string;
    amountMinor: Minor;
    occurredAt: number;
    note?: string;
  }>;
};

export const accountTransfers = defineWidget<Transfers>({
  domain: 'accounts',
  name: 'transfers',
  title: 'Transfers between accounts',
  description: 'Money moved between your own accounts, with totals per route.',
  examples: [
    {
      currency: CUR,
      transfers: [
        {
          from: 'ICICI Salary',
          to: 'HDFC Savings',
          amountMinor: 5_000_000,
          occurredAt: daysAgo(3),
          note: 'Monthly sweep',
        },
        {
          from: 'HDFC Savings',
          to: 'HDFC Regalia',
          amountMinor: 2_840_000,
          occurredAt: daysAgo(6),
          note: 'Card bill',
        },
        { from: 'HDFC Savings', to: 'Paytm wallet', amountMinor: 200_000, occurredAt: daysAgo(9) },
        {
          from: 'ICICI Salary',
          to: 'HDFC Savings',
          amountMinor: 5_000_000,
          occurredAt: daysAgo(33),
          note: 'Monthly sweep',
        },
      ],
    },
  ],
  empty: { currency: CUR, transfers: [] },
  render: (d, k) => {
    const list = k.arr(d.transfers);
    if (!list.length)
      return k.page(
        k.header('Transfers', 'Between your accounts'),
        k.empty('No transfers', 'Moves between your own accounts appear here.', 'swap'),
      );
    const routes: Record<string, { count: number; amount: number }> = Object.create(null);
    let total = 0;
    for (const t of list) {
      const route = t.from + ' → ' + t.to;
      const entry = routes[route] ?? (routes[route] = { count: 0, amount: 0 });
      const amount = k.num(t.amountMinor);
      entry.count += 1;
      entry.amount += amount;
      total += amount;
    }
    return k.page(
      k.header('Transfers', 'Between your accounts', k.pill(k.plural(list.length, 'transfer'))),
      k.hero({
        label: 'Total moved',
        value: k.money(total, d.currency),
        aside: k.tile(k.icon('swap', 19)),
      }),
      k.section(
        'By route',
        k.list(
          Object.entries(routes)
            .sort(([, a], [, b]) => b.amount - a.amount)
            .map(([title, route]) =>
              k.row({
                lead: k.tile(k.icon('swap')),
                title,
                value: k.money(route.amount, d.currency),
                valueSub: k.plural(route.count, 'transfer'),
              }),
            ),
        ),
      ),
      k.section(
        'Recent',
        k.list(
          list.map((t) =>
            k.row({
              lead: k.tile(k.icon('swap')),
              title: t.from + ' → ' + t.to,
              sub: [k.date(t.occurredAt, 'day'), t.note].filter(Boolean).join(' · '),
              value: k.money(t.amountMinor, d.currency),
            }),
          ),
        ),
      ),
    );
  },
});

type Reconcile = {
  account: string;
  currency: string;
  statementMinor: Minor;
  appMinor: Minor;
  statementDate: number;
  unmatched: Array<{
    title: string;
    amountMinor: Minor;
    occurredAt: number;
    side: 'statement' | 'app';
  }>;
};

export const reconcile = defineWidget<Reconcile>({
  domain: 'accounts',
  name: 'reconcile',
  title: 'Reconcile account',
  description:
    'Statement balance against the app balance, with the unmatched entries that explain the gap.',
  examples: [
    {
      account: 'HDFC Savings',
      currency: CUR,
      statementMinor: 15_380_000,
      appMinor: 15_420_000,
      statementDate: daysAgo(1),
      unmatched: [
        { title: 'ATM fee', amountMinor: -2_000, occurredAt: daysAgo(4), side: 'statement' },
        {
          title: 'Swiggy (pending)',
          amountMinor: -38_000,
          occurredAt: daysAgo(1),
          side: 'statement',
        },
      ],
    },
  ],
  empty: {
    account: 'Account',
    currency: CUR,
    statementMinor: 0,
    appMinor: 0,
    statementDate: 0,
    unmatched: [],
  },
  render: (d, k) => {
    const gap = k.num(d.appMinor) - k.num(d.statementMinor);
    const unmatched = k.arr(d.unmatched);
    if (!d.statementDate)
      return k.page(
        k.header('Reconcile', d.account),
        k.empty(
          'No statement yet',
          'Enter a statement balance to reconcile this account.',
          'receipt',
        ),
      );
    return k.page(
      k.header(
        'Reconcile',
        d.account,
        gap === 0 ? k.pill('Balanced', 'income') : k.pill('Needs review', 'warn'),
      ),
      k.hero({
        label: 'Difference',
        value: k.money(gap, d.currency, { sign: true }),
        tone: gap === 0 ? 'income' : 'warn',
        sub: 'Statement dated ' + k.date(d.statementDate, 'day'),
        aside: k.tile(k.icon(gap === 0 ? 'check' : 'receipt', 19)),
      }),
      k.list([
        k.row({ title: 'Statement balance', value: k.money(d.statementMinor, d.currency) }),
        k.row({ title: 'FinApp balance', value: k.money(d.appMinor, d.currency) }),
      ]),
      unmatched.length
        ? k.section(
            'Unmatched',
            k.list(
              unmatched.map((u) =>
                k.row({
                  lead: k.tile(k.icon(u.side === 'statement' ? 'bank' : 'device')),
                  title: u.title,
                  sub:
                    (u.side === 'statement' ? 'Only on statement' : 'Only in FinApp') +
                    ' · ' +
                    k.date(u.occurredAt, 'day'),
                  value: k.money(u.amountMinor, d.currency, { sign: true }),
                  valueTone: k.toneOf(k.num(u.amountMinor)),
                }),
              ),
            ),
          )
        : k.notice('Every entry matches the statement.', 'income'),
    );
  },
});

type Detail = Account & {
  createdAt?: number;
  openingBalanceMinor?: Minor;
  transactionCount?: number;
  includeInAnalytics?: boolean;
  monthly?: Array<{ label: string; balanceMinor: Minor }>;
};

export const accountDetail = defineWidget<Detail | null>({
  domain: 'accounts',
  name: 'detail',
  title: 'Account details',
  description:
    'Everything about one account: type, currency, opening balance, settings and a 6-month balance chart.',
  examples: [
    {
      ...ACCOUNTS[1]!,
      createdAt: Date.UTC(2024, 2, 4),
      openingBalanceMinor: 1_200_000,
      transactionCount: 412,
      includeInAnalytics: true,
      monthly: monthLabels(6).map((label, i) => ({
        label,
        balanceMinor: walk(6, 3_000_000, 200_000, 400_000, 51)[i]!,
      })),
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.name)
      return k.page(
        k.empty('Account not found', 'It may have been archived or deleted.', 'wallet'),
      );
    const monthly = k.arr(d.monthly);
    const pending =
      d.balanceStatus === 'pending_migration' ||
      (d.balanceMinor === undefined && !d.balanceFormatted);
    return k.page(
      k.header('Account', d.name, k.pill(d.currency)),
      k.hero({
        label: 'Current balance',
        value: pending ? 'Updating…' : k.amount(d, 'balance'),
        tone: pending ? 'muted' : k.num(d.balanceMinor) < 0 ? 'expense' : undefined,
        sub: d.customType || d.type,
        aside:
          d.icon || d.color
            ? k.glyph(
                d.name,
                d.icon || (d.type === 'loan' ? 'swap' : d.type),
                undefined,
                40,
                d.color,
              )
            : k.accountIcon(d.type),
      }),
      monthly.length > 1
        ? k.card(
            k.columns({
              labels: monthly.map((m) => m.label),
              series: [
                {
                  name: 'Month-end balance',
                  values: monthly.map((m) => k.num(m.balanceMinor)),
                  tone: 'accent',
                },
              ],
              currency: d.currency,
              height: 160,
              title: 'Month-end balance',
            }),
          )
        : '',
      k.section(
        'Account details',
        k.card(
          k.kv([
            d.openingBalanceMinor !== undefined
              ? ['Opening balance', k.esc(k.money(d.openingBalanceMinor, d.currency))]
              : null,
            d.transactionCount !== undefined
              ? ['Transactions', k.esc(k.number(d.transactionCount))]
              : null,
            ['Counts toward total', k.esc(d.isIncludedInTotal === false ? 'No' : 'Yes')],
            d.includeInAnalytics !== undefined
              ? ['Included in analytics', k.esc(d.includeInAnalytics ? 'Yes' : 'No')]
              : null,
            d.createdAt ? ['Added', k.esc(k.date(d.createdAt))] : null,
          ]),
        ),
      ),
    );
  },
});

export const accountWidgets = [
  accountList,
  accountCard,
  accountCashFlow,
  balanceHistory,
  accountCompare,
  creditUtilization,
  accountTypes,
  accountActivity,
  lowBalance,
  accountTransfers,
  reconcile,
  accountDetail,
];
