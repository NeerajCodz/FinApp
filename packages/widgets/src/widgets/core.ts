/**
 * The original five widgets (overview, transactions, group balances, expense detail, settle-up).
 * Their ids and URIs predate the `<domain>.<name>` scheme and stay unchanged so existing tool
 * links keep working. Data contracts match the existing MCP tool results.
 */
import { CUR, DAY, NOW, daysAgo } from '../sample';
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
  status?: string;
  items?: Array<{
    id?: string;
    title: string;
    amountMinor: Minor;
    quantity?: number;
    participantIds?: string[];
  }>;
};

type Overview = {
  period?: { startAt: number; endAt: number };
  currency: string;
  incomeMinor: Minor;
  spentMinor: Minor;
  netMinor: Minor;
  spendingTrend?: number[];
  totals?: Array<{ currency: string; balanceMinor: Minor; balanceFormatted?: string }>;
  incompleteTotals?: Array<{
    currency: string;
    status?: 'pending_migration';
    readyAccountCount?: number;
    pendingAccountCount?: number;
    knownSubtotalMinor?: Minor;
    knownSubtotalFormatted?: string;
  }>;
  accounts?: Array<{
    id: string;
    name: string;
    type: string;
    customType?: string;
    icon?: string;
    color?: string;
    currency: string;
    balanceMinor?: Minor;
    balanceFormatted?: string;
    balanceStatus?: 'ready' | 'pending_migration';
    isIncludedInTotal?: boolean;
  }>;
  categoryLimits?: Array<{
    categoryId: string;
    name: string;
    icon?: string;
    color?: string;
    currency: string;
    limitMinor: Minor;
    spentMinor: Minor;
    remainingMinor?: Minor;
    progress?: number;
  }>;
  recent?: Tx[];
};

export const overview = defineWidget<Overview>({
  id: 'overview',
  name: 'overview',
  domain: 'core',
  uri: 'ui://finapp/overview.v1.html',
  title: 'Financial overview',
  description:
    'Net, income and spending for the period, account balances and category limit progress.',
  invoking: 'Gathering your accounts…',
  invoked: 'Overview ready',
  examples: [
    {
      period: { startAt: NOW - 30 * DAY, endAt: NOW },
      currency: CUR,
      incomeMinor: 9_500_000,
      spentMinor: 4_218_050,
      netMinor: 5_281_950,
      spendingTrend: [82000, 146000, 64000, 221000, 98000, 175000, 112000, 160000],
      totals: [{ currency: CUR, balanceMinor: 18_742_300 }],
      accounts: [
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
          name: 'Cash',
          type: 'cash',
          currency: CUR,
          balanceMinor: 322_300,
          isIncludedInTotal: true,
        },
        {
          id: 'a3',
          name: 'Credit card',
          type: 'card',
          currency: CUR,
          balanceMinor: -1_200_000,
          isIncludedInTotal: true,
        },
      ],
      categoryLimits: [
        {
          categoryId: 'c1',
          name: 'Food & dining',
          icon: '🍜',
          color: '#F59E0B',
          currency: CUR,
          limitMinor: 1_200_000,
          spentMinor: 845_000,
          progress: 0.704,
        },
        {
          categoryId: 'c2',
          name: 'Transport',
          icon: '🚕',
          color: '#0EA5E9',
          currency: CUR,
          limitMinor: 400_000,
          spentMinor: 436_500,
          progress: 1.091,
        },
      ],
      recent: [
        {
          id: 'r1',
          title: 'Blue Tokai',
          type: 'expense',
          amountMinor: 42_000,
          currency: CUR,
          occurredAt: daysAgo(1),
        },
        {
          id: 'r2',
          title: 'Salary',
          type: 'income',
          amountMinor: 9_500_000,
          currency: CUR,
          occurredAt: daysAgo(3),
        },
      ],
    },
  ],
  empty: { currency: CUR, incomeMinor: 0, spentMinor: 0, netMinor: 0 },
  render: (d, k) => {
    const accounts = k.arr(d.accounts);
    const limits = k.arr(d.categoryLimits);
    const recent = k.arr(d.recent);
    const trend = k.arr(d.spendingTrend);
    const totals = k.arr(d.totals);
    const incomplete = k.arr(d.incompleteTotals);
    const net = k.num(d.netMinor);
    const nothing =
      !accounts.length &&
      !recent.length &&
      !limits.length &&
      !totals.length &&
      !incomplete.length &&
      !net &&
      !k.num(d.incomeMinor) &&
      !k.num(d.spentMinor);
    const period = d.period
      ? k.date(d.period.startAt, 'day') + ' – ' + k.date(d.period.endAt, 'day')
      : 'This period';
    if (nothing)
      return k.page(
        k.header('Financial overview', period),
        k.empty(
          'Nothing here yet',
          'Add an account or a transaction to see your overview.',
          'wallet',
        ),
      );
    return k.page(
      k.header('Financial overview', period),
      k.hero({
        label: 'Net this period',
        value: k.amount(d, 'net') || k.money(net, d.currency, { sign: true }),
        tone: k.toneOf(net),
        aside: k.tile(k.icon('wallet', 19), 'accent'),
        chart:
          trend.length > 1 ? k.sparkline(trend, { tone: 'expense', height: 44, bars: true }) : '',
      }),
      k.stats([
        { label: 'Income', value: k.amount(d, 'income'), tone: 'income' },
        { label: 'Spent', value: k.amount(d, 'spent'), tone: 'expense' },
      ]),
      k.section(
        'Balance totals',
        k.list([
          ...totals.map((t) =>
            k.row({
              lead: k.tile(k.icon('wallet')),
              title: 'Balance ' + t.currency,
              value: k.amount(t, 'balance'),
              valueTone: k.num(t.balanceMinor) < 0 ? 'expense' : null,
            }),
          ),
          ...incomplete.map((t) => {
            const subtotal = k.amount(t, 'knownSubtotal');
            return k.row({
              lead: k.tile(k.icon('clock')),
              title: (subtotal ? 'Known subtotal ' : 'Balance ') + t.currency,
              sub: t.pendingAccountCount
                ? k.plural(t.pendingAccountCount, 'account') + ' updating'
                : 'Balance updating',
              value: subtotal || 'Updating…',
              valueTone: 'muted',
            });
          }),
        ]),
      ),
      accounts.length
        ? k.section(
            'Accounts',
            k.list(
              accounts.map((a) => {
                const pending =
                  a.balanceStatus === 'pending_migration' ||
                  (a.balanceMinor === undefined && !a.balanceFormatted);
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
                  sub: a.customType || a.type,
                  value: pending ? 'Updating…' : k.amount(a, 'balance'),
                  valueSub: a.isIncludedInTotal === false ? 'Excluded from total' : '',
                  valueTone: pending ? 'muted' : k.num(a.balanceMinor) < 0 ? 'expense' : null,
                });
              }),
            ),
          )
        : '',
      limits.length
        ? k.section(
            'Category limits',
            k.list(
              limits.map((b) => {
                const spent = k.num(b.spentMinor);
                const limit = k.num(b.limitMinor);
                const remaining = k.num(b.remainingMinor ?? limit - spent);
                const ratio = b.progress ?? (limit > 0 ? spent / limit : spent > 0 ? 1 : 0);
                const tone = remaining < 0 ? 'expense' : ratio >= 0.85 ? 'warn' : 'accent';
                return k.row({
                  lead: k.categoryGlyph(b.name, b.icon, b.color),
                  title: b.name,
                  sub: k.amount(b, 'limit') + ' limit',
                  value: k.amount(b, 'spent'),
                  valueTone: remaining < 0 ? 'expense' : null,
                  valueSub:
                    k.money(Math.abs(remaining), b.currency) +
                    (remaining < 0 ? ' over limit' : ' left'),
                  html: '<div style="margin-top:5px">' + k.progress(ratio, tone) + '</div>',
                });
              }),
            ),
          )
        : '',
      recent.length ? k.section('Recent activity', k.txList(recent)) : '',
    );
  },
});

type TxPage = { items?: Tx[]; nextCursor?: string | null; isDone?: boolean };

export const transactions = defineWidget<TxPage>({
  id: 'transactions',
  name: 'transactions',
  domain: 'core',
  uri: 'ui://finapp/transactions.v1.html',
  title: 'Transactions',
  description: 'A transaction list with expandable line items.',
  invoking: 'Searching transactions…',
  invoked: 'Transactions ready',
  examples: [
    {
      items: [
        {
          id: 't1',
          title: 'Big Basket',
          type: 'expense',
          amountMinor: 186_000,
          currency: CUR,
          merchant: 'BigBasket',
          occurredAt: daysAgo(1),
          items: [
            { id: 'i1', title: 'Coffee beans', amountMinor: 96_000, quantity: 2 },
            { id: 'i2', title: 'Oat milk', amountMinor: 54_000, quantity: 3 },
            { id: 'i3', title: 'Bananas', amountMinor: 36_000 },
          ],
        },
        {
          id: 't2',
          title: 'Uber to airport',
          type: 'expense',
          amountMinor: 74_350,
          currency: CUR,
          merchant: 'Uber',
          occurredAt: daysAgo(2),
        },
        {
          id: 't3',
          title: 'Refund — headphones',
          type: 'refund',
          amountMinor: 549_900,
          currency: CUR,
          occurredAt: daysAgo(4),
        },
      ],
      nextCursor: 'preview',
      isDone: false,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    return k.page(
      k.header('Ledger', 'Transactions', k.pill(k.plural(items.length, 'result'))),
      items.length
        ? k.list(
            items.map((t) => {
              const lines = k.arr(t.items);
              const kind = k.str(t.type, 'transaction').replace(/_/g, ' ');
              const row = k.row({
                lead:
                  t.categoryName || t.categoryIcon || t.categoryColor
                    ? k.categoryGlyph(t.categoryName, t.categoryIcon, t.categoryColor)
                    : k.tile(k.icon(t.type === 'transfer' ? 'swap' : 'receipt')),
                title: t.title,
                sub: [
                  kind.replace(/^./, (letter) => letter.toUpperCase()),
                  t.merchant !== t.title ? t.merchant : '',
                  t.categoryName,
                  t.accountName,
                  k.date(t.occurredAt, 'day'),
                  t.status !== 'posted' ? t.status?.replace(/_/g, ' ') : '',
                  lines.length ? k.plural(lines.length, 'item') : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                value: k.txAmount(t),
                valueTone: k.txSign(t.type).tone,
              });
              return lines.length
                ? '<details class="tx"><summary>' +
                    row +
                    '</summary>' +
                    k.lineItems(lines, t.currency) +
                    '</details>'
                : row;
            }),
          )
        : k.empty(
            'No transactions match these filters',
            'Try a wider date range or fewer filters.',
            'receipt',
          ),
      d.isDone === false ? k.note('More results are available. Ask for the next page.') : '',
    );
  },
});

type Balances = {
  group?: { id: string; name: string; currency?: string };
  currency: string;
  status?: string;
  myBalanceMinor?: Minor;
  members?: Array<{
    userId: string;
    displayName: string;
    avatarUrl?: string | null;
    amountMinor: Minor;
    isMe?: boolean;
  }>;
  transfers?: Array<{
    fromUserId: string;
    fromName: string;
    toUserId: string;
    toName: string;
    amountMinor: Minor;
    direction?: string | null;
  }>;
  accounts?: Array<{
    id: string;
    name: string;
    currency: string;
    balanceMinor?: Minor;
    balanceStatus?: 'ready' | 'pending_migration';
  }>;
};

const goa = { id: 'preview-group', name: 'Goa trip', currency: CUR };

export const groupBalances = defineWidget<Balances>({
  id: 'groupBalances',
  name: 'groupBalances',
  domain: 'core',
  uri: 'ui://finapp/group-balances.v1.html',
  title: 'Group balances',
  description: 'Who owes whom in a group, with suggested transfers, reminders and settle-up.',
  invoking: 'Working out balances…',
  invoked: 'Balances ready',
  views: ['settleUp'],
  examples: [
    {
      group: goa,
      currency: CUR,
      status: 'ready',
      myBalanceMinor: 345_000,
      members: [
        { userId: 'you', displayName: 'You', amountMinor: 345_000, isMe: true },
        { userId: 'sam', displayName: 'Sam', amountMinor: -120_000 },
        { userId: 'alex', displayName: 'Alex', amountMinor: -225_000 },
      ],
      transfers: [
        {
          fromUserId: 'alex',
          fromName: 'Alex',
          toUserId: 'you',
          toName: 'You',
          amountMinor: 225_000,
          direction: 'you_receive',
        },
        {
          fromUserId: 'sam',
          fromName: 'Sam',
          toUserId: 'you',
          toName: 'You',
          amountMinor: 120_000,
          direction: 'you_receive',
        },
      ],
    },
  ],
  empty: {
    group: goa,
    currency: CUR,
    status: 'ready',
    myBalanceMinor: 0,
    members: [],
    transfers: [],
  },
  render: (d, k) => {
    const name = (d.group && d.group.name) || 'Group';
    if (d.status && d.status !== 'ready')
      return k.page(
        k.header('Group balances', name),
        k.notice('Balances are still being prepared for this group. Try again shortly.'),
      );
    const mine = k.num(d.myBalanceMinor);
    const members = k.arr(d.members);
    const transfers = k.arr(d.transfers);
    const groupId = d.group ? d.group.id : '';
    return k.page(
      k.header('Group balances', name, k.pill(d.currency)),
      k.hero({
        label: mine === 0 ? 'Your balance' : mine > 0 ? 'You are owed' : 'You owe',
        value: mine === 0 ? 'Settled up' : k.money(Math.abs(mine), d.currency),
        tone: k.toneOf(mine),
        aside: k.tile(k.icon(mine ? 'split' : 'check', 19)),
      }),
      members.length
        ? k.section(
            'Members',
            k.list(
              members.map((m) => {
                const v = k.num(m.amountMinor);
                return k.row({
                  lead: k.avatar(m.displayName, 32, m.avatarUrl),
                  title: m.displayName,
                  badge: m.isMe ? k.pill('You', 'accent') : '',
                  sub: v === 0 ? 'Settled' : v > 0 ? 'Is owed' : 'Owes',
                  value: k.money(Math.abs(v), d.currency),
                  valueTone: k.toneOf(v),
                });
              }),
            ),
          )
        : '',
      transfers.length
        ? k.section(
            'Suggested transfers',
            k.list(
              transfers.map((t) =>
                k.row({
                  lead: k.tile(k.icon('swap')),
                  title: t.fromName + ' → ' + t.toName,
                  sub:
                    t.direction === 'you_pay'
                      ? 'You pay'
                      : t.direction === 'you_receive'
                        ? 'You receive'
                        : 'Between others',
                  value: k.money(t.amountMinor, d.currency),
                  valueTone:
                    t.direction === 'you_pay'
                      ? 'expense'
                      : t.direction === 'you_receive'
                        ? 'income'
                        : null,
                  html:
                    t.direction === 'you_pay'
                      ? '<div class="actions" style="margin-top:6px">' +
                        k.button({
                          label: 'Settle up',
                          call: 'finapp.groups.settle_up.prepare',
                          args: { groupId },
                          view: 'settleUp',
                          primary: true,
                        }) +
                        '</div>'
                      : t.direction === 'you_receive'
                        ? '<div class="actions" style="margin-top:6px">' +
                          k.button({
                            label: 'Remind',
                            call: 'finapp.groups.nudge',
                            args: { groupId, userId: t.fromUserId },
                            ok: {
                              alreadySent: 'Already reminded ' + t.fromName + ' today.',
                              muted: t.fromName + ' has turned off payment reminders.',
                              '*': 'Reminder sent to ' + t.fromName + '.',
                            },
                          }) +
                          '</div>'
                        : '',
                }),
              ),
            ) + '<div data-flash aria-live="polite"></div>',
          )
        : k.empty('Nobody owes anything', 'Everyone in ' + name + ' is settled up. Nice.', 'check'),
    );
  },
});

type Expense = {
  id: string;
  title: string;
  type?: string;
  status?: string;
  amountMinor: Minor;
  amountFormatted?: string;
  currency: string;
  occurredAt?: number;
  merchant?: string;
  categoryName?: string;
  categoryIcon?: string;
  categoryColor?: string;
  accountName?: string;
  accountType?: string;
  accountIcon?: string;
  accountColor?: string;
  note?: string;
  deleted?: boolean;
  items?: Array<{
    id?: string;
    title: string;
    amountMinor: Minor;
    quantity?: number;
    participantIds?: string[];
  }>;
  group?: {
    id: string;
    name: string;
    version?: number;
    payers?: Array<{
      userId: string;
      displayName: string;
      avatarUrl?: string | null;
      amountMinor: Minor;
    }>;
    participants?: Array<{
      userId: string;
      displayName: string;
      avatarUrl?: string | null;
      amountMinor: Minor;
      method?: string;
      basisValue?: string;
    }>;
  } | null;
} | null;

export const expense = defineWidget<Expense>({
  id: 'expense',
  name: 'expense',
  domain: 'core',
  uri: 'ui://finapp/expense.v1.html',
  title: 'Expense detail',
  description: 'One expense with payers, split, line items and edit history.',
  invoking: 'Opening the expense…',
  invoked: 'Expense ready',
  views: ['groups.expenseHistory'],
  examples: [
    {
      id: 'preview-expense',
      title: 'Beach shack dinner',
      type: 'expense',
      amountMinor: 360_000,
      currency: CUR,
      occurredAt: daysAgo(2, 20),
      merchant: 'Curlies',
      items: [
        { id: 'e1', title: 'Prawn curry', amountMinor: 180_000, participantIds: ['you', 'alex'] },
        { id: 'e2', title: 'Veg thali', amountMinor: 90_000, participantIds: ['sam'] },
        { id: 'e3', title: 'Drinks', amountMinor: 90_000 },
      ],
      group: {
        id: 'preview-group',
        name: 'Goa trip',
        version: 2,
        payers: [{ userId: 'you', displayName: 'You', amountMinor: 360_000 }],
        participants: [
          { userId: 'you', displayName: 'You', amountMinor: 120_000, method: 'itemized' },
          { userId: 'alex', displayName: 'Alex', amountMinor: 120_000, method: 'itemized' },
          { userId: 'sam', displayName: 'Sam', amountMinor: 120_000, method: 'itemized' },
        ],
      },
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.title)
      return k.page(
        k.empty(
          'This transaction is not available',
          'It may have been deleted or you may no longer have access.',
          'receipt',
        ),
      );
    const g = d.group;
    const names: Record<string, string> = Object.create(null);
    const participants = k.arr(g?.participants);
    const payers = k.arr(g?.payers);
    for (const p of participants) names[p.userId] = p.displayName;
    for (const p of payers) names[p.userId] = p.displayName;
    const type = k.str(d.type, g ? 'expense' : 'transaction');
    const kind = type.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
    const meta = [
      k.date(d.occurredAt, 'datetime'),
      d.merchant !== d.title ? d.merchant : '',
      d.categoryName,
    ]
      .filter(Boolean)
      .join(' · ');
    return k.page(
      k.header(
        g ? 'Group ledger · ' + g.name : 'Ledger',
        d.title,
        (d.deleted
          ? k.pill('Deleted', 'warn')
          : d.status && d.status !== 'posted'
            ? k.pill(d.status.replace(/_/g, ' '), 'warn')
            : '') + (g?.version ? k.pill('v' + g.version) : ''),
      ),
      k.hero({
        label: kind + ' amount',
        value: d.type || g ? k.txAmount({ ...d, type }) : k.amount(d, 'amount'),
        tone: k.txSign(type).tone,
        sub: meta,
        aside:
          d.categoryName || d.categoryIcon || d.categoryColor
            ? k.categoryGlyph(d.categoryName || 'Category', d.categoryIcon, d.categoryColor)
            : k.tile(k.icon(type === 'transfer' ? 'swap' : 'receipt', 19), 'ink'),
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
      d.note ? k.section('Note', k.card(k.esc(d.note))) : '',
      k.arr(d.items).length ? k.section('Line items', k.lineItems(d.items, d.currency, names)) : '',
      payers.length
        ? k.section(
            'Paid by',
            k.list(
              payers.map((p) =>
                k.row({
                  lead: k.avatar(p.displayName, 32, p.avatarUrl),
                  title: p.displayName,
                  value: k.money(p.amountMinor, d.currency),
                }),
              ),
            ),
          )
        : '',
      participants.length
        ? k.section(
            'Split',
            k.list(
              participants.map((p) =>
                k.row({
                  lead: k.avatar(p.displayName, 32, p.avatarUrl),
                  title: p.displayName,
                  sub: [p.method, p.basisValue].filter(Boolean).join(' · '),
                  value: k.money(p.amountMinor, d.currency),
                }),
              ),
            ),
          )
        : '',
      g
        ? k.actions(
            k.button({
              label: 'Show edit history',
              call: 'finapp.groups.expenses.history',
              args: { expenseId: d.id },
              view: 'groups.expenseHistory',
              into: 'fa-history',
            }),
          ) + '<div id="fa-history"></div>'
        : '',
    );
  },
});

export const settleUp = defineWidget<Balances>({
  id: 'settleUp',
  name: 'settleUp',
  domain: 'core',
  uri: 'ui://finapp/settle-up.v1.html',
  title: 'Settle up',
  description: 'Pick a suggested transfer and record the settlement from one of your accounts.',
  invoking: 'Preparing settle-up…',
  invoked: 'Ready to settle up',
  examples: [
    {
      group: goa,
      currency: CUR,
      status: 'ready',
      myBalanceMinor: -150_000,
      members: [],
      transfers: [
        {
          fromUserId: 'you',
          fromName: 'You',
          toUserId: 'alex',
          toName: 'Alex',
          amountMinor: 150_000,
          direction: 'you_pay',
        },
      ],
      accounts: [
        { id: 'a1', name: 'HDFC Savings', currency: CUR, balanceMinor: 15_420_000 },
        { id: 'a2', name: 'Cash', currency: CUR, balanceMinor: 322_300 },
      ],
    },
  ],
  empty: { group: goa, currency: CUR, transfers: [], accounts: [] },
  render: (d, k) => {
    const name = (d.group && d.group.name) || 'Group';
    if (d.status && d.status !== 'ready')
      return k.page(
        k.header('Settle up', name),
        k.notice('Balances are still being prepared for this group. Try again shortly.'),
      );
    const transfers = k.arr(d.transfers);
    if (!transfers.length)
      return k.page(
        k.header('Settle up', name),
        k.empty('Nothing to settle', 'You have nothing to settle in this group.', 'check'),
      );
    const accounts = k.arr(d.accounts);
    const balance = d.myBalanceMinor !== undefined ? k.num(d.myBalanceMinor) : null;
    const major = (minor: unknown) => {
      const digits = k.digits(d.currency);
      return (Math.abs(k.num(minor)) / Math.pow(10, digits)).toFixed(digits);
    };
    const radios = transfers
      .map(
        (t, i) =>
          '<label class="choice"><input type="radio" name="transfer" value="' +
          k.esc(
            JSON.stringify({
              fromUserId: t.fromUserId,
              toUserId: t.toUserId,
              _fromName: t.fromName,
              _toName: t.toName,
            }),
          ) +
          '" data-fill="' +
          k.esc(JSON.stringify({ amountMinor: major(t.amountMinor) })) +
          '"' +
          (i === 0 ? ' checked' : '') +
          ' />' +
          '<div class="grow"><div class="title">' +
          k.esc(t.fromName + ' → ' + t.toName) +
          '</div><div class="sub">' +
          k.esc(
            t.direction === 'you_pay'
              ? 'You pay'
              : t.direction === 'you_receive'
                ? 'You receive'
                : 'Between others',
          ) +
          '</div></div>' +
          '<span class="amount">' +
          k.text(
            k.money(t.amountMinor, d.currency),
            t.direction === 'you_pay' ? 'expense' : t.direction === 'you_receive' ? 'income' : null,
          ) +
          '</span></label>',
      )
      .join('');
    return k.page(
      k.header('Settle up', name, k.pill(d.currency)),
      balance !== null
        ? k.hero({
            label: balance < 0 ? 'You owe' : balance > 0 ? 'You are owed' : 'Your balance',
            value: k.money(Math.abs(balance), d.currency),
            tone: k.toneOf(balance),
            aside: k.tile(k.icon('swap', 19)),
          })
        : '',
      '<form class="w">' +
        k.section(
          'Choose a transfer',
          '<div class="card list" role="group" aria-label="Suggested transfers">' +
            radios +
            '</div>',
          k.esc(k.plural(transfers.length, 'suggestion')),
        ) +
        (accounts.length
          ? ''
          : k.notice('Add an account in ' + d.currency + ' to record a settlement.', 'expense')) +
        '<div class="stats" style="--min:160px"><label class="field">Amount (' +
        k.esc(d.currency) +
        ')<input name="amountMinor" inputmode="decimal" autocomplete="off" value="' +
        k.esc(major(transfers[0]!.amountMinor)) +
        '" /></label>' +
        '<label class="field">Your account<select name="accountId">' +
        accounts
          .map(
            (a) =>
              '<option value="' +
              k.esc(a.id) +
              '">' +
              k.esc(
                a.name +
                  ' · ' +
                  (a.balanceStatus === 'pending_migration'
                    ? 'Balance updating'
                    : k.amount(a, 'balance', d.currency) || 'Balance unavailable'),
              ) +
              '</option>',
          )
          .join('') +
        '</select></label></div>' +
        '<label class="field">Note (optional)<input name="note" maxlength="500" placeholder="e.g. UPI reference" /></label>' +
        k.actions(
          k.button({
            label: 'Record settlement',
            primary: true,
            call: 'finapp.groups.settlements.create',
            args: { groupId: d.group ? d.group.id : '', currency: d.currency },
            fields: 'transfer:json,accountId,amountMinor:minor,note?',
            currency: d.currency,
            mutation: true,
            ok: 'Settlement of {amountMinor} {currency} recorded ({fromName} → {toName}).',
            say:
              'I recorded a settlement of {amountMinor} {currency} from {fromName} to {toName} in ' +
              name +
              '.',
          }),
        ) +
        '</form>',
    );
  },
});

export const coreWidgets = [overview, transactions, groupBalances, expense, settleUp];
