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
  examples: [
    {
      items: [
        {
          id: 'list1',
          name: 'Goa weekend',
          description: 'Shared trip costs',
          role: 'owner',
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
        k.empty('No lists found', 'Create a list or ask someone to share one with you.', 'list'),
      );
    return k.page(
      k.header('Lists', k.plural(items.length, 'list', 'lists')),
      d.query ? k.pill('Search: ' + d.query, 'accent') : '',
      k.list(
        items.map((item) =>
          k.row({
            lead: k.glyph(item.name, item.icon, 'accent'),
            title: item.name,
            badge: item.role ? k.pill(item.role, item.role === 'owner' ? 'accent' : 'muted') : '',
            sub: [
              k.plural(k.num(item.transactionCount), 'transaction'),
              item.updatedAt ? 'updated ' + k.ago(item.updatedAt) : '',
              item.description,
            ]
              .filter(Boolean)
              .join(' · '),
            html: k.actions(
              k.button({
                label: 'Open',
                call: 'finapp.finance.lists.get',
                args: { listId: item.id },
                view: 'lists.detail',
                primary: true,
              }),
            ),
          }),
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
  currency: string;
  canRemove?: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
};

type Member = {
  email?: string;
  username?: string;
  displayName?: string;
  role?: string;
};

type ListDetail = {
  id?: string;
  name?: string;
  description?: string;
  icon?: string;
  color?: string;
  role?: string;
  showCategory?: boolean;
  showDateTime?: boolean;
  transactionCount?: number;
  updatedAt?: number;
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
      role: 'owner',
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
          'list',
        ),
      );
    const items = k.arr(d.items);
    const rows = items.map((item) =>
      k.row({
        lead: item.categoryName
          ? k.glyph(item.categoryName, item.categoryIcon, 'muted')
          : k.glyph(item.title),
        title: item.title,
        sub: [
          item.categoryName,
          item.occurredAt ? k.date(item.occurredAt, 'datetime') : '',
          item.type,
        ]
          .filter(Boolean)
          .join(' · '),
        value: k.money(item.amountMinor, item.currency),
        valueTone: item.type === 'income' ? 'income' : 'expense',
      }),
    );
    return k.page(
      k.header(
        d.name,
        `${k.plural(d.transactionCount ?? items.length, 'transaction')} · ${d.role ?? 'shared view'}`,
        d.role ? k.pill(d.role, d.role === 'owner' ? 'accent' : 'muted') : '',
      ),
      d.description ? k.card(k.esc(d.description)) : '',
      k.card(
        k.kv([
          ['Category visibility', d.showCategory ? 'On' : 'Off'],
          ['Date and time visibility', d.showDateTime ? 'On' : 'Off'],
        ]),
      ),
      k.list(rows, 'No transactions in this list yet.'),
      k.arr(d.members).length
        ? k.section(
            'People with access',
            k.list(
              k.arr(d.members).map((member) =>
                k.row({
                  lead: k.avatar(member.displayName || member.username || member.email || '?', 28),
                  title: member.displayName || member.username || member.email || 'FinApp user',
                  sub: member.username ? '@' + member.username : member.email,
                  badge: member.role ? k.pill(member.role) : '',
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
  render: (d, k) =>
    k.page(
      k.header(
        'Share link',
        d.role === 'editor' ? 'Anyone with the link can edit' : 'Anyone with the link can view',
      ),
      d.url
        ? k.card(
            k.kv([
              ['Link', k.esc(d.url)],
              ['Access', d.role ? k.esc(d.role) : 'Viewer'],
              ['Expires', d.expiresAt ? k.date(d.expiresAt, 'datetime') : 'Never'],
            ]),
          )
        : k.empty(
            'Link not available',
            'Only a list owner can create or refresh a share link.',
            'link',
          ),
      k.note('Treat this URL like a key. Anyone who has it can use the access level shown above.'),
    ),
});

export const listWidgets = [directory, detail, link];
