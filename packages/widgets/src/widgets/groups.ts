import { CUR, PEOPLE, daysAgo, series } from '../sample';
import { defineWidget, type Minor } from '../types';

type History = {
  title?: string;
  events?: Array<{
    kind?: string;
    summary?: string;
    actorName?: string;
    actorAvatarDataUri?: string | null;
    createdAt?: number;
    version?: number;
  }>;
};

export const expenseHistory = defineWidget<History>({
  domain: 'groups',
  name: 'expenseHistory',
  title: 'Expense edit history',
  description: 'Every change to a group expense: who edited it, when, and the version.',
  examples: [
    {
      title: 'Beach shack dinner',
      events: [
        {
          kind: 'updated',
          summary: 'Split changed to itemized',
          actorName: 'Alex',
          createdAt: daysAgo(1, 9),
          version: 2,
        },
        {
          kind: 'created',
          summary: 'Added “Beach shack dinner”',
          actorName: 'You',
          createdAt: daysAgo(2, 21),
          version: 1,
        },
      ],
    },
  ],
  empty: { events: [] },
  render: (d, k) => {
    const events = k.arr(d.events);
    return k.page(
      k.header(d.title || 'Group expense', 'Edit history'),
      events.length
        ? k.list(
            events.map((e) =>
              k.row({
                lead: e.actorName
                  ? k.avatar(e.actorName, 30, e.actorAvatarDataUri)
                  : k.tile(k.icon('clock', 16)),
                title: k.str(e.summary, k.str(e.kind, 'Changed')),
                sub: [e.actorName, k.date(e.createdAt, 'datetime')].filter(Boolean).join(' · '),
                value: e.version ? 'v' + e.version : '',
                valueTone: 'muted',
              }),
            ),
          )
        : k.empty('No edits yet', 'This expense has not been changed since it was added.', 'clock'),
    );
  },
});

const MEMBERS = ['You', ...PEOPLE.slice(0, 4)];

/** Shape of `finapp.groups.list` (balance/memberCount are optional extras). */
type GroupList = {
  items?: Array<{
    id: string;
    name: string;
    currency: string;
    memberRole?: string;
    updatedAt?: number;
    myBalanceMinor?: Minor;
    memberCount?: number;
    groupType?: string;
    icon?: string;
    color?: string;
  }>;
  isDone?: boolean;
};

export const groupList = defineWidget<GroupList>({
  domain: 'groups',
  name: 'list',
  title: 'Groups',
  description: 'Your shared groups with role, last activity and (when known) your balance in each.',
  invoking: 'Loading your groups…',
  examples: [
    {
      items: [
        {
          id: 'g1',
          name: 'Goa trip',
          currency: CUR,
          memberRole: 'admin',
          updatedAt: daysAgo(1),
          myBalanceMinor: 345_000,
          memberCount: 4,
          icon: '🏖️',
          color: '#B9E6DA',
        },
        {
          id: 'g2',
          name: 'Flat 4B',
          currency: CUR,
          memberRole: 'member',
          updatedAt: daysAgo(3),
          myBalanceMinor: -128_000,
          memberCount: 3,
          icon: '🏠',
          color: '#E5DAF8',
        },
        {
          id: 'g3',
          name: 'Office lunch',
          currency: CUR,
          memberRole: 'member',
          updatedAt: daysAgo(9),
          myBalanceMinor: 0,
          memberCount: 7,
          icon: '🍱',
          color: '#F8DEB5',
        },
        {
          id: 'g4',
          name: 'Berlin 2025',
          currency: 'EUR',
          memberRole: 'owner',
          updatedAt: daysAgo(160),
          myBalanceMinor: 4_250,
          memberCount: 5,
          icon: '🇩🇪',
          color: '#D9E8FD',
        },
      ],
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Shared expenses', 'Groups'),
        k.empty(
          'No groups yet',
          'Create a group for a trip, your flat or friends to split expenses.',
          'users',
        ),
      );
    return k.page(
      k.header('Shared expenses', 'Groups', k.pill(k.plural(items.length, 'group'))),
      k.list(
        items.map((g) => {
          const b = g.myBalanceMinor === undefined ? null : k.num(g.myBalanceMinor);
          return k.row({
            lead: k.glyph(
              g.name,
              g.icon || (g.groupType === 'trip' ? '🧳' : g.groupType === 'home' ? '🏠' : 'users'),
              'accent',
              34,
              g.color,
            ),
            title: g.name,
            badge: g.memberRole && g.memberRole !== 'member' ? k.pill(g.memberRole) : '',
            sub: [
              g.memberCount ? k.plural(g.memberCount, 'member') : '',
              g.currency,
              g.updatedAt ? 'active ' + k.ago(g.updatedAt) : '',
            ]
              .filter(Boolean)
              .join(' · '),
            value: b === null ? '' : b === 0 ? 'Settled' : k.money(Math.abs(b), g.currency),
            valueTone: b === null ? null : k.toneOf(b),
            valueSub: b ? (b > 0 ? 'Owed to you' : 'You owe') : '',
          });
        }),
      ),
    );
  },
});

/** Shape of `finapp.groups.detail.get`. */
type Detail = {
  id: string;
  name: string;
  currency: string;
  description?: string;
  groupType?: string;
  icon?: string;
  color?: string;
  purpose?: string;
  location?: string;
  startAt?: number;
  endAt?: number;
  memberRole?: string;
  updatedAt?: number;
} | null;

export const groupDetail = defineWidget<Detail>({
  domain: 'groups',
  name: 'detail',
  title: 'Group details',
  description: 'A group’s type, purpose, place, dates, currency and your role.',
  examples: [
    {
      id: 'g1',
      name: 'Goa trip',
      currency: CUR,
      description: 'Long weekend in North Goa',
      groupType: 'trip',
      icon: '🏖️',
      color: '#B9E6DA',
      purpose: 'travel',
      location: 'Anjuna, Goa',
      startAt: Date.UTC(2026, 10, 20),
      endAt: Date.UTC(2026, 10, 24),
      memberRole: 'admin',
      updatedAt: daysAgo(1),
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.name)
      return k.page(
        k.empty('Group not available', 'You may have left it, or it was archived.', 'users'),
      );
    return k.page(
      k.header(
        'Groups',
        d.name,
        k.glyph(
          d.name,
          d.icon || (d.groupType === 'trip' ? '🧳' : d.groupType === 'home' ? '🏠' : 'users'),
          'accent',
          40,
          d.color,
        ),
      ),
      k.card(
        (d.description ? k.note(d.description) : '') +
          k.kv([
            ['Currency', k.esc(d.currency)],
            d.groupType ? ['Type', k.esc(d.groupType)] : null,
            d.location ? ['Where', k.esc(d.location)] : null,
            d.startAt
              ? [
                  'When',
                  k.esc(k.date(d.startAt, 'day') + (d.endAt ? ' – ' + k.date(d.endAt, 'day') : '')),
                ]
              : null,
            d.purpose ? ['Purpose', k.esc(d.purpose)] : null,
            d.memberRole ? ['Your role', k.esc(d.memberRole)] : null,
            d.updatedAt ? ['Last activity', k.esc(k.ago(d.updatedAt))] : null,
          ]),
      ),
    );
  },
});

/** Shape of `finapp.groups.members.list`. */
type Members = {
  items?: Array<{
    id: string;
    role?: string;
    joinedAt?: number;
    username?: string;
    displayName: string;
    avatarDataUri?: string | null;
  }>;
  isDone?: boolean;
};

export const members = defineWidget<Members>({
  domain: 'groups',
  name: 'members',
  title: 'Group members',
  description: 'Everyone in a group with their role and when they joined.',
  examples: [
    {
      items: MEMBERS.map((name, i) => ({
        id: 'u' + i,
        displayName: name,
        username: name.split(' ')[0]!.toLowerCase(),
        role: i === 0 ? 'admin' : i === 1 ? 'owner' : 'member',
        joinedAt: daysAgo(40 - i * 5),
      })),
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Group', 'Members'),
        k.empty('No members', 'Invite people to this group to split expenses.', 'users'),
      );
    return k.page(
      k.header('Group', 'Members', k.pill(k.plural(items.length, 'member'))),
      k.list(
        items.map((m) =>
          k.person({
            name: m.displayName,
            image: m.avatarDataUri,
            sub: [
              m.username ? '@' + m.username : '',
              m.joinedAt ? 'joined ' + k.date(m.joinedAt, 'day') : '',
            ]
              .filter(Boolean)
              .join(' · '),
            badge:
              m.role && m.role !== 'member'
                ? k.pill(m.role, m.role === 'owner' ? 'accent' : null)
                : '',
          }),
        ),
      ),
    );
  },
});

/** Shape of `finapp.groups.invitations.list`. */
type Invites = {
  items?: Array<{
    id: string;
    groupId: string;
    groupName: string;
    groupIcon?: string;
    groupColor?: string;
    createdAt: number;
    inviter?: { id: string; displayName: string; avatarDataUri?: string | null } | null;
  }>;
};

export const invitations = defineWidget<Invites>({
  domain: 'groups',
  name: 'invitations',
  title: 'Group invitations',
  description: 'Pending invitations to join groups, who sent them and when.',
  examples: [
    {
      items: [
        {
          id: 'i1',
          groupId: 'g9',
          groupName: 'Coorg weekend',
          groupIcon: '⛰️',
          groupColor: '#C9E6CC',
          createdAt: daysAgo(0, 8),
          inviter: { id: 'u2', displayName: 'Meera Iyer' },
        },
        {
          id: 'i2',
          groupId: 'g10',
          groupName: 'Badminton club',
          groupIcon: '🏸',
          groupColor: '#F8DEB5',
          createdAt: daysAgo(4),
          inviter: { id: 'u3', displayName: 'Kabir Rao' },
        },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Groups', 'Invitations'),
        k.empty('No pending invitations', undefined, 'users'),
      );
    return k.page(
      k.header('Groups', 'Invitations', k.pill(String(items.length), 'accent')),
      k.list(
        items.map((i) =>
          k.row({
            lead: k.glyph(i.groupName, i.groupIcon || 'users', 'accent', 34, i.groupColor),
            title: i.groupName,
            sub: k.ago(i.createdAt),
            html: i.inviter
              ? '<div class="sub" style="display:flex;gap:5px;align-items:center;margin-top:4px">' +
                k.avatar(i.inviter.displayName, 18, i.inviter.avatarDataUri) +
                k.esc('Invited by ' + i.inviter.displayName) +
                '</div>'
              : '',
            value: 'Pending',
            valueTone: 'muted',
          }),
        ),
      ),
      k.actions(k.ask('Accept all', 'Accept my pending group invitations.')),
    );
  },
});

/** Shape of `finapp.groups.settlements.list` (fromName/toName optional). */
type Settlements = {
  items?: Array<{
    id: string;
    fromUserId: string;
    toUserId: string;
    fromName?: string;
    fromAvatarDataUri?: string | null;
    toName?: string;
    toAvatarDataUri?: string | null;
    amountMinor: Minor;
    note?: string;
    currency: string;
    occurredAt: number;
  }>;
  isDone?: boolean;
};

export const settlements = defineWidget<Settlements>({
  domain: 'groups',
  name: 'settlements',
  title: 'Settlements',
  description: 'Payments recorded between group members, newest first, with the total settled.',
  examples: [
    {
      items: [
        {
          id: 's1',
          fromUserId: 'u1',
          toUserId: 'me',
          fromName: 'Aarav Shah',
          toName: 'You',
          amountMinor: 225_000,
          currency: CUR,
          occurredAt: daysAgo(1),
        },
        {
          id: 's2',
          fromUserId: 'me',
          toUserId: 'u2',
          fromName: 'You',
          toName: 'Meera Iyer',
          amountMinor: 80_000,
          currency: CUR,
          occurredAt: daysAgo(6),
        },
        {
          id: 's3',
          fromUserId: 'u3',
          toUserId: 'u2',
          fromName: 'Kabir Rao',
          toName: 'Meera Iyer',
          amountMinor: 145_000,
          currency: CUR,
          occurredAt: daysAgo(11),
        },
      ],
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Group', 'Settlements'),
        k.empty(
          'No settlements yet',
          'Payments between members appear here once recorded.',
          'swap',
        ),
      );
    const currency = items[0]!.currency;
    return k.page(
      k.header('Group payments', 'Settlements', k.pill(k.plural(items.length, 'payment'))),
      currency && items.every((s) => s.currency === currency)
        ? k.stats([
            {
              label: 'Settled on this page',
              value: k.money(k.sum(items.map((s) => s.amountMinor)), currency),
            },
          ])
        : '',
      k.list(
        items.map((s) =>
          k.row({
            lead:
              s.fromName || s.toName
                ? k.avatars([
                    { name: s.fromName || 'Member', image: s.fromAvatarDataUri },
                    { name: s.toName || 'Member', image: s.toAvatarDataUri },
                  ])
                : k.tile(k.icon('swap', 16), 'accent'),
            title:
              s.fromName || s.toName
                ? (s.fromName || 'Member') + ' paid ' + (s.toName || 'a member')
                : 'Member payment',
            sub: [s.note, k.date(s.occurredAt, 'day')].filter(Boolean).join(' · '),
            value: k.amount(s, 'amount'),
          }),
        ),
      ),
    );
  },
});

/** Shape of `finapp.groups.messages.list`. */
type Chat = {
  groupName?: string;
  groupIcon?: string;
  groupColor?: string;
  meName?: string;
  items?: Array<{
    id: string;
    kind?: string;
    text?: string;
    createdAt: number;
    senderName: string;
    senderAvatarDataUri?: string | null;
    mine?: boolean;
  }>;
  isDone?: boolean;
};

export const groupChat = defineWidget<Chat>({
  domain: 'groups',
  name: 'chat',
  title: 'Group chat',
  description:
    'Recent messages in a group chat, oldest to newest, with system events shown inline.',
  examples: [
    {
      groupName: 'Goa trip',
      groupIcon: '🏖️',
      groupColor: '#B9E6DA',
      meName: 'You',
      items: [
        {
          id: 'm4',
          kind: 'text',
          text: 'Paid! Check the app 🙌',
          createdAt: daysAgo(0, 11),
          senderName: 'Aarav Shah',
        },
        {
          id: 'm3',
          kind: 'text',
          text: 'Settling up tonight, will send via UPI',
          createdAt: daysAgo(0, 9),
          senderName: 'You',
        },
        {
          id: 'm2',
          kind: 'expense',
          text: 'Meera added “Scooter rental” · ₹2,400',
          createdAt: daysAgo(1, 18),
          senderName: 'Meera Iyer',
        },
        {
          id: 'm1',
          kind: 'text',
          text: 'Who has the beach shack bill?',
          createdAt: daysAgo(1, 14),
          senderName: 'Kabir Rao',
        },
      ],
      isDone: false,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items).slice().reverse();
    const title = d.groupName || 'Group chat';
    return k.page(
      k.header(
        'Group messages',
        title,
        k.glyph(title, d.groupIcon || 'chat', 'accent', 36, d.groupColor),
      ),
      items.length
        ? (d.isDone === false ? k.note('Older messages available') : '') +
            '<div class="thread">' +
            items
              .map((m) => {
                const time = k.date(m.createdAt, 'time');
                switch (m.kind) {
                  case 'expense':
                  case 'settlement':
                  case 'system':
                    return (
                      '<p class="note" style="text-align:center">' +
                      k.icon(
                        m.kind === 'expense'
                          ? 'receipt'
                          : m.kind === 'settlement'
                            ? 'swap'
                            : 'info',
                        12,
                      ) +
                      ' ' +
                      k.esc(k.str(m.text, m.kind)) +
                      '</p>'
                    );
                  case 'ai':
                    return k.bubble({ text: k.str(m.text, 'FinAI reply'), from: 'FinAI', time });
                  default:
                    return k.bubble({
                      text: k.str(
                        m.text,
                        m.kind === 'audio'
                          ? 'Voice message'
                          : m.kind === 'bill'
                            ? 'Bill image'
                            : '',
                      ),
                      from: m.senderName,
                      image: m.senderAvatarDataUri,
                      mine: m.mine ?? m.senderName === (d.meName || 'You'),
                      time,
                    });
                }
              })
              .join('') +
            '</div>'
        : k.empty('No messages yet', 'Say hi to the group.', 'chat'),
    );
  },
});

type Exp = {
  currency?: string;
  group?: string;
  items: Array<{
    id: string;
    title: string;
    currency?: string;
    amountMinor: Minor;
    paidBy?: string;
    payerAvatarDataUri?: string | null;
    myShareMinor?: Minor;
    occurredAt: number;
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
  }>;
};

export const groupExpenses = defineWidget<Exp>({
  domain: 'groups',
  name: 'expenses',
  title: 'Group expenses',
  description: 'Expenses in a group with who paid and your share of each.',
  examples: [
    {
      currency: CUR,
      group: 'Goa trip',
      items: [
        {
          id: 'e1',
          title: 'Beach shack dinner',
          amountMinor: 360_000,
          paidBy: 'You',
          myShareMinor: 120_000,
          occurredAt: daysAgo(2),
          categoryName: 'Food',
          categoryIcon: '🍜',
          categoryColor: '#F8DEB5',
        },
        {
          id: 'e2',
          title: 'Scooter rental',
          amountMinor: 240_000,
          paidBy: 'Meera Iyer',
          myShareMinor: 60_000,
          occurredAt: daysAgo(3),
          categoryName: 'Transport',
          categoryIcon: '🛵',
          categoryColor: '#D9E8FD',
        },
        {
          id: 'e3',
          title: 'Villa — 3 nights',
          amountMinor: 2_400_000,
          paidBy: 'Aarav Shah',
          myShareMinor: 600_000,
          occurredAt: daysAgo(5),
          categoryName: 'Stay',
          categoryIcon: '🏡',
          categoryColor: '#E5DAF8',
        },
        {
          id: 'e4',
          title: 'Groceries',
          amountMinor: 186_000,
          paidBy: 'You',
          myShareMinor: 46_500,
          occurredAt: daysAgo(4),
          categoryName: 'Groceries',
          categoryIcon: '🛒',
          categoryColor: '#C9E6CC',
        },
      ],
    },
  ],
  empty: { currency: CUR, group: 'Group', items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    const header = k.header(
      d.group || 'Shared expenses',
      'Expenses',
      items.length ? k.pill(k.plural(items.length, 'expense')) : '',
    );
    if (!items.length)
      return k.page(
        header,
        k.empty('No expenses yet', 'Add the first shared expense to this group.', 'receipt'),
      );
    const currency = items[0]!.currency || d.currency;
    return k.page(
      header,
      currency && items.every((e) => (e.currency || d.currency) === currency)
        ? k.stats([
            {
              label: 'Total on this page',
              value: k.money(k.sum(items.map((e) => e.amountMinor)), currency),
            },
          ])
        : '',
      k.list(
        items.map((e) =>
          k.row({
            lead: k.categoryGlyph(e.categoryName, e.categoryIcon, e.categoryColor),
            title: e.title,
            sub: [e.categoryName, k.date(e.occurredAt, 'day')].filter(Boolean).join(' · '),
            html: e.paidBy
              ? '<div class="sub" style="display:flex;gap:5px;align-items:center;margin-top:4px">' +
                k.avatar(e.paidBy, 18, e.payerAvatarDataUri) +
                k.esc(e.paidBy + ' paid') +
                '</div>'
              : '',
            value: k.amount(e, 'amount', d.currency),
            valueSub:
              e.myShareMinor !== undefined
                ? 'Your share ' + k.amount(e, 'myShare', d.currency)
                : '',
          }),
        ),
      ),
    );
  },
});

type PaidVsShare = {
  currency: string;
  group: string;
  members: Array<{ name: string; paidMinor: Minor; shareMinor: Minor }>;
};
const paid = [1_046_000, 240_000, 2_400_000, 0, 120_000];
const share = [826_500, 826_500, 826_500, 826_500, 480_000];

export const memberBreakdown = defineWidget<PaidVsShare>({
  domain: 'groups',
  name: 'memberBreakdown',
  title: 'Paid vs share',
  description:
    'What each member paid against their share of group expenses, as grouped columns with the difference.',
  examples: [
    {
      currency: CUR,
      group: 'Goa trip',
      members: MEMBERS.map((name, i) => ({
        name: name.split(' ')[0]!,
        paidMinor: paid[i]!,
        shareMinor: share[i]!,
      })),
    },
  ],
  empty: { currency: CUR, group: 'Group', members: [] },
  render: (d, k) => {
    const list = k.arr(d.members);
    if (!list.length)
      return k.page(
        k.header(d.group, 'Paid vs share'),
        k.empty('No expenses yet', undefined, 'users'),
      );
    return k.page(
      k.header(d.group, 'Paid vs share', k.pill(k.plural(list.length, 'member'))),
      k.card(
        k.columns({
          labels: list.map((m) => m.name),
          series: [
            { name: 'Paid', values: list.map((m) => k.num(m.paidMinor)), tone: 0 },
            { name: 'Share', values: list.map((m) => k.num(m.shareMinor)), tone: 'neutral' },
          ],
          net: list.map((m) => k.num(m.paidMinor) - k.num(m.shareMinor)),
          netName: 'Balance',
          currency: d.currency,
          title: 'Paid and share by member',
        }),
      ),
    );
  },
});

type GroupCats = {
  currency: string;
  group: string;
  categories: Array<{ name: string; icon?: string; amountMinor: Minor }>;
};

export const groupCategories = defineWidget<GroupCats>({
  domain: 'groups',
  name: 'spendingByCategory',
  title: 'Group spending by category',
  description: 'Where a group’s money went, as a donut with the group total.',
  examples: [
    {
      currency: CUR,
      group: 'Goa trip',
      categories: [
        { name: 'Stay', icon: '🏡', amountMinor: 2_400_000 },
        { name: 'Food', icon: '🍜', amountMinor: 1_120_000 },
        { name: 'Transport', icon: '🛵', amountMinor: 420_000 },
        { name: 'Activities', icon: '🏄', amountMinor: 380_000 },
        { name: 'Groceries', icon: '🛒', amountMinor: 186_000 },
      ],
    },
  ],
  empty: { currency: CUR, group: 'Group', categories: [] },
  render: (d, k) => {
    const cats = k.arr(d.categories).filter((c) => k.num(c.amountMinor) > 0);
    if (!cats.length)
      return k.page(
        k.header(d.group, 'Spending by category'),
        k.empty('No spending yet', undefined, 'spark'),
      );
    return k.page(
      k.header(
        d.group,
        'Spending by category',
        k.pill(k.plural(cats.length, 'category', 'categories')),
      ),
      k.card(
        k.donut({
          items: cats.map((c) => ({
            label: (c.icon ? c.icon + ' ' : '') + c.name,
            value: k.num(c.amountMinor),
          })),
          currency: d.currency,
          centerLabel: 'Group total',
          title: 'Group spending by category',
        }),
      ),
    );
  },
});

type Activity = {
  group: string;
  items: Array<{
    kind: 'expense' | 'settlement' | 'member' | 'edit' | 'comment';
    actor: string;
    actorAvatarDataUri?: string | null;
    text: string;
    at: number;
    amount?: string;
  }>;
};

export const groupActivity = defineWidget<Activity>({
  domain: 'groups',
  name: 'activity',
  title: 'Group activity',
  description:
    'A timeline of what happened in a group: expenses, settlements, edits and new members.',
  examples: [
    {
      group: 'Goa trip',
      items: [
        {
          kind: 'settlement',
          actor: 'Aarav',
          text: 'Aarav paid you',
          at: daysAgo(0, 11),
          amount: '₹2,250',
        },
        {
          kind: 'expense',
          actor: 'Meera',
          text: 'Meera added Scooter rental',
          at: daysAgo(1, 18),
          amount: '₹2,400',
        },
        {
          kind: 'edit',
          actor: 'You',
          text: 'You changed the split on Beach shack dinner',
          at: daysAgo(1, 9),
        },
        { kind: 'member', actor: 'Diya', text: 'Diya joined the group', at: daysAgo(4) },
      ],
    },
  ],
  empty: { group: 'Group', items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header(d.group, 'Activity'),
        k.empty('Nothing has happened yet', undefined, 'clock'),
      );
    const icons: Record<string, string> = {
      expense: 'receipt',
      settlement: 'swap',
      member: 'user',
      edit: 'clock',
      comment: 'chat',
    };
    return k.page(
      k.header(d.group, 'Activity'),
      k.list(
        items.map((i) =>
          k.row({
            lead: i.actor
              ? k.avatar(i.actor, 30, i.actorAvatarDataUri)
              : k.tile(k.icon(icons[i.kind] || 'clock', 16)),
            title: i.text,
            sub: k.date(i.at, 'datetime'),
            value: i.amount,
          }),
        ),
      ),
    );
  },
});

type Trip = {
  currency: string;
  name: string;
  icon?: string;
  color?: string;
  startAt: number;
  endAt: number;
  totalMinor: Minor;
  members: number;
  days: Array<{ label: string; amountMinor: Minor }>;
  myShareMinor?: Minor;
};

export const tripSummary = defineWidget<Trip>({
  domain: 'groups',
  name: 'tripSummary',
  title: 'Trip summary',
  description: 'A trip at a glance: total, per person, per day, and daily spending columns.',
  examples: [
    {
      currency: CUR,
      name: 'Goa trip',
      startAt: Date.UTC(2026, 10, 20),
      endAt: Date.UTC(2026, 10, 24),
      totalMinor: 4_506_000,
      members: 4,
      myShareMinor: 1_126_500,
      days: ['Fri 20', 'Sat 21', 'Sun 22', 'Mon 23', 'Tue 24'].map((label, i) => ({
        label,
        amountMinor: [2_820_000, 520_000, 610_000, 380_000, 176_000][i]!,
      })),
    },
  ],
  empty: { currency: CUR, name: 'Trip', startAt: 0, endAt: 0, totalMinor: 0, members: 0, days: [] },
  render: (d, k) => {
    if (!k.num(d.totalMinor))
      return k.page(
        k.header(d.name, 'Trip summary', k.glyph(d.name, d.icon || '🧳', 'accent', 36, d.color)),
        k.empty('No trip expenses yet', 'Add expenses as you go to see the trip summary.', 'globe'),
      );
    const days = k.arr(d.days);
    return k.page(
      k.header(d.name, 'Trip summary', k.glyph(d.name, d.icon || '🧳', 'accent', 36, d.color)),
      d.startAt
        ? k.note(k.date(d.startAt, 'day') + (d.endAt ? ' – ' + k.date(d.endAt, 'day') : ''))
        : '',
      k.stats([
        { label: 'Total', value: k.money(d.totalMinor, d.currency) },
        {
          label: 'Per person',
          value: k.money(k.num(d.totalMinor) / Math.max(1, d.members), d.currency),
        },
        {
          label: 'Per day',
          value: k.money(k.num(d.totalMinor) / Math.max(1, days.length), d.currency),
        },
        d.myShareMinor !== undefined
          ? { label: 'Your share', value: k.money(d.myShareMinor, d.currency), tone: 'accent' }
          : null,
      ]),
      days.length
        ? k.card(
            k.columns({
              labels: days.map((x) => x.label),
              series: [{ name: 'Spent', values: days.map((x) => k.num(x.amountMinor)), tone: 1 }],
              currency: d.currency,
              height: 160,
              title: 'Trip spending by day',
            }),
          )
        : '',
    );
  },
});

type Matrix = { currency: string; group: string; names: string[]; owes: number[][] };

export const balanceMatrix = defineWidget<Matrix>({
  domain: 'groups',
  name: 'balanceMatrix',
  title: 'Who owes whom',
  description:
    'A matrix of pairwise debts (row owes column) before simplification, shaded by amount.',
  examples: [
    {
      currency: CUR,
      group: 'Flat 4B',
      names: ['You', 'Aarav', 'Meera', 'Kabir'],
      owes: [
        [0, 0, 42_000, 0],
        [128_000, 0, 36_000, 0],
        [0, 0, 0, 18_000],
        [64_000, 22_000, 0, 0],
      ],
    },
  ],
  empty: { currency: CUR, group: 'Group', names: [], owes: [] },
  render: (d, k) => {
    const total = k.sum(k.arr(d.owes).map((r) => k.sum(r)));
    if (!total)
      return k.page(
        k.header(d.group, 'Who owes whom'),
        k.empty('Everyone is square', undefined, 'check'),
      );
    return k.page(
      k.header(d.group, 'Who owes whom', k.pill(d.currency)),
      k.card(
        k.heatmap({
          rows: d.names.map((n) => n + ' owes'),
          cols: d.names,
          values: d.owes,
          currency: d.currency,
          tone: 'expense',
          maxCell: 64,
          title: 'Pairwise debts',
        }),
      ),
      k.note(
        'Read across: each row owes the person in the column. Settle-up simplifies these into fewer payments.',
      ),
    );
  },
});

type Progress = {
  currency: string;
  group: string;
  settledMinor: Minor;
  outstandingMinor: Minor;
  transfersLeft: number;
};

export const settleProgress = defineWidget<Progress>({
  domain: 'groups',
  name: 'settleProgress',
  title: 'Settle-up progress',
  description: 'How much of a group’s debt has been settled so far and how many payments remain.',
  examples: [
    {
      currency: CUR,
      group: 'Goa trip',
      settledMinor: 305_000,
      outstandingMinor: 345_000,
      transfersLeft: 2,
    },
  ],
  empty: { currency: CUR, group: 'Group', settledMinor: 0, outstandingMinor: 0, transfersLeft: 0 },
  render: (d, k) => {
    const s = k.num(d.settledMinor);
    const o = k.num(d.outstandingMinor);
    if (!s && !o)
      return k.page(
        k.header(d.group, 'Settle-up progress'),
        k.empty('Nothing to settle', 'No one owes anything in this group.', 'check'),
      );
    return k.page(
      k.header(
        d.group,
        'Settle-up progress',
        k.pill(k.plural(d.transfersLeft, 'payment') + ' left'),
      ),
      k.card(
        '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">' +
          k.ring({ value: s / (s + o), size: 92, tone: 'accent', sub: 'settled' }) +
          '<div class="grow">' +
          k.kv([
            ['Settled', k.esc(k.money(s, d.currency))],
            ['Outstanding', k.text(k.money(o, d.currency), o ? 'expense' : null)],
          ]) +
          '</div></div>',
      ),
    );
  },
});

type Compare = {
  currency: string;
  groups: Array<{
    name: string;
    totalMinor: Minor;
    myShareMinor: Minor;
    icon?: string;
    color?: string;
  }>;
};

export const groupsCompared = defineWidget<Compare>({
  domain: 'groups',
  name: 'compare',
  title: 'Groups compared',
  description: 'Your share of spending in each group this year, ranked.',
  examples: [
    {
      currency: CUR,
      groups: [
        { name: 'Flat 4B', icon: '🏠', totalMinor: 18_400_000, myShareMinor: 6_133_000 },
        { name: 'Goa trip', icon: '🏖️', totalMinor: 4_506_000, myShareMinor: 1_126_500 },
        { name: 'Office lunch', icon: '🍱', totalMinor: 3_200_000, myShareMinor: 457_000 },
        { name: 'Badminton', icon: '🏸', totalMinor: 960_000, myShareMinor: 160_000 },
      ],
    },
  ],
  empty: { currency: CUR, groups: [] },
  render: (d, k) => {
    const groups = k.arr(d.groups);
    if (!groups.length)
      return k.page(k.header('Groups', 'Compared'), k.empty('No groups yet', undefined, 'users'));
    return k.page(
      k.header('Groups', 'Your share this year'),
      k.card(
        k.barList({
          items: groups.map((g) => ({
            label: g.name,
            value: k.num(g.myShareMinor),
            lead: k.glyph(g.name, g.icon || 'users', 'accent', 30, g.color),
            sub: 'Group total ' + k.money(g.totalMinor, d.currency, { compact: true }),
            tone: 1,
          })),
          currency: d.currency,
          title: 'Your share by group',
        }),
      ),
    );
  },
});

type Invite = {
  group: string;
  code: string;
  expiresAt?: number;
  uses?: number;
  maxUses?: number;
  createdBy?: string;
  groupIcon?: string;
  groupColor?: string;
} | null;

export const inviteLink = defineWidget<Invite>({
  domain: 'groups',
  name: 'inviteLink',
  title: 'Invite link',
  description: 'A group invite code with expiry and usage, ready to share.',
  examples: [
    {
      group: 'Goa trip',
      code: 'GOA-7K2P-QX',
      expiresAt: daysAgo(-7),
      uses: 2,
      maxUses: 10,
      createdBy: 'You',
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.code)
      return k.page(
        k.empty(
          'No active invite link',
          'Create an invite link to let people join this group.',
          'link',
        ),
      );
    return k.page(
      k.header(
        d.group,
        'Invite link',
        k.glyph(d.group, d.groupIcon || 'link', 'accent', 36, d.groupColor),
      ),
      k.card(
        '<div style="display:grid;gap:6px">' +
          '<div class="sub">Invite code</div>' +
          '<div class="big" style="font-size:24px;letter-spacing:0.08em">' +
          k.esc(d.code) +
          '</div><p class="sub" style="margin:0">' +
          k.esc(
            [
              d.expiresAt ? 'Expires ' + k.date(d.expiresAt, 'day') : 'Never expires',
              d.maxUses ? (d.uses || 0) + ' of ' + d.maxUses + ' uses' : (d.uses || 0) + ' uses',
              d.createdBy ? 'by ' + d.createdBy : '',
            ]
              .filter(Boolean)
              .join(' · '),
          ) +
          '</p></div>',
      ),
      d.maxUses ? k.progress((d.uses || 0) / d.maxUses, 1) : '',
    );
  },
});

type PinnedMessage = {
  text: string;
  senderName: string;
  senderAvatarDataUri?: string | null;
  createdAt: number;
  pinnedBy?: string;
};
type Pinned = { group?: string; pinned?: PinnedMessage[]; items?: PinnedMessage[] };

export const pinned = defineWidget<Pinned>({
  domain: 'groups',
  name: 'pinned',
  title: 'Pinned messages',
  description: 'Messages pinned in a group chat, with senders and dates.',
  examples: [
    {
      group: 'Flat 4B',
      items: [
        {
          text: 'Rent is due on the first of each month',
          senderName: 'Aarav Shah',
          createdAt: daysAgo(60),
          pinnedBy: 'Aarav',
        },
        {
          text: 'Wi-Fi password is on the fridge 🙂',
          senderName: 'Meera Iyer',
          createdAt: daysAgo(30),
        },
      ],
    },
  ],
  empty: { group: 'Group', items: [] },
  render: (d, k) => {
    const items = k.arr(d.pinned ?? d.items);
    const header = k.header(
      d.group || 'Group chat',
      'Pinned messages',
      items.length ? k.pill(String(items.length)) : '',
    );
    if (!items.length)
      return k.page(
        header,
        k.empty('Nothing pinned', 'Pin important messages to keep them handy.', 'pin'),
      );
    return k.page(
      header,
      k.list(
        items.map((m) =>
          k.row({
            lead: k.avatar(m.senderName, 30, m.senderAvatarDataUri),
            title: m.text,
            sub:
              m.senderName +
              ' · ' +
              k.date(m.createdAt, 'day') +
              (m.pinnedBy ? ' · pinned by ' + m.pinnedBy : ''),
          }),
        ),
      ),
    );
  },
});

/** Unread chat counts per group (`finapp.groups.unread_counts` returns `{ counts }`). */
type UnreadGroup = {
  groupId: string;
  groupName?: string;
  groupIcon?: string;
  groupColor?: string;
  count: number;
};
type Unread = { counts?: UnreadGroup[] | Record<string, number> };

export const unread = defineWidget<Unread>({
  domain: 'groups',
  name: 'unread',
  title: 'Unread group messages',
  description: 'How many unread messages each group chat has.',
  examples: [
    {
      counts: [
        { groupId: 'g1', groupName: 'Goa trip', count: 12 },
        { groupId: 'g2', groupName: 'Flat 4B', count: 3 },
        { groupId: 'g3', groupName: 'Office lunch', count: 1 },
      ],
    },
  ],
  empty: { counts: [] },
  render: (d, k) => {
    const raw = d.counts;
    const list: UnreadGroup[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object'
        ? Object.entries(raw).map(([groupId, count]) => ({ groupId, count: k.num(count) }))
        : [];
    const items = list.filter((c) => c.count > 0);
    if (!items.length)
      return k.page(
        k.header('Chats', 'Unread'),
        k.empty('All caught up', 'No unread messages in your groups.', 'check'),
      );
    return k.page(
      k.header('Chats', 'Unread', k.pill(String(k.sum(items.map((c) => c.count))), 'accent')),
      k.list(
        items.map((c) =>
          k.row({
            lead: k.glyph(c.groupName, c.groupIcon || 'chat', 'accent', 34, c.groupColor),
            title: c.groupName || 'Group chat',
            sub: c.groupName ? '' : 'Group ID: ' + c.groupId,
            value: String(c.count),
            valueSub: 'unread',
            valueTone: 'accent',
          }),
        ),
      ),
    );
  },
});

type SharedHistory = {
  currency?: string;
  person?: string;
  avatarDataUri?: string | null;
  netMinor?: Minor;
  groups?: Array<{ name: string; balanceMinor: Minor; icon?: string; color?: string }>;
  items: Array<{
    title: string;
    group?: string;
    currency?: string;
    amountMinor: Minor;
    occurredAt: number;
    direction?: 'you_paid' | 'they_paid' | 'settlement';
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
  }>;
};

export const sharedHistory = defineWidget<SharedHistory>({
  domain: 'groups',
  name: 'sharedHistory',
  title: 'Shared history with a person',
  description:
    'Everything you share with one person across groups: net balance, per-group balance and recent items.',
  examples: [
    {
      currency: CUR,
      person: 'Meera Iyer',
      netMinor: -128_000,
      groups: [
        { name: 'Flat 4B', balanceMinor: -168_000 },
        { name: 'Goa trip', balanceMinor: 40_000 },
      ],
      items: [
        {
          title: 'Electricity bill',
          group: 'Flat 4B',
          amountMinor: 80_000,
          occurredAt: daysAgo(3),
          direction: 'they_paid',
        },
        {
          title: 'Scooter rental',
          group: 'Goa trip',
          amountMinor: 60_000,
          occurredAt: daysAgo(5),
          direction: 'they_paid',
        },
        {
          title: 'Settled up',
          group: 'Flat 4B',
          amountMinor: 120_000,
          occurredAt: daysAgo(20),
          direction: 'settlement',
        },
      ],
    },
  ],
  empty: { currency: CUR, person: 'Friend', netMinor: 0, groups: [], items: [] },
  render: (d, k) => {
    const net = d.netMinor === undefined ? null : k.num(d.netMinor);
    const groups = k.arr(d.groups);
    const items = k.arr(d.items);
    const header = k.header(
      d.person || 'Groups',
      'Shared history',
      d.person ? k.avatar(d.person, 36, d.avatarDataUri) : '',
    );
    if (!items.length && !groups.length && !net)
      return k.page(
        header,
        k.empty('Nothing shared yet', 'Shared expenses will show here.', 'users'),
      );
    return k.page(
      header,
      net !== null && d.currency
        ? k.hero({
            label: net === 0 ? 'All square' : net > 0 ? 'Owed to you' : 'You owe',
            value: k.money(Math.abs(net), d.currency),
            tone: k.toneOf(net),
          })
        : '',
      groups.length && d.currency
        ? k.section(
            'By group',
            k.list(
              groups.map((g) =>
                k.row({
                  lead: k.glyph(g.name, g.icon || 'users', 'accent', 34, g.color),
                  title: g.name,
                  value: k.money(g.balanceMinor, d.currency, { sign: true }),
                  valueTone: k.toneOf(k.num(g.balanceMinor)),
                }),
              ),
            ),
          )
        : '',
      items.length
        ? k.section(
            'Recent',
            k.list(
              items.map((i) =>
                k.row({
                  lead:
                    i.direction === 'settlement'
                      ? k.tile(k.icon('swap', 16), 'accent')
                      : k.categoryGlyph(i.categoryName, i.categoryIcon, i.categoryColor),
                  title: i.title,
                  sub: [
                    i.group,
                    i.direction === 'you_paid'
                      ? 'You paid'
                      : i.direction === 'they_paid'
                        ? (d.person || 'Friend') + ' paid'
                        : i.direction === 'settlement'
                          ? 'Settlement'
                          : i.categoryName,
                    k.date(i.occurredAt, 'day'),
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  value: k.amount(i, 'amount', d.currency),
                }),
              ),
            ),
          )
        : '',
    );
  },
});

type Daily = {
  currency: string;
  group: string;
  perPerson: Array<{ name: string; valuesMinor: number[] }>;
  days: string[];
};

export const perPersonDaily = defineWidget<Daily>({
  domain: 'groups',
  name: 'perPersonDaily',
  title: 'Who paid each day',
  description: 'Stacked daily columns of what each member paid during a trip or event.',
  examples: [
    {
      currency: CUR,
      group: 'Goa trip',
      days: ['Fri', 'Sat', 'Sun', 'Mon', 'Tue'],
      perPerson: ['You', 'Aarav', 'Meera', 'Kabir'].map((name, i) => ({
        name,
        valuesMinor: series(5, [300_000, 600_000, 200_000, 100_000][i]!, 0.8, 601 + i),
      })),
    },
  ],
  empty: { currency: CUR, group: 'Group', perPerson: [], days: [] },
  render: (d, k) => {
    if (!k.arr(d.perPerson).length || !k.arr(d.days).length)
      return k.page(
        k.header(d.group, 'Who paid each day'),
        k.empty('No expenses yet', undefined, 'users'),
      );
    return k.page(
      k.header(d.group, 'Who paid each day'),
      k.card(
        k.columns({
          labels: d.days,
          series: d.perPerson.slice(0, 8).map((p) => ({ name: p.name, values: p.valuesMinor })),
          mode: 'stacked',
          currency: d.currency,
          title: 'Paid per member per day',
        }),
      ),
    );
  },
});

type Created = {
  group: string;
  expense: {
    title: string;
    amountMinor: Minor;
    currency: string;
    paidBy: string;
    payerAvatarDataUri?: string | null;
    categoryName?: string;
    categoryIcon?: string;
    categoryColor?: string;
    split: Array<{ name: string; amountMinor: Minor }>;
  };
} | null;

export const expenseAdded = defineWidget<Created>({
  domain: 'groups',
  name: 'expenseAdded',
  title: 'Expense added',
  description: 'Confirmation of a new group expense with the split per member as a segmented bar.',
  examples: [
    {
      group: 'Goa trip',
      expense: {
        title: 'Sunset cruise',
        amountMinor: 480_000,
        currency: CUR,
        paidBy: 'You',
        categoryName: 'Activities',
        categoryIcon: '⛵',
        categoryColor: '#D9E8FD',
        split: [
          { name: 'You', amountMinor: 120_000 },
          { name: 'Aarav', amountMinor: 120_000 },
          { name: 'Meera', amountMinor: 120_000 },
          { name: 'Kabir', amountMinor: 120_000 },
        ],
      },
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.expense) return k.page(k.empty('No expense was added', undefined, 'receipt'));
    const e = d.expense;
    return k.page(
      k.header(d.group, 'Expense added', k.pill('Recorded', 'accent')),
      k.list([
        k.row({
          lead: k.categoryGlyph(e.categoryName, e.categoryIcon, e.categoryColor),
          title: e.title,
          sub: e.categoryName,
          value: k.amount(e, 'amount'),
        }),
        k.person({ name: e.paidBy, image: e.payerAvatarDataUri, sub: 'Paid by' }),
      ]),
      k.section(
        'Split',
        k.card(
          k.segments({
            items: k
              .arr(e.split)
              .map((s, i) => ({ label: s.name, value: k.num(s.amountMinor), tone: i })),
            currency: e.currency,
            title: 'Split',
          }),
        ),
      ),
    );
  },
});

export const groupWidgets = [
  groupList,
  groupDetail,
  members,
  invitations,
  settlements,
  groupChat,
  expenseHistory,
  groupExpenses,
  memberBreakdown,
  groupCategories,
  groupActivity,
  tripSummary,
  balanceMatrix,
  settleProgress,
  groupsCompared,
  inviteLink,
  pinned,
  unread,
  sharedHistory,
  perPersonDaily,
  expenseAdded,
];
