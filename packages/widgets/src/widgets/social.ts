/** People, direct messages, notifications and trash. */
import { CUR, PEOPLE, daysAgo } from '../sample';
import { defineWidget, type Minor } from '../types';

type Person = {
  id?: string;
  _id?: string;
  username?: string;
  displayName?: string;
  name?: string;
  avatarDataUri?: string | null;
  mutualFriendCount?: number;
  mutualFriends?: number;
  mutualGroups?: number;
  balanceMinor?: Minor;
  currency?: string;
};
const PEOPLE_LIST: Person[] = PEOPLE.map((name, i) => ({
  id: 'u' + i,
  displayName: name,
  username: name.split(' ')[0]!.toLowerCase() + (i + 1),
  mutualFriendCount: (i * 3) % 7,
  mutualGroups: i % 3,
}));

/** Linked to `finapp.social.friends.list`. */
export const friends = defineWidget<{ items?: Person[] }>({
  domain: 'people',
  name: 'friends',
  title: 'Friends',
  description: 'Your friends with usernames, shared groups and (when known) who owes whom.',
  invoking: 'Loading your friends…',
  examples: [
    {
      items: PEOPLE_LIST.map((p, i) => ({
        ...p,
        balanceMinor: [120_000, -45_000, 0, 32_000, 0, -8_000][i],
        currency: CUR,
      })),
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('People', 'Friends'),
        k.empty('No friends yet', 'Find people by username and send a friend request.', 'users'),
      );
    return k.page(
      k.header('People', 'Friends', k.pill(k.plural(items.length, 'friend'))),
      k.list(
        items.map((p) => {
          const name = p.displayName || p.name || p.username || 'Finapp user';
          const b = p.balanceMinor === undefined ? null : k.num(p.balanceMinor);
          return k.person({
            name,
            image: p.avatarDataUri,
            sub: [
              p.username ? '@' + p.username : '',
              p.mutualGroups ? k.plural(p.mutualGroups, 'shared group') : '',
            ]
              .filter(Boolean)
              .join(' · '),
            value:
              b === null
                ? ''
                : b === 0
                  ? 'Settled'
                  : (b > 0 ? 'Owes you ' : 'You owe ') + k.money(Math.abs(b), p.currency),
            valueTone: b === null ? null : k.toneOf(b),
          });
        }),
      ),
    );
  },
});

/** Linked to `finapp.social.requests.list`. */
type Requests = {
  direction?: 'incoming' | 'outgoing';
  items?: Array<{ id: string; createdAt: number; person: Person }>;
  isDone?: boolean;
};

export const requests = defineWidget<Requests>({
  domain: 'people',
  name: 'requests',
  title: 'Friend requests',
  description: 'Incoming or outgoing friend requests with when they were sent.',
  examples: [
    {
      direction: 'incoming',
      items: PEOPLE_LIST.slice(2, 5).map((p, i) => ({
        id: 'fr' + i,
        createdAt: daysAgo(i * 2),
        person: p,
      })),
      isDone: true,
    },
  ],
  empty: { direction: 'incoming', items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items);
    const title = d.direction === 'outgoing' ? 'Sent requests' : 'Friend requests';
    if (!items.length)
      return k.page(
        k.header('People', title),
        k.empty(
          d.direction === 'outgoing' ? 'No pending sent requests' : 'No friend requests',
          undefined,
          'user',
        ),
      );
    return k.page(
      k.header('People', title, k.pill(String(items.length), 'accent')),
      k.list(
        items.map((r) =>
          k.person({
            name: r.person.displayName || r.person.name || r.person.username || 'Finapp user',
            image: r.person.avatarDataUri,
            sub: [r.person.username ? '@' + r.person.username : '', k.ago(r.createdAt)]
              .filter(Boolean)
              .join(' · '),
            badge: k.pill(d.direction === 'outgoing' ? 'Sent' : 'Incoming'),
          }),
        ),
      ),
    );
  },
});

/** Linked to `finapp.social.people.search`. */
export const search = defineWidget<{ query?: string; items?: Person[] }>({
  domain: 'people',
  name: 'search',
  title: 'People search',
  description: 'Finapp users matching a username search.',
  examples: [
    { query: 'me', items: PEOPLE_LIST.filter((p) => /m/i.test(p.displayName!)).slice(0, 4) },
  ],
  empty: { query: 'zz', items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    const header = k.header(
      'People',
      'Search results',
      d.query ? k.pill('@' + d.query.replace(/^@+/, '')) : '',
    );
    if (!items.length)
      return k.page(
        header,
        k.empty('No one found', 'Check the spelling — usernames match from the start.', 'search'),
      );
    return k.page(
      header,
      k.list(
        items.map((p) =>
          k.person({
            name: p.displayName || p.name || p.username || 'Finapp user',
            image: p.avatarDataUri,
            sub: p.username ? '@' + p.username : '',
          }),
        ),
      ),
    );
  },
});

type SharedGroup = { name: string; icon?: string; color?: string; memberCount?: number };

type Profile = {
  displayName: string;
  username?: string;
  bio?: string;
  avatarDataUri?: string | null;
  relationship?:
    | 'friends'
    | 'request_sent'
    | 'request_received'
    | 'none'
    | {
        status: 'friends' | 'incoming' | 'outgoing' | 'none' | 'self' | 'unknown';
        profile?: Person;
        mutualFriends?: Person[];
        sharedGroups?: SharedGroup[];
      }
    | null;
  joinedAt?: number;
  mutualFriends?: Array<string | Person>;
  sharedGroups?: Array<string | SharedGroup>;
  netMinor?: Minor;
  currency?: string;
} | null;

export const profile = defineWidget<Profile>({
  domain: 'people',
  name: 'profile',
  title: 'Person',
  description:
    'Someone’s public profile: username, relationship, mutual friends, shared groups and your net balance.',
  examples: [
    {
      displayName: 'Meera Iyer',
      username: 'meera2',
      bio: 'Product designer · chai over coffee',
      relationship: {
        status: 'friends',
        mutualFriends: PEOPLE_LIST.filter((p) =>
          ['Aarav Shah', 'Kabir Rao', 'Diya Menon'].includes(p.displayName || ''),
        ),
        sharedGroups: [
          { name: 'Flat 4B', icon: '🏠', color: '#E5DAF8', memberCount: 3 },
          { name: 'Goa trip', icon: '🏖️', color: '#B9E6DA', memberCount: 4 },
        ],
      },
      joinedAt: Date.UTC(2025, 3, 2),
      netMinor: -128_000,
      currency: CUR,
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.displayName)
      return k.page(
        k.empty(
          'Profile not available',
          'This person may have deleted their account or hidden their profile.',
          'user',
        ),
      );
    const labels: Record<string, string> = {
      friends: 'Friends',
      incoming: 'Wants to be friends',
      outgoing: 'Request sent',
      request_sent: 'Request sent',
      request_received: 'Wants to be friends',
      none: 'Not connected',
      self: 'Your profile',
    };
    const connection = d.relationship && typeof d.relationship === 'object' ? d.relationship : null;
    const status = connection?.status || (typeof d.relationship === 'string' ? d.relationship : '');
    const label = Object.hasOwn(labels, status) ? labels[status]! : '';
    const mutuals = k.arr(connection?.mutualFriends ?? d.mutualFriends).map((p) =>
      typeof p === 'string'
        ? { name: p }
        : {
            name: p.displayName || p.name || p.username || 'Finapp user',
            image: p.avatarDataUri,
          },
    );
    const groups = k.arr(connection?.sharedGroups ?? d.sharedGroups);
    const sub = [
      d.username ? '@' + d.username : '',
      d.joinedAt ? 'Joined ' + k.date(d.joinedAt, 'month') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const net = d.netMinor === undefined ? null : k.num(d.netMinor);
    return k.page(
      k.header(
        'People',
        d.displayName,
        k.avatar(d.displayName, 44, d.avatarDataUri ?? connection?.profile?.avatarDataUri),
      ),
      sub || label || d.bio
        ? k.card(
            '<div class="chips">' +
              (sub ? '<span class="sub">' + k.esc(sub) + '</span>' : '') +
              (label ? k.pill(label, status === 'friends' ? 'accent' : null) : '') +
              '</div>' +
              (d.bio ? k.note(d.bio) : ''),
          )
        : '',
      net !== null && d.currency
        ? k.stats([
            {
              label: net === 0 ? 'All square' : net > 0 ? 'Owes you' : 'You owe',
              value: k.money(Math.abs(net), d.currency),
              tone: k.toneOf(net),
            },
          ])
        : '',
      mutuals.length
        ? k.section(
            'Mutual friends',
            k.card(
              '<div style="display:flex;gap:10px;align-items:center">' +
                k.avatars(mutuals) +
                '<span class="sub">' +
                k.esc(
                  mutuals
                    .slice(0, 2)
                    .map((p) => p.name)
                    .join(', ') +
                    (mutuals.length > 2 ? ' and ' + (mutuals.length - 2) + ' more' : ''),
                ) +
                '</span></div>',
            ),
            k.pill(String(mutuals.length)),
          )
        : '',
      groups.length
        ? k.section(
            'Shared groups',
            k.list(
              groups.map((g) => {
                const group: SharedGroup = typeof g === 'string' ? { name: g } : g;
                return k.row({
                  lead: k.glyph(group.name, group.icon || 'users', 'accent', 30, group.color),
                  title: group.name,
                  sub: group.memberCount ? k.plural(group.memberCount, 'member') : '',
                });
              }),
            ),
          )
        : '',
    );
  },
});

export const suggestions = defineWidget<{ items?: Person[] }>({
  domain: 'people',
  name: 'suggestions',
  title: 'People you may know',
  description: 'Suggested people based on mutual friends and shared groups.',
  examples: [{ items: PEOPLE_LIST.slice(3) }],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('People', 'Suggestions'),
        k.empty('No suggestions right now', undefined, 'users'),
      );
    return k.page(
      k.header('People', 'You may know'),
      k.list(
        items.map((p) => {
          const mutuals = p.mutualFriendCount ?? p.mutualFriends;
          return k.person({
            name: p.displayName || p.name || p.username || 'Finapp user',
            image: p.avatarDataUri,
            sub: [
              p.username ? '@' + p.username : '',
              mutuals ? k.plural(mutuals, 'mutual friend') : '',
              p.mutualGroups ? k.plural(p.mutualGroups, 'shared group') : '',
            ]
              .filter(Boolean)
              .join(' · '),
          });
        }),
      ),
    );
  },
});

type Frequent = {
  currency: string;
  items: Array<{
    name: string;
    avatarDataUri?: string | null;
    transactionCount: number;
    amountMinor: Minor;
  }>;
};

export const frequent = defineWidget<Frequent>({
  domain: 'people',
  name: 'frequent',
  title: 'People you split with most',
  description:
    'The people you share the most expenses with, ranked by count, with the amounts involved.',
  examples: [
    {
      currency: CUR,
      items: PEOPLE.slice(0, 5).map((name, i) => ({
        name,
        transactionCount: [42, 31, 18, 9, 4][i]!,
        amountMinor: [8_400_000, 4_120_000, 1_960_000, 720_000, 240_000][i]!,
      })),
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('People', 'Split with most'),
        k.empty('No shared expenses yet', undefined, 'users'),
      );
    return k.page(
      k.header('People', 'Split with most'),
      k.card(
        k.barList({
          items: items.map((p) => ({
            label: p.name,
            value: p.transactionCount,
            valueText: k.plural(p.transactionCount, 'expense'),
            lead: k.avatar(p.name, 28, p.avatarDataUri),
            sub: k.amount(p, 'amount', d.currency) + ' together',
            tone: 1,
          })),
          format: 'number',
          title: 'Shared expenses by person',
        }),
      ),
    );
  },
});

type FriendBalances = {
  currency: string;
  items: Array<{ name: string; balanceMinor: Minor; avatarDataUri?: string | null }>;
};

export const friendBalances = defineWidget<FriendBalances>({
  domain: 'people',
  name: 'balances',
  title: 'Balances with friends',
  description:
    'Net balance with each friend across all groups: owed to you on one side, owed by you on the other.',
  examples: [
    {
      currency: CUR,
      items: PEOPLE.map((name, i) => ({
        name,
        balanceMinor: [345_000, -128_000, 62_000, -40_000, 18_000, 0][i]!,
      })),
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .filter((p) => k.num(p.balanceMinor) !== 0)
      .sort((a, b) => k.num(b.balanceMinor) - k.num(a.balanceMinor));
    if (!items.length)
      return k.page(
        k.header('People', 'Balances'),
        k.empty('All square with everyone', undefined, 'check'),
      );
    const owed = k.sum(items.filter((p) => k.num(p.balanceMinor) > 0).map((p) => p.balanceMinor));
    const owe = -k.sum(items.filter((p) => k.num(p.balanceMinor) < 0).map((p) => p.balanceMinor));
    const top = k.max(
      items.map((p) => Math.abs(k.num(p.balanceMinor))),
      1,
    );
    return k.page(
      k.header('People', 'Balances with friends'),
      k.stats([
        { label: 'Owed to you', value: k.money(owed, d.currency), tone: 'income' },
        { label: 'You owe', value: k.money(owe, d.currency), tone: 'expense' },
        {
          label: 'Net',
          value: k.money(owed - owe, d.currency, { sign: true }),
          tone: k.toneOf(owed - owe),
        },
      ]),
      k.card(
        items
          .map((p) => {
            const v = k.num(p.balanceMinor);
            const w = Math.round((Math.abs(v) / top) * 100);
            return (
              '<div class="brow" data-tip="' +
              k.esc(
                p.name +
                  ': ' +
                  (v > 0 ? 'owes you ' : 'you owe ') +
                  k.money(Math.abs(v), d.currency),
              ) +
              '" style="padding:4px 0">' +
              k.avatar(p.name, 28, p.avatarDataUri) +
              '<div class="grow"><div class="title">' +
              k.esc(p.name) +
              '</div><div aria-hidden="true" style="display:grid;grid-template-columns:1fr 1fr;align-items:center;margin-top:4px"><div style="display:flex;justify-content:flex-end;border-right:1px solid var(--line)">' +
              (v < 0
                ? '<i style="display:block;height:10px;width:' +
                  w +
                  '%;background:var(--expense);border-radius:4px 0 0 4px"></i>'
                : '') +
              '</div><div>' +
              (v > 0
                ? '<i style="display:block;height:10px;width:' +
                  w +
                  '%;background:var(--income);border-radius:0 4px 4px 0"></i>'
                : '') +
              '</div></div></div><div class="val"><span class="amount ' +
              (v > 0 ? 'pos' : 'neg') +
              '">' +
              k.esc(k.money(v, d.currency, { sign: true })) +
              '</span><span class="sub">' +
              (v > 0 ? 'Owes you' : 'You owe') +
              '</span></div></div>'
            );
          })
          .join('') +
          k.srTable(
            'Balances with friends',
            ['Person', 'Balance'],
            items.map((p) => [p.name, k.money(p.balanceMinor, d.currency, { sign: true })]),
          ),
      ),
    );
  },
});

// ---------- Direct messages ----------

/** Linked to `finapp.social.direct_messages.conversations.list`. */
type Conversations = {
  items?: Array<{
    id: string;
    updatedAt: number;
    person: Person;
    lastMessage?: string;
    unread?: number;
    pinned?: boolean;
  }>;
  isDone?: boolean;
};

export const conversations = defineWidget<Conversations>({
  domain: 'chats',
  name: 'conversations',
  title: 'Conversations',
  description: 'Your direct conversations, most recent first, with last message and unread count.',
  invoking: 'Loading conversations…',
  examples: [
    {
      items: PEOPLE_LIST.slice(0, 5).map((p, i) => ({
        id: 'c' + i,
        updatedAt: daysAgo(i, 20 - i),
        person: p,
        lastMessage: [
          'Sent ₹1,200 for the cab 👍',
          'See you at 7?',
          'Can you add the dinner bill?',
          'haha yes',
          'Thanks!',
        ][i],
        unread: [2, 0, 1, 0, 0][i],
        pinned: i === 0,
      })),
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .slice()
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt);
    if (!items.length)
      return k.page(
        k.header('Messages', 'Conversations'),
        k.empty('No conversations yet', 'Start a chat with a friend.', 'chat'),
      );
    return k.page(
      k.header('Messages', 'Conversations', k.pill(k.plural(items.length, 'chat'))),
      k.list(
        items.map((c) => {
          const name = c.person.displayName || c.person.name || c.person.username || 'Finapp user';
          return k.row({
            lead: k.avatar(name, 34, c.person.avatarDataUri),
            title: name,
            badge: c.pinned ? k.pill('Pinned') : '',
            sub: c.lastMessage || (c.person.username ? '@' + c.person.username : ''),
            value: c.unread ? k.plural(c.unread, 'unread message') : k.ago(c.updatedAt),
            valueTone: c.unread ? 'accent' : 'muted',
            valueSub: c.unread ? k.ago(c.updatedAt) : '',
          });
        }),
      ),
    );
  },
});

/** Linked to `finapp.social.direct_messages.list`. */
type Thread = {
  withName?: string;
  avatarDataUri?: string | null;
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

export const thread = defineWidget<Thread>({
  domain: 'chats',
  name: 'thread',
  title: 'Messages',
  description: 'A direct message thread, oldest to newest, with payment events shown inline.',
  examples: [
    {
      withName: 'Aarav Shah',
      meName: 'You',
      items: [
        {
          id: 'd5',
          kind: 'text',
          text: 'Got it, thanks!',
          createdAt: daysAgo(0, 12),
          senderName: 'You',
        },
        {
          id: 'd4',
          kind: 'payment',
          text: 'Aarav paid you ₹1,200',
          createdAt: daysAgo(0, 11),
          senderName: 'Aarav Shah',
        },
        {
          id: 'd3',
          kind: 'text',
          text: 'Sending for the cab now',
          createdAt: daysAgo(0, 11),
          senderName: 'Aarav Shah',
        },
        {
          id: 'd2',
          kind: 'text',
          text: 'It was ₹2,400, split two ways',
          createdAt: daysAgo(1, 22),
          senderName: 'You',
        },
        {
          id: 'd1',
          kind: 'text',
          text: 'How much was the airport cab?',
          createdAt: daysAgo(1, 21),
          senderName: 'Aarav Shah',
        },
      ],
      isDone: true,
    },
  ],
  empty: { items: [], isDone: true },
  render: (d, k) => {
    const items = k.arr(d.items).slice().reverse();
    const header = k.header(
      'Direct messages',
      d.withName || 'Conversation',
      d.withName ? k.avatar(d.withName, 36, d.avatarDataUri) : '',
    );
    if (!items.length)
      return k.page(
        header,
        k.empty('No messages in this window', 'Try an earlier date range.', 'chat'),
      );
    return k.page(
      header,
      d.isDone === false ? k.note('Older messages available') : '',
      '<div class="thread">' +
        items
          .map((m) => {
            const time = k.date(m.createdAt, 'time');
            switch (m.kind) {
              case 'payment':
              case 'system':
                return (
                  '<p class="note" style="text-align:center">' +
                  k.icon(m.kind === 'payment' ? 'swap' : 'info', 12) +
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
                    m.kind === 'audio' ? 'Voice message' : m.kind === 'image' ? 'Image' : '',
                  ),
                  from: m.senderName,
                  image: m.senderAvatarDataUri,
                  mine: m.mine ?? m.senderName === (d.meName || 'You'),
                  time,
                });
            }
          })
          .join('') +
        '</div>',
    );
  },
});

type DmUnread = {
  items: Array<{ name: string; count: number; lastAt: number; avatarDataUri?: string | null }>;
};

export const dmUnread = defineWidget<DmUnread>({
  domain: 'chats',
  name: 'unread',
  title: 'Unread messages',
  description: 'Who has messaged you that you have not read yet.',
  examples: [
    {
      items: [
        { name: 'Aarav Shah', count: 2, lastAt: daysAgo(0, 11) },
        { name: 'Kabir Rao', count: 1, lastAt: daysAgo(1) },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k.arr(d.items).filter((i) => i.count > 0);
    if (!items.length)
      return k.page(k.header('Messages', 'Unread'), k.empty('All caught up', undefined, 'check'));
    return k.page(
      k.header('Messages', 'Unread', k.pill(String(k.sum(items.map((i) => i.count))), 'accent')),
      k.list(
        items.map((i) =>
          k.person({
            name: i.name,
            image: i.avatarDataUri,
            sub: k.ago(i.lastAt),
            value: k.plural(i.count, 'message'),
            valueTone: 'accent',
          }),
        ),
      ),
    );
  },
});

type DmPinnedMessage = {
  text: string;
  senderName: string;
  senderAvatarDataUri?: string | null;
  createdAt: number;
};
type DmPinned = { withName?: string; pinned?: DmPinnedMessage[]; items?: DmPinnedMessage[] };

export const dmPinned = defineWidget<DmPinned>({
  domain: 'chats',
  name: 'pinned',
  title: 'Pinned in conversation',
  description: 'Messages pinned in a direct conversation.',
  examples: [
    {
      withName: 'Meera Iyer',
      items: [
        {
          text: 'Meet at the station entrance at 8',
          senderName: 'Meera Iyer',
          createdAt: daysAgo(30),
        },
        { text: 'The tickets are in our trip folder', senderName: 'You', createdAt: daysAgo(9) },
      ],
    },
  ],
  empty: { withName: 'Friend', items: [] },
  render: (d, k) => {
    const items = k.arr(d.pinned ?? d.items);
    const header = k.header(
      d.withName || 'Direct messages',
      'Pinned messages',
      items.length ? k.pill(String(items.length)) : '',
    );
    if (!items.length) return k.page(header, k.empty('Nothing pinned', undefined, 'pin'));
    return k.page(
      header,
      k.list(
        items.map((m) =>
          k.row({
            lead: k.avatar(m.senderName, 30, m.senderAvatarDataUri),
            title: m.text,
            sub: m.senderName + ' · ' + k.date(m.createdAt, 'day'),
          }),
        ),
      ),
    );
  },
});

type Requests2 = {
  currency: string;
  items: Array<{
    from: string;
    to: string;
    avatarDataUri?: string | null;
    currency?: string;
    amountMinor: Minor;
    note?: string;
    createdAt: number;
    status: 'pending' | 'paid' | 'declined';
  }>;
};

export const paymentRequests = defineWidget<Requests2>({
  domain: 'chats',
  name: 'paymentRequests',
  title: 'Payment requests',
  description: 'Money requested in chats — by you and from you — with status.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          from: 'You',
          to: 'Kabir Rao',
          amountMinor: 64_000,
          note: 'Movie tickets',
          createdAt: daysAgo(2),
          status: 'pending',
        },
        {
          from: 'Meera Iyer',
          to: 'You',
          amountMinor: 80_000,
          note: 'Electricity',
          createdAt: daysAgo(3),
          status: 'pending',
        },
        {
          from: 'You',
          to: 'Aarav Shah',
          amountMinor: 120_000,
          note: 'Cab',
          createdAt: daysAgo(1),
          status: 'paid',
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    if (!items.length)
      return k.page(
        k.header('Messages', 'Payment requests'),
        k.empty('No payment requests', undefined, 'swap'),
      );
    return k.page(
      k.header('Messages', 'Payment requests', k.pill(k.plural(items.length, 'request'))),
      k.list(
        items.map((r) =>
          k.row({
            lead: k.avatar(r.from === 'You' ? r.to : r.from, 34, r.avatarDataUri),
            title: r.from === 'You' ? 'You asked ' + r.to : r.from + ' asked you',
            sub: [r.note, k.ago(r.createdAt)].filter(Boolean).join(' · '),
            badge: k.pill(r.status, r.status === 'pending' ? 'accent' : null),
            value: k.amount(r, 'amount', d.currency),
            valueTone: r.status === 'declined' ? 'muted' : r.from === 'You' ? 'income' : 'expense',
          }),
        ),
      ),
    );
  },
});

// ---------- Notifications ----------

/** Linked to `finapp.personal.notifications.list`. */
type Notifs = {
  items?: Array<{
    id: string;
    type?: string;
    title: string;
    body?: string;
    entityType?: string;
    actorName?: string;
    actorAvatarDataUri?: string | null;
    createdAt: number;
    readAt?: number | null;
  }>;
  isDone?: boolean;
};

export const notifications = defineWidget<Notifs>({
  domain: 'notifications',
  name: 'list',
  title: 'Notifications',
  description: 'Your notifications, newest first, with unread ones highlighted.',
  invoking: 'Loading notifications…',
  examples: [
    {
      items: [
        {
          id: 'n1',
          type: 'settlement',
          title: 'Aarav paid you ₹2,250',
          body: 'Goa trip',
          createdAt: daysAgo(0, 11),
        },
        {
          id: 'n2',
          type: 'split',
          title: 'Meera added Scooter rental',
          body: 'Goa trip · your share ₹600',
          createdAt: daysAgo(1, 18),
        },
        {
          id: 'n3',
          type: 'budget',
          title: 'Shopping is over its limit',
          body: '₹14,200 of ₹12,000',
          createdAt: daysAgo(2),
          readAt: daysAgo(2),
        },
        {
          id: 'n4',
          type: 'social',
          title: 'Diya Menon accepted your request',
          createdAt: daysAgo(4),
          readAt: daysAgo(3),
        },
        {
          id: 'n5',
          type: 'recurring',
          title: 'Rent is due in 3 days',
          body: '₹28,000 from HDFC Savings',
          createdAt: daysAgo(5),
          readAt: daysAgo(5),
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
        k.header('Notifications', 'Inbox'),
        k.empty('You are all caught up', 'New activity will appear here.', 'bell'),
      );
    const unread = items.filter((n) => !n.readAt).length;
    const icons: Record<string, string> = {
      transaction: 'receipt',
      budget: 'alert',
      goal: 'target',
      recurring: 'calendar',
      group: 'users',
      split: 'receipt',
      settlement: 'swap',
      security: 'shield',
      sync: 'alert',
      social: 'user',
      list: 'receipt',
    };
    return k.page(
      k.header(
        'Inbox',
        'Notifications',
        unread ? k.pill(unread + ' unread', 'accent') : k.pill('All read'),
      ),
      k.list(
        items.map((n) =>
          k.row({
            lead: n.actorName
              ? k.avatar(n.actorName, 34, n.actorAvatarDataUri)
              : k.tile(
                  k.icon(n.type && Object.hasOwn(icons, n.type) ? icons[n.type]! : 'bell', 16),
                  n.readAt ? 'neutral' : 'accent',
                ),
            title: n.title,
            sub: [n.body, k.ago(n.createdAt)].filter(Boolean).join(' · '),
            badge: n.readAt ? '' : k.pill('New', 'accent'),
            muted: !!n.readAt,
          }),
        ),
      ),
    );
  },
});

type NotifSummary = {
  period: string;
  byType: Array<{ type: string; count: number }>;
  unread: number;
};

export const notificationSummary = defineWidget<NotifSummary>({
  domain: 'notifications',
  name: 'summary',
  title: 'Notification summary',
  description: 'How many notifications you got by type this week, and how many are unread.',
  examples: [
    {
      period: 'This week',
      unread: 4,
      byType: [
        { type: 'Group expenses', count: 14 },
        { type: 'Settlements', count: 6 },
        { type: 'Reminders', count: 5 },
        { type: 'Limits', count: 3 },
        { type: 'Friends', count: 2 },
        { type: 'Security', count: 1 },
      ],
    },
  ],
  empty: { period: 'This week', unread: 0, byType: [] },
  render: (d, k) => {
    const items = k.arr(d.byType);
    if (!items.length)
      return k.page(
        k.header('Notifications', d.period),
        k.empty('No notifications', undefined, 'bell'),
      );
    return k.page(
      k.header(
        d.period,
        'Notification summary',
        d.unread ? k.pill(d.unread + ' unread', 'accent') : '',
      ),
      k.card(
        k.barList({
          items: items.map((t) => ({ label: t.type, value: t.count })),
          format: 'number',
          title: 'Notifications by type',
        }),
      ),
    );
  },
});

type Prefs = {
  channels: Array<{ label: string; push: boolean; email: boolean; inApp: boolean }>;
  quietHours?: string;
};

export const notificationPreferences = defineWidget<Prefs>({
  domain: 'notifications',
  name: 'preferences',
  title: 'Notification settings',
  description: 'Which notifications reach you by push, email and in-app, plus quiet hours.',
  examples: [
    {
      quietHours: '22:00 – 07:00',
      channels: [
        { label: 'Group expenses', push: true, email: false, inApp: true },
        { label: 'Payment reminders', push: true, email: true, inApp: true },
        { label: 'Limit alerts', push: true, email: false, inApp: true },
        { label: 'Friend requests', push: false, email: false, inApp: true },
        { label: 'Weekly digest', push: false, email: true, inApp: false },
      ],
    },
  ],
  empty: { channels: [] },
  render: (d, k) => {
    const items = k.arr(d.channels);
    if (!items.length)
      return k.page(
        k.header('Settings', 'Notifications'),
        k.empty('Default notification settings', 'You have not customised notifications.', 'bell'),
      );
    const mark = (on: boolean) => (on ? k.text('On', 'accent') : k.text('Off', 'muted'));
    return k.page(
      k.header(
        'Settings',
        'Notifications',
        d.quietHours ? k.pill('Quiet hours: ' + d.quietHours) : '',
      ),
      k.table(
        [
          { label: 'Notification' },
          { label: 'Push', align: 'center' },
          { label: 'Email', align: 'center' },
          { label: 'In app', align: 'center' },
        ],
        items.map((c) => [k.esc(c.label), mark(c.push), mark(c.email), mark(c.inApp)]),
        'Notification channels',
      ),
    );
  },
});

type Reminders = {
  currency: string;
  items: Array<{
    person: string;
    avatarDataUri?: string | null;
    group: string;
    currency?: string;
    amountMinor: Minor;
    sentAt: number;
    direction: 'sent' | 'received';
  }>;
};

export const reminders = defineWidget<Reminders>({
  domain: 'notifications',
  name: 'reminders',
  title: 'Payment reminders',
  description: 'Reminders you sent and received for money owed in groups.',
  examples: [
    {
      currency: CUR,
      items: [
        {
          person: 'Kabir Rao',
          group: 'Goa trip',
          amountMinor: 120_000,
          sentAt: daysAgo(1),
          direction: 'sent',
        },
        {
          person: 'Meera Iyer',
          group: 'Flat 4B',
          amountMinor: 168_000,
          sentAt: daysAgo(2),
          direction: 'received',
        },
      ],
    },
  ],
  empty: { currency: CUR, items: [] },
  render: (d, k) => {
    const items = k.arr(d.items);
    const header = k.header('Notifications', 'Payment reminders');
    if (!items.length) return k.page(header, k.empty('No reminders', undefined, 'bell'));
    return k.page(
      header,
      k.list(
        items.map((r) =>
          k.person({
            name: r.person,
            image: r.avatarDataUri,
            sub: [r.group, k.ago(r.sentAt)].filter(Boolean).join(' · '),
            badge: k.pill(r.direction === 'sent' ? 'Sent' : 'Received'),
            value: k.amount(r, 'amount', d.currency),
            valueTone: r.direction === 'sent' ? 'income' : 'expense',
          }),
        ),
      ),
    );
  },
});

type Digest = {
  currency: string;
  weekLabel: string;
  spentMinor: Minor;
  changePct?: number;
  highlights: string[];
  topCategory?: string;
  categoryIcon?: string;
  categoryColor?: string;
  upcomingBills?: number;
};

export const digest = defineWidget<Digest>({
  domain: 'notifications',
  name: 'weeklyDigest',
  title: 'Weekly digest',
  description:
    'The week in one card: spending and change, top category, bills ahead and highlights.',
  examples: [
    {
      currency: CUR,
      weekLabel: '17 – 23 Nov',
      spentMinor: 1_082_000,
      changePct: -0.12,
      topCategory: 'Food & dining',
      categoryIcon: '🍜',
      categoryColor: '#F8DEB5',
      upcomingBills: 3,
      highlights: [
        'You stayed under your Food limit for the 4th week',
        'Aarav settled ₹2,250 with you',
        'Japan trip goal passed 39%',
      ],
    },
  ],
  empty: { currency: CUR, weekLabel: 'This week', spentMinor: 0, highlights: [] },
  render: (d, k) => {
    if (!k.num(d.spentMinor) && !k.arr(d.highlights).length)
      return k.page(
        k.header(d.weekLabel, 'Weekly digest'),
        k.empty('A quiet week', 'Nothing to report.', 'sun'),
      );
    return k.page(
      k.header(d.weekLabel, 'Weekly digest'),
      k.stats([
        {
          label: 'Spent',
          value: k.money(d.spentMinor, d.currency),
          delta: d.changePct,
          goodWhen: 'down',
        },
        d.upcomingBills !== undefined
          ? { label: 'Bills next week', value: String(d.upcomingBills) }
          : null,
      ]),
      d.topCategory
        ? k.list([
            k.row({
              lead: k.categoryGlyph(d.topCategory, d.categoryIcon, d.categoryColor),
              title: d.topCategory,
              sub: 'Top spending category',
            }),
          ])
        : '',
      k.arr(d.highlights).length
        ? k.section(
            'Highlights',
            k.card(k.steps(d.highlights.map((h) => ({ label: h, done: true })))),
          )
        : '',
    );
  },
});

// ---------- Trash ----------

/** Linked to `finapp.finance.trash.list` ({ items: TrashItem[], retentionDays }). */
type Trash = {
  items?: Array<{
    kind: string;
    id: string;
    title: string;
    subtitle?: string;
    icon?: string;
    color?: string;
    deletedAt: number;
    purgeAt?: number | null;
  }>;
  retentionDays?: number;
};

export const trash = defineWidget<Trash>({
  domain: 'trash',
  name: 'list',
  title: 'Trash',
  description:
    'Deleted transactions, accounts, categories, goals and rules with when each is removed for good.',
  invoking: 'Opening Trash…',
  examples: [
    {
      retentionDays: 30,
      items: [
        {
          kind: 'transaction',
          id: 't1',
          title: 'Uber to airport',
          subtitle: '₹743.50 · expense · Nov 24',
          deletedAt: daysAgo(1),
          purgeAt: daysAgo(-29),
        },
        {
          kind: 'goal',
          id: 'g1',
          title: 'Old phone fund',
          subtitle: 'Goal · ₹40,000.00',
          deletedAt: daysAgo(12),
          purgeAt: daysAgo(-18),
        },
        {
          kind: 'category',
          id: 'c1',
          title: 'Misc',
          subtitle: 'Category · expense',
          icon: '🗂️',
          color: '#E5DAF8',
          deletedAt: daysAgo(26),
          purgeAt: daysAgo(-4),
        },
        {
          kind: 'recurring',
          id: 'r1',
          title: 'Hotstar',
          subtitle: 'Recurring · monthly',
          deletedAt: daysAgo(3),
          purgeAt: daysAgo(-27),
        },
      ],
    },
  ],
  empty: { items: [], retentionDays: 30 },
  render: (d, k) => {
    const items = k.arr(d.items);
    const retention =
      d.retentionDays === 0
        ? 'No automatic deletion'
        : d.retentionDays
          ? 'Retained ' + k.plural(d.retentionDays, 'day')
          : '';
    const header = k.header('Deleted items', 'Trash', retention ? k.pill(retention) : '');
    if (!items.length) return k.page(header, k.empty('Trash is empty', undefined, 'trash'));
    const kinds: Record<string, { icon: string; label: string }> = {
      transaction: { icon: 'receipt', label: 'Transaction' },
      account: { icon: 'wallet', label: 'Account' },
      category: { icon: 'tag', label: 'Category' },
      budget: { icon: 'target', label: 'Budget' },
      goal: { icon: 'target', label: 'Goal' },
      recurring: { icon: 'repeat', label: 'Recurring' },
      list: { icon: 'receipt', label: 'List' },
    };
    return k.page(
      header,
      k.list(
        items.map((t) => {
          const left = t.purgeAt ? k.daysUntil(t.purgeAt) : null;
          const kind = Object.hasOwn(kinds, t.kind) ? kinds[t.kind] : undefined;
          return k.row({
            lead:
              t.kind === 'category' && t.icon
                ? k.categoryGlyph(t.title, t.icon, t.color)
                : k.glyph(t.title, t.icon || kind?.icon || 'trash', 'neutral', 34, t.color),
            title: t.title,
            sub: [t.subtitle || kind?.label, 'Deleted ' + k.ago(t.deletedAt)]
              .filter(Boolean)
              .join(' · '),
            value:
              left === null
                ? 'No purge date'
                : left <= 0
                  ? 'Due now'
                  : k.plural(left, 'day') + ' left',
            valueSub: t.purgeAt ? 'Deletes ' + k.date(t.purgeAt, 'day') : '',
            valueTone: left !== null && left <= 7 ? 'warn' : 'muted',
          });
        }),
      ),
      k.actions(
        k.ask('Restore the latest', 'Restore the most recently deleted item from my Trash.'),
      ),
    );
  },
});

type TrashSummary = {
  retentionDays: number;
  byKind: Array<{ kind: string; count: number }>;
  purgingThisWeek: number;
};

export const trashSummary = defineWidget<TrashSummary>({
  domain: 'trash',
  name: 'summary',
  title: 'Trash summary',
  description: 'What is in Trash by type and how much will be deleted for good this week.',
  examples: [
    {
      retentionDays: 30,
      purgingThisWeek: 2,
      byKind: [
        { kind: 'Transactions', count: 9 },
        { kind: 'Recurring', count: 2 },
        { kind: 'Goals', count: 1 },
        { kind: 'Categories', count: 1 },
      ],
    },
  ],
  empty: { retentionDays: 30, purgingThisWeek: 0, byKind: [] },
  render: (d, k) => {
    const items = k.arr(d.byKind).filter((x) => x.count > 0);
    if (!items.length)
      return k.page(k.header('Trash', 'Summary'), k.empty('Trash is empty', undefined, 'trash'));
    return k.page(
      k.header(
        'Trash',
        'Summary',
        d.purgingThisWeek
          ? k.pill(k.plural(d.purgingThisWeek, 'item') + ' due this week', 'warn')
          : '',
      ),
      k.card(
        k.segments({
          items: items.map((x, i) => ({ label: x.kind, value: x.count, tone: i })),
          format: 'number',
          title: 'Trash by type',
        }),
      ),
      k.note(
        d.retentionDays
          ? 'Eligible items are deleted for good after ' + k.plural(d.retentionDays, 'day') + '.'
          : 'Automatic deletion is off.',
      ),
    );
  },
});

type Restored = { kind: string; title: string; restoredAt: number; location?: string } | null;

export const restored = defineWidget<Restored>({
  domain: 'trash',
  name: 'restored',
  title: 'Restored',
  description: 'Confirmation that an item came back from Trash and where to find it.',
  examples: [
    {
      kind: 'transaction',
      title: 'Uber to airport',
      restoredAt: daysAgo(0),
      location: 'HDFC Savings · Nov 24',
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.title) return k.page(k.empty('Nothing was restored', undefined, 'restore'));
    return k.page(
      k.header('Trash', 'Restored', k.pill('Complete', 'accent')),
      k.list([
        k.row({
          lead: k.tile(k.icon('restore', 16), 'accent'),
          title: d.title,
          sub: d.location || d.kind,
          value: k.date(d.restoredAt, 'datetime'),
          valueTone: 'muted',
        }),
      ]),
    );
  },
});

type Purge = { items: Array<{ kind: string; title: string; purgeAt: number }> };

export const purgingSoon = defineWidget<Purge>({
  domain: 'trash',
  name: 'purgingSoon',
  title: 'Deleting soon',
  description: 'Trash items that will be permanently deleted in the next 7 days.',
  examples: [
    {
      items: [
        { kind: 'category', title: 'Misc', purgeAt: daysAgo(-4) },
        { kind: 'transaction', title: 'Duplicate Swiggy order', purgeAt: daysAgo(-6) },
      ],
    },
  ],
  empty: { items: [] },
  render: (d, k) => {
    const items = k
      .arr(d.items)
      .slice()
      .sort((a, b) => a.purgeAt - b.purgeAt);
    if (!items.length)
      return k.page(
        k.header('Trash', 'Deleting soon'),
        k.empty('Nothing deleting this week', undefined, 'check'),
      );
    return k.page(
      k.header('Trash', 'Deleting soon', k.pill(k.plural(items.length, 'item'), 'warn')),
      k.list(
        items.map((t) => {
          const left = k.daysUntil(t.purgeAt);
          return k.row({
            lead: k.tile(k.icon('clock', 16), 'accent'),
            title: t.title,
            sub: t.kind,
            value: left <= 0 ? 'Due now' : k.plural(left, 'day') + ' left',
            valueSub: 'Deletes ' + k.date(t.purgeAt, 'day'),
            valueTone: 'warn',
          });
        }),
      ),
    );
  },
});

export const peopleWidgets = [
  friends,
  requests,
  search,
  profile,
  suggestions,
  frequent,
  friendBalances,
];
export const chatWidgets = [conversations, thread, dmUnread, dmPinned, paymentRequests];
export const notificationWidgets = [
  notifications,
  notificationSummary,
  notificationPreferences,
  reminders,
  digest,
];
export const trashWidgets = [trash, trashSummary, restored, purgingSoon];
