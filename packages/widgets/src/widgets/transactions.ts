import { CATEGORIES, CUR, MERCHANTS, daysAgo, rng, series } from '../sample';
import { defineWidget, type Minor } from '../types';

type Tx = {
  id: string;
  title: string;
  type: string;
  amountMinor: Minor;
  amountFormatted?: string;
  currency: string;
  merchant?: string;
  occurredAt: number;
  categoryName?: string;
  categoryIcon?: string;
  categoryColor?: string;
  accountName?: string;
  accountType?: string;
  accountIcon?: string;
  accountColor?: string;
  status?: string;
  note?: string;
  tags?: string[];
  items?: Array<{ title: string; amountMinor: Minor; quantity?: number }>;
};

const amounts = series(24, 90_000, 0.9, 61);
const SAMPLE_TX: Tx[] = Array.from({ length: 24 }, (_, i) => {
  const c = CATEGORIES[i % 8]!;
  return {
    id: 'tx' + i,
    title: MERCHANTS[i % MERCHANTS.length]!,
    type: i === 5 || i === 17 ? 'income' : 'expense',
    amountMinor: i === 5 || i === 17 ? 1_250_000 : amounts[i]!,
    currency: CUR,
    merchant: MERCHANTS[i % MERCHANTS.length]!,
    occurredAt: daysAgo(Math.floor(i / 2), 9 + (i % 12)),
    categoryName: i === 5 || i === 17 ? 'Freelance' : c.name,
    categoryIcon: i === 5 || i === 17 ? '💼' : c.icon,
    categoryColor: i === 5 || i === 17 ? '#06B6D4' : undefined,
    accountName: i % 3 ? 'HDFC Savings' : 'HDFC Regalia',
  };
});

type Search = {
  query?: string;
  filters?: string[];
  items?: Tx[];
  totalCount?: number;
  sumMinor?: Minor;
  currency?: string;
  isDone?: boolean;
};

export const search = defineWidget<Search>({
  domain: 'transactions',
  name: 'search',
  title: 'Transaction search',
  description:
    'Search results with the query and filters as chips, match count and total, and the matching rows.',
  examples: [
    {
      query: 'swiggy',
      filters: ['Last 90 days', 'Food & dining'],
      items: SAMPLE_TX.filter((t) => t.title === 'Swiggy' || t.title === 'Zomato'),
      totalCount: 14,
      sumMinor: 682_400,
      currency: CUR,
      isDone: false,
    },
  ],
  empty: {
    query: 'netflix',
    filters: ['This month'],
    items: [],
    totalCount: 0,
    currency: CUR,
    isDone: true,
  },
  render: (d, k) => {
    const items = k.arr(d.items);
    const chips =
      (d.query ? k.pill('“' + d.query + '”', 'accent') : '') +
      k
        .arr(d.filters)
        .map((f) => k.pill(f))
        .join('');
    return k.page(
      k.header(
        'Ledger',
        'Transaction search',
        k.pill(k.plural(d.totalCount ?? items.length, 'match', 'matches')),
      ),
      chips ? '<div class="chips">' + chips + '</div>' : '',
      d.sumMinor !== undefined && items.length
        ? k.hero({
            label: 'Matching total',
            value: k.money(d.sumMinor, d.currency),
            aside: k.tile(k.icon('search', 19)),
          })
        : '',
      k.section(
        'Results',
        k.txList(
          items,
          'No matches on this page',
          d.isDone === false
            ? 'More results may be available on a later page.'
            : 'Try a different word or a wider date range.',
        ),
      ),
      d.isDone === false ? k.note('Ask for the next page to continue.') : '',
    );
  },
});

type Detail = Tx | null;

export const detail = defineWidget<Detail>({
  domain: 'transactions',
  name: 'detail',
  title: 'Transaction',
  description: 'One personal transaction with category, account, note, tags and line items.',
  examples: [
    {
      ...SAMPLE_TX[1]!,
      note: 'Weekly groceries',
      tags: ['home', 'monthly'],
      items: [
        { title: 'Basmati rice 5kg', amountMinor: 64_000 },
        { title: 'Olive oil', amountMinor: 89_000 },
        { title: 'Eggs (30)', amountMinor: 21_000, quantity: 1 },
      ],
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.title)
      return k.page(
        k.empty(
          'Transaction not found',
          'It may have been deleted. Deleted items stay in Trash for a while.',
          'receipt',
        ),
      );
    const kind = k
      .str(d.type, 'transaction')
      .replace(/_/g, ' ')
      .replace(/^./, (letter) => letter.toUpperCase());
    const tags = k.arr(d.tags);
    return k.page(
      k.header(
        'Ledger',
        d.title,
        d.status && d.status !== 'posted' ? k.pill(d.status.replace(/_/g, ' '), 'warn') : '',
      ),
      k.hero({
        label: kind,
        value: k.txAmount(d),
        tone: k.txSign(d.type).tone,
        sub: [
          d.merchant !== d.title ? d.merchant : '',
          d.categoryName,
          k.date(d.occurredAt, 'datetime'),
        ]
          .filter(Boolean)
          .join(' · '),
        aside:
          d.categoryName || d.categoryIcon || d.categoryColor
            ? k.categoryGlyph(d.categoryName, d.categoryIcon, d.categoryColor, 40)
            : k.tile(
                k.icon(
                  d.type === 'transfer' ? 'swap' : d.type === 'refund' ? 'restore' : 'receipt',
                  19,
                ),
              ),
      }),
      d.accountName
        ? k.list([
            k.row({
              lead:
                d.accountIcon || d.accountColor
                  ? k.glyph(
                      d.accountName,
                      d.accountIcon || d.accountType || 'wallet',
                      undefined,
                      34,
                      d.accountColor,
                    )
                  : k.accountIcon(d.accountType),
              title: d.accountName,
              sub: d.accountType || 'Account',
            }),
          ])
        : '',
      tags.length
        ? k.section(
            'Tags',
            '<div class="chips">' + tags.map((t) => k.pill('#' + t)).join('') + '</div>',
          )
        : '',
      d.note ? k.section('Note', k.card(k.esc(d.note))) : '',
      k.arr(d.items).length ? k.section('Line items', k.lineItems(d.items, d.currency)) : '',
    );
  },
});

type BulkTransactions = {
  ok: boolean;
  operation: 'add' | 'edit' | 'trash' | string;
  itemCount: number;
  succeeded: number;
  failed: number;
  blocked: number;
  results: Array<{
    index: number;
    status: string;
    transactionId?: string;
    title?: string;
    amountFormatted?: string;
    amountMinor?: Minor;
    currency?: string;
    changedFields?: string[];
    code?: string;
    replayed?: boolean;
  }>;
};

export const bulk = defineWidget<BulkTransactions>({
  domain: 'transactions',
  name: 'bulk',
  title: 'Bulk transaction changes',
  description:
    'A compact outcome summary for bulk transaction add, edit and move-to-Trash operations, including blocked rows and validation errors.',
  invoking: 'Updating transactions…',
  invoked: 'Transaction batch complete',
  examples: [
    {
      ok: false,
      operation: 'edit',
      itemCount: 3,
      succeeded: 0,
      failed: 1,
      blocked: 2,
      results: [
        { index: 0, status: 'not_applied', title: 'Groceries' },
        { index: 1, status: 'rejected', title: 'Airport taxi', code: 'TRANSACTION_CHANGED' },
        { index: 2, status: 'not_applied', title: 'Coffee' },
      ],
    },
  ],
  empty: {
    ok: true,
    operation: 'add',
    itemCount: 0,
    succeeded: 0,
    failed: 0,
    blocked: 0,
    results: [],
  },
  render: (d, k) => {
    const results = k.arr(d.results);
    if (d.itemCount === 0 && results.length === 0) {
      return k.page(
        k.header('Transaction batch', 'No transactions'),
        k.empty('No batch results', 'Results will appear here after a bulk transaction change.'),
      );
    }
    const verb =
      d.operation === 'trash' ? 'Moved to Trash' : d.operation === 'edit' ? 'Edited' : 'Added';
    const details = results.map((result) => {
      const tone =
        result.status === 'rejected'
          ? 'expense'
          : result.status === 'not_applied'
            ? 'warn'
            : 'income';
      const status = result.status.replace(/_/g, ' ');
      return k.row({
        lead: k.tile(k.icon(tone === 'income' ? 'check' : tone === 'expense' ? 'alert' : 'clock')),
        title: result.title || 'Transaction ' + (result.index + 1),
        sub: [
          result.changedFields?.length ? 'Changed: ' + result.changedFields.join(', ') : '',
          result.code ? 'Error: ' + result.code : '',
          result.transactionId ? 'ID ' + result.transactionId : '',
          result.replayed ? 'Original result' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        value:
          result.amountFormatted ||
          (result.amountMinor === undefined ? '' : k.money(result.amountMinor, result.currency)),
        badge: k.pill(status, tone),
      });
    });
    const outcome = d.ok
      ? k.note(
          'The full batch was applied atomically. Retrying with the same batch ID returns the original result.',
        )
      : k.notice(
          'No transactions were changed. Fix the rejected rows and submit a new batch ID.',
          'warn',
        );
    return k.page(
      k.header('Transaction batch', k.plural(d.itemCount, 'transaction')),
      k.hero({
        label: d.ok ? verb : 'Batch not applied',
        value: k.number(d.succeeded) + ' of ' + k.number(d.itemCount),
        sub: k.number(d.failed) + ' rejected · ' + k.number(d.blocked) + ' not applied',
        tone: d.ok ? 'income' : 'warn',
        aside: k.tile(k.icon(d.ok ? 'check' : 'alert', 19)),
      }),
      outcome,
      details.length ? k.section('Rows', k.list(details)) : '',
    );
  },
});

type Receipt = {
  merchant: string;
  address?: string;
  occurredAt: number;
  currency: string;
  items: Array<{ title: string; quantity?: number; amountMinor: Minor }>;
  taxMinor?: Minor;
  tipMinor?: Minor;
  discountMinor?: Minor;
  paymentMethod?: string;
};

export const receipt = defineWidget<Receipt>({
  domain: 'transactions',
  name: 'receipt',
  title: 'Receipt',
  description: 'A scanned or itemized receipt: line items, subtotal, tax, tip, discount and total.',
  examples: [
    {
      merchant: 'Blue Tokai Coffee',
      address: 'Indiranagar, Bengaluru',
      occurredAt: daysAgo(0, 9),
      currency: CUR,
      items: [
        { title: 'Flat white', quantity: 2, amountMinor: 52_000 },
        { title: 'Almond croissant', amountMinor: 24_000 },
        { title: 'Cold brew bottle', amountMinor: 32_000 },
      ],
      taxMinor: 5_400,
      tipMinor: 5_000,
      discountMinor: 10_000,
      paymentMethod: 'HDFC Regalia •••• 0094',
    },
  ],
  empty: { merchant: '', occurredAt: 0, currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.empty(
          'No receipt attached',
          'Scan or attach a receipt to see its line items.',
          'receipt',
        ),
      );
    const subtotal = k.sum(items.map((i) => i.amountMinor));
    const total = subtotal + k.num(d.taxMinor) + k.num(d.tipMinor) - k.num(d.discountMinor);
    const totals = [k.row({ title: 'Subtotal', value: k.money(subtotal, d.currency) })];
    if (k.num(d.discountMinor))
      totals.push(
        k.row({ title: 'Discount', value: k.money(-k.num(d.discountMinor), d.currency) }),
      );
    if (k.num(d.taxMinor))
      totals.push(k.row({ title: 'Tax', value: k.money(d.taxMinor, d.currency) }));
    if (k.num(d.tipMinor))
      totals.push(k.row({ title: 'Tip', value: k.money(d.tipMinor, d.currency) }));
    return k.page(
      k.header('Receipt', d.merchant || 'Purchase'),
      k.hero({
        label: 'Receipt total',
        value: k.money(total, d.currency),
        tone: 'expense',
        sub: [d.address, k.date(d.occurredAt, 'datetime')].filter(Boolean).join(' · '),
        aside: k.tile(k.icon('receipt', 19)),
      }),
      k.section(
        'Line items',
        k.lineItems(items, d.currency),
        k.text(k.plural(items.length, 'item')),
      ),
      k.section('Breakdown', k.list(totals)),
      d.paymentMethod ? k.note('Paid with ' + d.paymentMethod) : '',
    );
  },
});

type Items = {
  title: string;
  currency: string;
  items: Array<{
    title: string;
    quantity?: number;
    unitMinor?: Minor;
    amountMinor: Minor;
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
  }>;
};

export const lineItemTable = defineWidget<Items>({
  domain: 'transactions',
  name: 'lineItems',
  title: 'Line items',
  description:
    'The items inside one purchase with quantity, unit price and total, highlighting the priciest item.',
  examples: [
    {
      title: 'BigBasket order',
      currency: CUR,
      items: [
        {
          title: 'Coffee beans 250g',
          quantity: 2,
          unitMinor: 48_000,
          amountMinor: 96_000,
          categoryName: 'Groceries',
        },
        {
          title: 'Oat milk 1L',
          quantity: 3,
          unitMinor: 18_000,
          amountMinor: 54_000,
          categoryName: 'Groceries',
        },
        {
          title: 'Bananas',
          quantity: 1,
          unitMinor: 6_000,
          amountMinor: 6_000,
          categoryName: 'Groceries',
        },
        {
          title: 'Dish soap',
          quantity: 1,
          unitMinor: 21_000,
          amountMinor: 21_000,
          categoryName: 'Household',
        },
      ],
    },
  ],
  empty: { title: 'Purchase', currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Line items', d.title),
        k.empty('No line items', 'This transaction was recorded as a single amount.', 'receipt'),
      );
    let top = items[0]!;
    let total = 0;
    for (const i of items) {
      const amount = k.num(i.amountMinor);
      total += amount;
      if (amount > k.num(top.amountMinor)) top = i;
    }
    return k.page(
      k.header('Line items', d.title, k.pill(k.plural(items.length, 'item'))),
      k.hero({
        label: 'Items total',
        value: k.money(total, d.currency),
        aside: k.tile(k.icon('receipt', 19)),
      }),
      k.list(
        items.map((i) =>
          k.row({
            lead: k.categoryGlyph(i.categoryName, i.categoryIcon, i.categoryColor),
            title: i.title,
            sub: [
              i.categoryName,
              'Qty ' + (i.quantity ?? 1),
              i.unitMinor === undefined ? '' : k.money(i.unitMinor, d.currency) + ' each',
            ]
              .filter(Boolean)
              .join(' · '),
            value: k.money(i.amountMinor, d.currency),
            badge: i === top && items.length > 1 ? k.pill('Highest amount') : '',
          }),
        ),
      ),
    );
  },
});

type Ranked = { currency: string; period: string; items: Tx[] };

export const largest = defineWidget<Ranked>({
  domain: 'transactions',
  name: 'largest',
  title: 'Largest transactions',
  description: 'The biggest expenses in a period, ranked with category, merchant and date.',
  examples: [
    {
      currency: CUR,
      period: 'November',
      items: SAMPLE_TX.filter((t) => t.type === 'expense').slice(0, 10),
    },
  ],
  empty: { currency: CUR, period: 'This month', items: [] },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .slice()
      .sort((a, b) => k.num(b.amountMinor) - k.num(a.amountMinor))
      .slice(0, 8);
    if (!items.length)
      return k.page(
        k.header('Largest', d.period),
        k.empty('No expenses', 'Nothing spent in this period yet.', 'receipt'),
      );
    return k.page(
      k.header('Largest transactions', d.period, k.pill(k.plural(items.length, 'result'))),
      k.list(
        items.map((t, i) =>
          k.row({
            lead: k.categoryGlyph(t.categoryName, t.categoryIcon, t.categoryColor),
            title: t.title,
            sub: [
              t.merchant && t.merchant !== t.title ? t.merchant : '',
              t.categoryName,
              k.date(t.occurredAt, 'day'),
            ]
              .filter(Boolean)
              .join(' · '),
            value: k.txAmount(t),
            valueTone: k.txSign(t.type).tone,
            valueSub: '#' + (i + 1),
          }),
        ),
      ),
    );
  },
});

export const recent = defineWidget<{ items?: Tx[] }>({
  domain: 'transactions',
  name: 'recent',
  title: 'Recent activity',
  description: 'The latest transactions in a compact list.',
  examples: [{ items: SAMPLE_TX.slice(0, 6) }],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items).slice(0, 8);
    return k.page(
      k.header(
        'Ledger',
        'Latest activity',
        items.length ? k.pill(k.plural(items.length, 'transaction')) : '',
      ),
      k.txList(items, 'No recent activity', 'New transactions will show up here.'),
    );
  },
});

export const byDay = defineWidget<{ currency: string; items?: Tx[] }>({
  domain: 'transactions',
  name: 'byDay',
  title: 'Transactions by day',
  description: 'Transactions grouped under day headings with each day’s spending total.',
  examples: [{ currency: CUR, items: SAMPLE_TX.slice(0, 12) }],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Activity', 'By day'),
        k.empty('No transactions', undefined, 'calendar'),
      );
    const days = new Map<string, { label: string; items: Tx[]; spent: number }>();
    for (const t of items) {
      const key = k.date(t.occurredAt);
      let day = days.get(key);
      if (!day) {
        day = { label: key || 'Date unavailable', items: [], spent: 0 };
        days.set(key, day);
      }
      day.items.push(t);
      if (t.type === 'expense') day.spent += k.num(t.amountMinor);
    }
    return k.page(
      k.header('Ledger', 'Transactions by day', k.pill(k.plural(items.length, 'transaction'))),
      Array.from(days.values(), (day) =>
        k.section(
          day.label,
          k.txList(day.items),
          k.text('Spent ' + k.money(day.spent, d.currency), 'expense'),
        ),
      ).join(''),
    );
  },
});

type Cal = {
  currency: string;
  year: number;
  month: number;
  days: Record<string, number>;
  today?: number;
};
const calNext = rng(71);
const calDays: Record<string, number> = {};
for (let day = 1; day <= 26; day++)
  if (calNext() > 0.15) calDays[String(day)] = Math.round(calNext() * 400_000);

export const spendCalendar = defineWidget<Cal>({
  domain: 'transactions',
  name: 'calendar',
  title: 'Spending calendar',
  description:
    'A month calendar shaded by how much you spent each day, with the busiest day called out.',
  examples: [{ currency: CUR, year: 2026, month: 10, days: calDays, today: 26 }],
  empty: { currency: CUR, year: 2026, month: 10, days: {} },
  render: (d, k) => {
    const keys = Object.keys(d.days || {});
    const title = k.date(Date.UTC(d.year, d.month, 15), 'month');
    if (!keys.length)
      return k.page(
        k.header('Calendar', title),
        k.empty(
          'No spending this month',
          'Days you spend money on will be shaded here.',
          'calendar',
        ),
      );
    let top = keys[0]!;
    let total = 0;
    for (const key of keys) {
      const value = d.days[key]!;
      total += value;
      if (value > d.days[top]!) top = key;
    }
    return k.page(
      k.header('Spending calendar', title),
      k.hero({
        label: 'Spent this month',
        value: k.money(total, d.currency),
        tone: 'expense',
        sub: k.plural(keys.length, 'day') + ' with spending',
        aside: k.tile(k.icon('calendar', 19)),
      }),
      k.card(
        k.calendar({
          year: d.year,
          month: d.month,
          values: d.days,
          currency: d.currency,
          today: d.today,
        }),
      ),
      k.list([
        k.row({
          lead: k.tile(k.icon('calendar')),
          title: 'Highest spending day',
          sub: k.date(Date.UTC(d.year, d.month, Number(top)), 'day'),
          value: k.money(d.days[top], d.currency),
          valueTone: 'expense',
        }),
      ]),
    );
  },
});

export const uncategorized = defineWidget<{ items?: Tx[]; suggestions?: Record<string, string> }>({
  domain: 'transactions',
  name: 'uncategorized',
  title: 'Needs a category',
  description: 'Transactions without a category, with a suggested category for each.',
  examples: [
    {
      items: SAMPLE_TX.slice(6, 10).map((t) => ({
        ...t,
        categoryName: undefined,
        categoryIcon: undefined,
        categoryColor: undefined,
      })),
      suggestions: { tx6: 'Food & dining', tx7: 'Groceries', tx8: 'Transport', tx9: 'Shopping' },
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Review', 'Needs a category'),
        k.empty(
          'All categorized',
          'Every transaction has a category. Analytics are complete.',
          'check',
        ),
      );
    const s = d.suggestions || {};
    return k.page(
      k.header('Review', 'Needs a category', k.pill(k.plural(items.length, 'transaction'), 'warn')),
      k.list(
        items.map((t) =>
          k.row({
            lead: k.tile(k.icon('tag')),
            title: t.title,
            sub: [k.date(t.occurredAt, 'day'), s[t.id] ? 'Suggested: ' + s[t.id] : 'No suggestion']
              .filter(Boolean)
              .join(' · '),
            value: k.txAmount(t),
            valueTone: k.txSign(t.type).tone,
          }),
        ),
      ),
      k.actions(
        k.ask(
          'Categorize these',
          'Categorize my uncategorized transactions using the suggestions.',
        ),
      ),
    );
  },
});

type Dupes = { currency: string; pairs: Array<{ a: Tx; b: Tx; reason: string }> };

export const duplicates = defineWidget<Dupes>({
  domain: 'transactions',
  name: 'duplicates',
  title: 'Possible duplicates',
  description:
    'Pairs of transactions that look like the same purchase recorded twice, with why they match.',
  examples: [
    {
      currency: CUR,
      pairs: [
        {
          a: SAMPLE_TX[2]!,
          b: {
            ...SAMPLE_TX[2]!,
            id: 'dup1',
            occurredAt: SAMPLE_TX[2]!.occurredAt + 120_000,
            accountName: 'HDFC Savings',
          },
          reason: 'Same amount and merchant, 2 minutes apart',
        },
        {
          a: SAMPLE_TX[9]!,
          b: { ...SAMPLE_TX[9]!, id: 'dup2', occurredAt: SAMPLE_TX[9]!.occurredAt + 86_400_000 },
          reason: 'Same amount and merchant, next day',
        },
      ],
    },
  ],
  empty: { currency: CUR, pairs: [] },
  render: (d, k) => {
    const pairs = k.arr(d.pairs);
    if (!pairs.length)
      return k.page(
        k.header('Review', 'Possible duplicates'),
        k.empty('No duplicates found', 'Nothing looks like it was recorded twice.', 'check'),
      );
    return k.page(
      k.header('Review', 'Possible duplicates', k.pill(k.plural(pairs.length, 'pair'), 'warn')),
      pairs
        .map((p, i) =>
          k.section(
            'Pair ' + (i + 1),
            k.list([
              k.row({ lead: k.tile(k.icon('alert')), title: p.reason }),
              k.txRow(p.a, { showAccount: true }),
              k.txRow(p.b, { showAccount: true }),
            ]),
          ),
        )
        .join(''),
    );
  },
});

export const refunds = defineWidget<{
  currency: string;
  items: Array<Tx & { originalTitle?: string; expectedAt?: number; received?: boolean }>;
}>({
  domain: 'transactions',
  name: 'refunds',
  title: 'Refunds',
  description: 'Refunds received and still expected, with the purchase each one belongs to.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          id: 'r1',
          title: 'Amazon refund',
          type: 'refund',
          amountMinor: 549_900,
          currency: CUR,
          occurredAt: daysAgo(4),
          originalTitle: 'Sony headphones',
          received: true,
        },
        {
          id: 'r2',
          title: 'IndiGo cancellation',
          type: 'refund',
          amountMinor: 812_000,
          currency: CUR,
          occurredAt: daysAgo(10),
          originalTitle: 'BLR → GOI flight',
          expectedAt: daysAgo(-5),
          received: false,
        },
        {
          id: 'r3',
          title: 'Decathlon return',
          type: 'refund',
          amountMinor: 179_900,
          currency: CUR,
          occurredAt: daysAgo(18),
          originalTitle: 'Running shoes',
          received: true,
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Refunds', 'Money coming back'),
        k.empty('No refunds', 'Refunds you record or expect will be tracked here.', 'restore'),
      );
    const pending = items.filter((r) => r.received === false);
    return k.page(
      k.header('Refunds', 'Money coming back'),
      k.hero({
        label: 'Received',
        value: k.money(
          k.sum(items.filter((r) => r.received !== false).map((r) => r.amountMinor)),
          d.currency,
        ),
        tone: 'income',
        sub: pending.length
          ? k.money(k.sum(pending.map((r) => r.amountMinor)), d.currency) + ' still expected'
          : 'No refunds outstanding',
        aside: k.tile(k.icon('restore', 19)),
      }),
      k.list(
        items.map((r) =>
          k.row({
            lead:
              r.categoryName || r.categoryIcon || r.categoryColor
                ? k.categoryGlyph(r.categoryName, r.categoryIcon, r.categoryColor)
                : k.tile(k.icon('restore')),
            title: r.title,
            sub: [
              r.originalTitle ? 'For ' + r.originalTitle : '',
              r.received === false
                ? r.expectedAt
                  ? 'Expected ' + k.date(r.expectedAt, 'day')
                  : 'Pending'
                : 'Received ' + k.date(r.occurredAt, 'day'),
            ]
              .filter(Boolean)
              .join(' · '),
            value: k.txAmount(r),
            valueTone: r.received === false ? 'muted' : 'income',
            badge: r.received === false ? k.pill('Pending', 'warn') : k.pill('Received', 'income'),
          }),
        ),
      ),
    );
  },
});

export const pending = defineWidget<{ currency: string; items?: Tx[] }>({
  domain: 'transactions',
  name: 'pending',
  title: 'Pending transactions',
  description:
    'Transactions not yet posted (scheduled, awaiting confirmation or syncing) and their total.',
  examples: [
    {
      currency: CUR,
      items: SAMPLE_TX.slice(0, 3).map((t, i) => ({
        ...t,
        status: i === 0 ? 'scheduled' : i === 1 ? 'pending' : 'syncing',
        occurredAt: daysAgo(-i - 1),
      })),
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Pending', 'Not yet posted'),
        k.empty('Nothing pending', 'Everything has posted.', 'check'),
      );
    return k.page(
      k.header('Ledger', 'Not yet posted', k.pill(k.plural(items.length, 'transaction'), 'warn')),
      k.hero({
        label: 'Pending expenses',
        value: k.money(
          k.sum(items.filter((t) => t.type === 'expense').map((t) => t.amountMinor)),
          d.currency,
        ),
        tone: 'expense',
        aside: k.tile(k.icon('clock', 19)),
      }),
      k.list(
        items.map((t) =>
          k.row({
            lead:
              t.categoryName || t.categoryIcon || t.categoryColor
                ? k.categoryGlyph(t.categoryName, t.categoryIcon, t.categoryColor)
                : k.tile(k.icon('clock')),
            title: t.title,
            sub: [t.categoryName, k.date(t.occurredAt, 'day'), t.accountName]
              .filter(Boolean)
              .join(' · '),
            badge: k.pill(k.str(t.status, 'Pending').replace(/_/g, ' '), 'warn'),
            value: k.txAmount(t),
            valueTone: k.txSign(t.type).tone,
          }),
        ),
      ),
    );
  },
});

type Saved = {
  action: 'created' | 'updated' | 'deleted';
  transaction: Tx;
  balanceAfterMinor?: Minor;
  restoreUntil?: number;
};

export const saved = defineWidget<Saved | null>({
  domain: 'transactions',
  name: 'saved',
  title: 'Transaction saved',
  description:
    'Confirmation after adding, editing or deleting a transaction, with the account balance after it.',
  examples: [
    { action: 'created', transaction: SAMPLE_TX[0]!, balanceAfterMinor: 15_342_000 },
    { action: 'deleted', transaction: SAMPLE_TX[3]!, restoreUntil: daysAgo(-30) },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.transaction)
      return k.page(k.empty('Nothing was saved', 'No transaction was changed.', 'receipt'));
    const t = d.transaction;
    const verb =
      d.action === 'created' ? 'Added' : d.action === 'updated' ? 'Updated' : 'Moved to Trash';
    return k.page(
      k.header('Ledger', t.title, k.pill(verb, d.action === 'deleted' ? 'warn' : 'income')),
      k.hero({
        label: k
          .str(t.type, 'Transaction')
          .replace(/_/g, ' ')
          .replace(/^./, (letter) => letter.toUpperCase()),
        value: k.txAmount(t),
        tone: k.txSign(t.type).tone,
        sub: [
          t.merchant !== t.title ? t.merchant : '',
          t.categoryName,
          t.accountName,
          k.date(t.occurredAt, 'day'),
          t.status !== 'posted' ? t.status?.replace(/_/g, ' ') : '',
        ]
          .filter(Boolean)
          .join(' · '),
        aside:
          t.categoryName || t.categoryIcon || t.categoryColor
            ? k.categoryGlyph(t.categoryName, t.categoryIcon, t.categoryColor, 40)
            : k.tile(k.icon(d.action === 'deleted' ? 'trash' : 'check', 19)),
      }),
      k.arr(t.items).length ? k.section('Line items', k.lineItems(t.items, t.currency)) : '',
      d.balanceAfterMinor !== undefined
        ? k.note(
            (t.accountName || 'Account') +
              ' balance is now ' +
              k.money(d.balanceAfterMinor, t.currency) +
              '.',
          )
        : '',
      d.restoreUntil
        ? k.note('You can restore it from Trash until ' + k.date(d.restoreUntil) + '.')
        : '',
    );
  },
});

type Tags = { currency: string; tags: Array<{ tag: string; count: number; amountMinor: Minor }> };

export const tags = defineWidget<Tags>({
  domain: 'transactions',
  name: 'tags',
  title: 'Spending by tag',
  description: 'Totals and counts for each tag you use on transactions, ranked.',
  examples: [
    {
      currency: CUR,
      tags: [
        { tag: 'goa-trip', count: 18, amountMinor: 3_820_000 },
        { tag: 'work', count: 12, amountMinor: 1_460_000 },
        { tag: 'home', count: 22, amountMinor: 1_210_000 },
        { tag: 'gifts', count: 5, amountMinor: 640_000 },
        { tag: 'reimbursable', count: 7, amountMinor: 520_000 },
      ],
    },
  ],
  empty: { currency: CUR, tags: [] },
  render: (d, k) => {
    const list = k.arr(d.tags);
    if (!list.length)
      return k.page(
        k.header('Tags', 'Spending by tag'),
        k.empty('No tags yet', 'Add #tags to transactions to group them across categories.', 'tag'),
      );
    return k.page(
      k.header('Tags', 'Spending by tag', k.pill(k.plural(list.length, 'tag'))),
      k.list(
        list
          .slice()
          .sort((a, b) => k.num(b.amountMinor) - k.num(a.amountMinor))
          .map((t) =>
            k.row({
              lead: k.tile(k.icon('tag')),
              title: '#' + t.tag,
              sub: k.plural(t.count, 'transaction'),
              value: k.money(t.amountMinor, d.currency),
              valueTone: 'expense',
            }),
          ),
      ),
    );
  },
});

type PeriodCategory = { name: string; amountMinor: Minor; icon?: string; color?: string };

type SpendPeriod = {
  label: string;
  totalMinor: Minor;
  count: number;
  categories: PeriodCategory[];
};

type Compare = { currency: string; a: SpendPeriod; b: SpendPeriod };

export const comparePeriods = defineWidget<Compare>({
  domain: 'transactions',
  name: 'compare',
  title: 'Compare two periods',
  description: 'Spending in two periods side by side, overall and per category, with the change.',
  examples: [
    {
      currency: CUR,
      a: {
        label: 'October',
        totalMinor: 3_904_000,
        count: 96,
        categories: [
          { name: 'Food & dining', amountMinor: 1_120_000 },
          { name: 'Groceries', amountMinor: 820_000 },
          { name: 'Transport', amountMinor: 410_000 },
          { name: 'Shopping', amountMinor: 980_000 },
        ],
      },
      b: {
        label: 'November',
        totalMinor: 4_218_050,
        count: 104,
        categories: [
          { name: 'Food & dining', amountMinor: 845_000 },
          { name: 'Groceries', amountMinor: 910_000 },
          { name: 'Transport', amountMinor: 436_500 },
          { name: 'Shopping', amountMinor: 1_420_000 },
        ],
      },
    },
  ],
  empty: {
    currency: CUR,
    a: { label: 'Last month', totalMinor: 0, count: 0, categories: [] },
    b: { label: 'This month', totalMinor: 0, count: 0, categories: [] },
  },
  render: (d, k) => {
    if (!d.a.count && !d.b.count && !k.num(d.a.totalMinor) && !k.num(d.b.totalMinor))
      return k.page(
        k.header('Compare', d.a.label + ' vs ' + d.b.label),
        k.empty('Nothing to compare', 'Neither period has spending yet.', 'swap'),
      );
    const before = new Map(k.arr(d.a.categories).map((c) => [c.name, c]));
    const after = new Map(k.arr(d.b.categories).map((c) => [c.name, c]));
    const names = new Set([...after.keys(), ...before.keys()]);
    const initial = k.num(d.a.totalMinor);
    const difference = k.num(d.b.totalMinor) - initial;
    const change = initial ? difference / Math.abs(initial) : null;
    return k.page(
      k.header('Compare spending', d.a.label + ' vs ' + d.b.label, k.delta(change, 'down')),
      k.hero({
        label: 'Change in spending',
        value: k.money(difference, d.currency, { sign: true }),
        tone: difference > 0 ? 'expense' : difference < 0 ? 'income' : undefined,
        aside: k.tile(k.icon('swap', 19)),
      }),
      k.list(
        [d.a, d.b].map((period) =>
          k.row({
            lead: k.tile(k.icon('calendar')),
            title: period.label,
            sub: k.plural(period.count, 'transaction'),
            value: k.money(period.totalMinor, d.currency),
            valueTone: 'expense',
          }),
        ),
      ),
      k.section(
        'By category',
        k.list(
          Array.from(names, (name) => {
            const a = before.get(name);
            const b = after.get(name);
            const diff = k.num(b?.amountMinor) - k.num(a?.amountMinor);
            return k.row({
              lead: k.categoryGlyph(name, b?.icon ?? a?.icon, b?.color ?? a?.color),
              title: name,
              sub:
                d.a.label +
                ' ' +
                k.money(a?.amountMinor ?? 0, d.currency) +
                ' · ' +
                d.b.label +
                ' ' +
                k.money(b?.amountMinor ?? 0, d.currency),
              value: k.money(diff, d.currency, { sign: true }),
              valueTone: diff > 0 ? 'expense' : diff < 0 ? 'income' : null,
            });
          }),
        ),
      ),
    );
  },
});

type Attachments = {
  items: Array<{
    title: string;
    kind: 'receipt' | 'invoice' | 'warranty' | 'photo';
    occurredAt: number;
    transactionTitle: string;
    sizeKb?: number;
  }>;
};

export const attachments = defineWidget<Attachments>({
  domain: 'transactions',
  name: 'attachments',
  title: 'Receipts and attachments',
  description: 'Files attached to transactions — receipts, invoices, warranties — newest first.',
  examples: [
    {
      items: [
        {
          title: 'blue-tokai.jpg',
          kind: 'receipt',
          occurredAt: daysAgo(0),
          transactionTitle: 'Blue Tokai',
          sizeKb: 412,
        },
        {
          title: 'Sony WH-1000XM6 invoice.pdf',
          kind: 'invoice',
          occurredAt: daysAgo(12),
          transactionTitle: 'Amazon',
          sizeKb: 188,
        },
        {
          title: 'Warranty card.pdf',
          kind: 'warranty',
          occurredAt: daysAgo(12),
          transactionTitle: 'Amazon',
          sizeKb: 96,
        },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Attachments', 'Receipts & files'),
        k.empty(
          'No attachments',
          'Attach a receipt or invoice to a transaction to keep it here.',
          'receipt',
        ),
      );
    return k.page(
      k.header('Attachments', 'Receipts & files', k.pill(k.plural(items.length, 'file'))),
      k.list(
        items.map((a) =>
          k.row({
            lead: k.tile(
              k.icon(a.kind === 'photo' ? 'eye' : a.kind === 'warranty' ? 'shield' : 'receipt'),
            ),
            title: a.title,
            sub: [a.transactionTitle, k.date(a.occurredAt, 'day')].filter(Boolean).join(' · '),
            badge: k.pill(a.kind.replace(/^./, (letter) => letter.toUpperCase())),
            value: a.sizeKb === undefined ? '' : k.number(a.sizeKb) + ' KB',
          }),
        ),
      ),
    );
  },
});

export const transactionWidgets = [
  search,
  detail,
  bulk,
  receipt,
  lineItemTable,
  largest,
  recent,
  byDay,
  spendCalendar,
  uncategorized,
  duplicates,
  refunds,
  pending,
  saved,
  tags,
  comparePeriods,
  attachments,
];
