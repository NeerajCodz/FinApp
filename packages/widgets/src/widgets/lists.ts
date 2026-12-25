import { CUR, daysAgo } from '../sample';
import { defineWidget, type Minor } from '../types';

type ListSummary = {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  role?: 'owner' | 'editor' | 'viewer' | string;
  access?: string;
  isShared?: boolean;
  transactionCount: number;
  updatedAt?: number;
};

type ListDirectory = { query?: string; items?: ListSummary[]; isDone?: boolean };

export const directory = defineWidget<ListDirectory>({
  domain: 'lists',
  name: 'directory',
  title: 'Transaction lists',
  description: 'Lists you can access, with your role, item count and latest activity.',
  invoking: 'Opening your lists…',
  views: ['lists.detail'],
  examples: [
    {
      items: [
        {
          id: 'list1',
          name: 'Goa weekend',
          description: 'Shared trip costs',
          icon: '✈️',
          color: '#0EA5E9',
          role: 'owner',
          isShared: true,
          transactionCount: 12,
          updatedAt: daysAgo(1),
        },
        {
          id: 'list2',
          name: 'Home setup',
          role: 'editor',
          transactionCount: 7,
          updatedAt: daysAgo(3),
        },
        {
          id: 'list3',
          name: 'Gift ideas',
          role: 'viewer',
          transactionCount: 4,
          updatedAt: daysAgo(8),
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
        k.header('Lists', 'Transaction collections'),
        d.query
          ? k.empty(
              'No lists match “' + d.query + '”',
              'Try another name or description.',
              'search',
            )
          : k.empty('No lists found', 'Create a list or ask someone to share one with you.', 'tag'),
      );
    return k.page(
      k.header('Lists', 'Transaction collections', k.pill(k.plural(items.length, 'list'))),
      d.query ? '<div class="chips">' + k.pill('Search: ' + d.query, 'accent') + '</div>' : '',
      k.section(
        'Your lists',
        k.list(
          items.map((item) =>
            k.row({
              lead: k.glyph(item.name, item.icon, undefined, 34, item.color),
              title: item.name,
              badge: item.role
                ? k.pill(item.role.replace(/^./, (letter) => letter.toUpperCase()))
                : '',
              sub: [
                item.isShared || item.access === 'shared'
                  ? 'Shared'
                  : item.isShared === false
                    ? 'Private'
                    : '',
                item.updatedAt ? 'Updated ' + k.date(item.updatedAt, 'day') : '',
                item.description,
              ]
                .filter(Boolean)
                .join(' · '),
              value: k.number(k.num(item.transactionCount)),
              valueSub: item.transactionCount === 1 ? 'Transaction' : 'Transactions',
              html: k.actions(
                k.button({
                  label: 'Open',
                  call: 'finapp.finance.lists.get',
                  args: { listId: item.id },
                  view: 'lists.detail',
                }),
              ),
            }),
          ),
        ),
      ),
      d.isDone === false ? k.note('More lists are available. Ask for the next page.') : '',
    );
  },
});

type ListItem = {
  id: string;
  title: string;
  type: string;
  amountMinor: Minor;
  amountFormatted?: string;
  currency: string;
  contributor?: string;
  canRemove?: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
  categoryColor?: string;
};

type Member = {
  email?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string | null;
  isSelf?: boolean;
  role?: string;
};

type ListDetail = {
  id?: string;
  name?: string;
  description?: string;
  icon?: string;
  color?: string;
  role?: string;
  isShared?: boolean;
  showCategory?: boolean;
  showDateTime?: boolean;
  transactionCount?: number;
  updatedAt?: number;
  ownerName?: string;
  items?: ListItem[];
  members?: Member[];
  canAdd?: boolean;
} | null;

export const detail = defineWidget<ListDetail>({
  domain: 'lists',
  name: 'detail',
  title: 'Transaction list',
  description:
    'A privacy-filtered list with transaction totals and only the category/date fields the owner enabled.',
  invoking: 'Opening the list…',
  examples: [
    {
      id: 'list1',
      name: 'Goa weekend',
      description: 'Shared trip costs',
      icon: '✈️',
      color: '#0EA5E9',
      role: 'owner',
      isShared: true,
      showCategory: true,
      showDateTime: true,
      transactionCount: 2,
      updatedAt: daysAgo(1),
      canAdd: true,
      items: [
        {
          id: 'item1',
          title: 'Ferry tickets',
          type: 'expense',
          amountMinor: 125_000,
          currency: CUR,
          canRemove: true,
          occurredAt: daysAgo(1),
          categoryName: 'Travel',
          categoryIcon: '✈️',
          categoryColor: '#0EA5E9',
        },
        {
          id: 'item2',
          title: 'Dinner',
          type: 'expense',
          amountMinor: 84_000,
          currency: CUR,
          canRemove: true,
          occurredAt: daysAgo(2),
          categoryName: 'Dining',
          categoryIcon: '🍲',
          categoryColor: '#F59E0B',
        },
      ],
      members: [
        { username: 'sam', displayName: 'Sam Taylor', role: 'editor' },
        { username: 'lee', displayName: 'Lee Chen', role: 'viewer' },
      ],
    },
  ],
  empty: null,
  render: (d, k) => {
    if (!d || !d.name)
      return k.page(
        k.empty(
          'List not available',
          'It may have been removed or shared link access has expired.',
          'tag',
        ),
      );
    const items = k.arr(d.items);
    const count = d.transactionCount ?? items.length;
    return k.page(
      k.header('Transaction list', d.name, k.glyph(d.name, d.icon, undefined, 40, d.color)),
      d.description ? k.note(d.description) : '',
      '<div class="chips">' +
        k.pill(d.role ? d.role.replace(/^./, (letter) => letter.toUpperCase()) : 'Shared view') +
        (d.isShared && d.role ? k.pill('Shared') : '') +
        k.pill(d.showCategory ? 'Categories visible' : 'Categories hidden') +
        k.pill(d.showDateTime ? 'Dates and times visible' : 'Dates and times hidden') +
        '</div>',
      d.ownerName || d.updatedAt
        ? k.note(
            [
              d.ownerName ? 'Owner: ' + d.ownerName : '',
              d.updatedAt ? 'Updated ' + k.date(d.updatedAt) : '',
            ]
              .filter(Boolean)
              .join(' · '),
          )
        : '',
      k.section(
        'Transactions',
        items.length
          ? k.list(
              items.map((item) => {
                const categoryVisible =
                  d.showCategory === true &&
                  (item.categoryName || item.categoryIcon || item.categoryColor);
                return k.row({
                  lead: categoryVisible
                    ? k.categoryGlyph(item.categoryName, item.categoryIcon, item.categoryColor)
                    : k.tile(k.icon(item.type === 'transfer' ? 'swap' : 'receipt')),
                  title: item.title,
                  sub: [
                    k
                      .str(item.type, 'transaction')
                      .replace(/_/g, ' ')
                      .replace(/^./, (letter) => letter.toUpperCase()),
                    d.showCategory === true ? item.categoryName : '',
                    d.showDateTime === true ? k.date(item.occurredAt, 'datetime') : '',
                    item.contributor,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  value: k.txAmount(item),
                  valueTone: k.txSign(item.type).tone,
                });
              }),
            )
          : k.empty(
              'No transactions yet',
              'Transactions added to this list appear here.',
              'receipt',
            ),
        k.text(k.plural(count, 'transaction')),
      ),
      k.arr(d.members).length
        ? k.section(
            'People with access',
            k.list(
              k.arr(d.members).map((member) =>
                k.row({
                  lead: k.avatar(
                    member.displayName || member.username || member.email || '?',
                    32,
                    member.avatarUrl,
                  ),
                  title: member.displayName || member.username || member.email || 'FinApp user',
                  sub: [
                    member.role?.replace(/^./, (letter) => letter.toUpperCase()),
                    member.username ? '@' + member.username : member.email,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  badge: member.isSelf ? k.pill('You', 'accent') : '',
                }),
              ),
            ),
          )
        : '',
      d.id
        ? k.actions(
            k.button({
              label: 'Refresh list',
              call: 'finapp.finance.lists.get',
              args: { listId: d.id },
              view: 'lists.detail',
            }),
          )
        : '',
    );
  },
});

type LinkResult = {
  token?: string;
  url?: string;
  role?: 'viewer' | 'editor' | string;
  expiresAt?: number;
};

export const link = defineWidget<LinkResult>({
  domain: 'lists',
  name: 'link',
  title: 'List sharing link',
  description: 'The owner-only result of creating or rotating an expiring list sharing link.',
  invoking: 'Creating a sharing link…',
  examples: [
    {
      token: '4ec19f0a6ed345d2ac1c170f7301bc5d0aa4fab591e0d116c1ea5842a9968486',
      url: 'https://finapp.example/list/shared/4ec19f0a6ed345d2ac1c170f7301bc5d0aa4fab591e0d116c1ea5842a9968486',
      role: 'viewer',
      expiresAt: daysAgo(-30),
    },
  ],
  empty: {},
  render: (d, k) => {
    if (!d.url)
      return k.page(
        k.header('List sharing', 'Share link'),
        k.empty(
          'Link not available',
          'Only a list owner can create or refresh a share link.',
          'link',
        ),
      );
    const role = k.str(d.role, 'viewer').replace(/^./, (letter) => letter.toUpperCase());
    return k.page(
      k.header('List sharing', 'Share link'),
      k.hero({
        label: 'Link access',
        value: role,
        sub: d.expiresAt ? 'Expires ' + k.date(d.expiresAt, 'datetime') : 'No expiry',
        aside: k.tile(k.icon('link', 19), 'accent'),
      }),
      k.section(
        'Sharing URL',
        k.card(
          '<div style="overflow-wrap:anywhere">' + k.kv([['Share link', k.esc(d.url)]]) + '</div>',
        ),
      ),
      k.note(
        d.role === 'editor'
          ? 'Anyone with the link can view. To edit, they must sign in.'
          : 'Anyone with the link can view the list. Share it only with people you intend to give access.',
      ),
    );
  },
});

export const listWidgets = [directory, detail, link];
