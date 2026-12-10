/** FinAI's private transaction-list tools. Reads use permission-filtered public queries; every
 * write is a confirmation card and the final action calls the same role-checked mutation as the
 * app. Link tokens are never returned from a tool. */
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { FinView } from './a2ui';
import { formatMinor, shortDate } from './present';
import { date, oneOf, requiredStr, s, str, strList, ToolArgError } from './toolArgs';
import { propose, type FinaiTool, type FinaiToolCtx } from './toolContext';

const itemLimit = 50;
const memberRoles = ['viewer', 'editor', 'owner'] as const;
const linkRoles = ['viewer', 'editor'] as const;
export const LIST_TRASH_KINDS = ['list'] as const;

type ListId = Id<'transactionLists'>;
type ItemRow = {
  id: string;
  title: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  canRemove: boolean;
  occurredAt?: number;
  categoryName?: string;
  categoryIcon?: string;
};

const displayAmount = (item: ItemRow) =>
  `${item.type === 'expense' ? '−' : item.type === 'income' || item.type === 'refund' ? '+' : ''}${formatMinor(item.amountMinor, item.currency)}`;

function listItemView(item: ItemRow, timeZone: string) {
  const meta = [
    item.categoryName,
    item.occurredAt === undefined ? undefined : shortDate(item.occurredAt, timeZone),
  ].filter(Boolean);
  return {
    id: item.id,
    title: item.title,
    ...(meta.length ? { subtitle: meta.join(' · ') } : {}),
    amount: displayAmount(item),
  };
}

async function getList(ctx: FinaiToolCtx, listIdValue: string) {
  const listId = listIdValue as ListId;
  const list = await ctx.run.runQuery(api.lists.queries.get, { listId });
  if (!list) throw new ToolArgError('LIST_NOT_FOUND_OR_ACCESS_DENIED');
  return list;
}

async function requireOwner(ctx: FinaiToolCtx, listIdValue: string) {
  const list = await getList(ctx, listIdValue);
  if (list.role !== 'owner') throw new ToolArgError('INSUFFICIENT_PERMISSION');
  return list;
}

function proposal(
  ctx: FinaiToolCtx,
  kind: Parameters<typeof propose>[1]['kind'],
  title: string,
  payload: Record<string, unknown>,
  lines: { label: string; value: string }[],
) {
  return propose(ctx, { kind, title, payload, lines });
}

export const listTools: FinaiTool[] = [
  {
    name: 'list_transaction_lists',
    description: 'List the transaction lists you can access, with each list role and item count.',
    parameters: s.object({}),
    progress: { stage: 'searching', label: 'Reading your lists…' },
    run: async (ctx) => {
      const lists = await ctx.run.runQuery(api.lists.queries.mine, {});
      return {
        data: {
          items: lists.map((list) => ({
            id: list.id,
            name: list.name,
            description: list.description,
            role: list.role,
            transactionCount: list.transactionCount,
            updatedAt: list.updatedAt,
            shared: list.access === 'shared',
          })),
        },
      };
    },
  },
  {
    name: 'search_transaction_lists',
    description: 'Search your accessible transaction lists by list name or description.',
    parameters: s.object({ query: s.string('Words to match in list names or descriptions.') }),
    progress: { stage: 'searching', label: 'Searching your lists…' },
    run: async (ctx, args) => {
      const search = str(args, 'query', 120)?.toLocaleLowerCase();
      const lists = await ctx.run.runQuery(api.lists.queries.mine, {});
      const rows = search
        ? lists.filter((list) =>
            `${list.name} ${list.description ?? ''}`.toLocaleLowerCase().includes(search),
          )
        : lists;
      return {
        data: {
          items: rows.slice(0, itemLimit).map((list) => ({
            id: list.id,
            name: list.name,
            description: list.description,
            role: list.role,
            transactionCount: list.transactionCount,
            shared: list.access === 'shared',
          })),
        },
      };
    },
  },
  {
    name: 'list_archived_transaction_lists',
    description: 'List transaction lists you personally archived.',
    parameters: s.object({}),
    progress: { stage: 'searching', label: 'Checking your archive…' },
    run: async (ctx) => {
      const lists = await ctx.run.runQuery(api.lists.queries.archived, {});
      return {
        data: {
          items: lists.map((list) => ({
            id: list.id,
            name: list.name,
            role: list.role,
            transactionCount: list.transactionCount,
          })),
        },
      };
    },
  },
  {
    name: 'view_transaction_list',
    description:
      'View a list and its safe, permission-filtered transaction summaries. Never return link tokens from this tool.',
    parameters: s.object(
      {
        listId: s.string('List id from list_transaction_lists or search_transaction_lists.'),
      },
      ['listId'],
    ),
    progress: { stage: 'searching', label: 'Opening the list…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await ctx.run.runQuery(api.lists.queries.get, { listId: listId as ListId });
      if (!list) throw new ToolArgError('LIST_NOT_FOUND_OR_ACCESS_DENIED');
      const items = list.items as ItemRow[];
      const views: FinView[] = [
        {
          kind: 'transactions',
          title: list.name,
          items: items.slice(0, 8).map((item) => listItemView(item, ctx.timeZone)),
          emptyText: 'This list has no available transactions.',
        },
      ];
      // The query returns owner-only sharing details. Remove all bearer tokens before the model
      // sees the tool result; only the private owner action card may receive a live URL.
      const {
        publicToken: _legacyToken,
        links: privateLinks,
        ...safeList
      } = list as typeof list & {
        publicToken?: string;
        links?: {
          token: string;
          id: string;
          role: string;
          expiresAt?: number;
          revokedAt?: number;
        }[];
      };
      return {
        data: {
          ...safeList,
          items: items.slice(0, itemLimit).map((item) => ({
            ...item,
            amount: displayAmount(item),
            amountMinor: item.amountMinor.toString(),
          })),
          ...(privateLinks
            ? {
                links: privateLinks.map(({ token: _token, ...link }) => link),
              }
            : {}),
        },
        views,
      };
    },
  },
  {
    name: 'list_transactions_for_list',
    description: 'Read the transactions in one list using its current privacy settings.',
    parameters: s.object(
      {
        listId: s.string('List id from list_transaction_lists or search_transaction_lists.'),
        search: s.string('Optional title/category search within the returned list items.'),
      },
      ['listId'],
    ),
    progress: { stage: 'searching', label: 'Reading list transactions…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await ctx.run.runQuery(api.lists.queries.get, { listId: listId as ListId });
      if (!list) throw new ToolArgError('LIST_NOT_FOUND_OR_ACCESS_DENIED');
      const search = str(args, 'search', 120)?.toLocaleLowerCase();
      const items = (list.items as ItemRow[]).filter(
        (item) =>
          !search ||
          `${item.title} ${item.categoryName ?? ''}`.toLocaleLowerCase().includes(search),
      );
      return {
        data: {
          listId: list.id,
          listName: list.name,
          role: list.role,
          showCategory: list.showCategory,
          showDateTime: list.showDateTime,
          items: items.slice(0, itemLimit).map((item) => ({
            ...item,
            amount: displayAmount(item),
            amountMinor: item.amountMinor.toString(),
          })),
        },
      };
    },
  },
  {
    name: 'list_transaction_lists_in_trash',
    description: 'List transaction lists in your Trash and when each will be purged.',
    parameters: s.object({ cursor: s.string('Optional continuation cursor from the prior page.') }),
    progress: { stage: 'searching', label: 'Checking list Trash…' },
    run: async (ctx, args) => {
      const result = await ctx.run.runQuery(api.trash.listPage, {
        kind: LIST_TRASH_KINDS[0],
        cursor: str(args, 'cursor', 20_000),
      });
      return {
        data: {
          retentionDays: result.retentionDays,
          items: result.items.map((item) => ({
            id: item.id,
            name: item.title,
            subtitle: item.subtitle,
            deletedAt: item.deletedAt,
            purgeAt: item.purgeAt,
          })),
          nextCursor: result.cursor,
        },
      };
    },
  },
];

export const listManageTools: FinaiTool[] = [
  {
    name: 'propose_list_create',
    description:
      'Prepare a new transaction list. The list and chosen transactions are saved only after confirmation.',
    parameters: s.object(
      {
        name: s.string('A short list name.'),
        description: s.string('Optional short list description.'),
        icon: s.string('Optional Phosphor icon key such as phosphor:ListBullets.'),
        color: s.string('Optional six-digit hex color for the icon.'),
        transactionIds: s.ids('Optional ids of the user’s own transactions to add.'),
      },
      ['name'],
    ),
    progress: { stage: 'working', label: 'Preparing your list…' },
    run: async (ctx, args) => {
      const name = requiredStr(args, 'name', 80);
      const transactionIds = strList(args, 'transactionIds', itemLimit);
      return proposal(
        ctx,
        'list.create',
        `Create list “${name}”`,
        {
          name,
          description: str(args, 'description', 240),
          icon: str(args, 'icon', 90),
          color: str(args, 'color', 7),
          transactionIds,
        },
        [
          { label: 'List', value: name },
          { label: 'Transactions', value: String(transactionIds.length) },
        ],
      );
    },
  },
  {
    name: 'propose_list_update',
    description:
      'Prepare owner-only list settings changes, including optional category and date visibility.',
    parameters: s.object(
      {
        listId: s.string('List id to edit.'),
        name: s.string('New list name, if changing it.'),
        description: s.string('New description, if changing it.'),
        icon: s.string('New Phosphor icon key, if changing it.'),
        color: s.string('New six-digit hex icon color, if changing it.'),
        showCategory: {
          type: 'BOOLEAN',
          description: 'Whether collaborators may see category icon and name.',
        },
        showDateTime: {
          type: 'BOOLEAN',
          description: 'Whether collaborators may see date and time.',
        },
      },
      ['listId'],
    ),
    progress: { stage: 'working', label: 'Preparing list settings…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const name = str(args, 'name', 80) ?? list.name;
      const description =
        typeof args.description === 'string'
          ? args.description.trim().slice(0, 240) || undefined
          : list.description;
      const icon = str(args, 'icon', 90) ?? list.icon;
      const color = str(args, 'color', 7) ?? list.color;
      const showCategory =
        typeof args.showCategory === 'boolean' ? args.showCategory : list.showCategory;
      const showDateTime =
        typeof args.showDateTime === 'boolean' ? args.showDateTime : list.showDateTime;
      return proposal(
        ctx,
        'list.update',
        `Update “${list.name}”`,
        {
          listId,
          name,
          description,
          icon,
          color,
          showCategory,
          showDateTime,
        },
        [
          { label: 'Name', value: name },
          { label: 'Show category', value: showCategory ? 'On' : 'Off' },
          { label: 'Show date and time', value: showDateTime ? 'On' : 'Off' },
        ],
      );
    },
  },
  {
    name: 'propose_list_add_transactions',
    description:
      'Prepare adding your own transactions to a list. The server checks each transaction owner.',
    parameters: s.object(
      {
        listId: s.string('List id.'),
        transactionIds: s.ids('Ids from your own transaction search results.'),
      },
      ['listId', 'transactionIds'],
    ),
    progress: { stage: 'working', label: 'Preparing transaction additions…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await getList(ctx, listId);
      if (!list.canAdd) throw new ToolArgError('INSUFFICIENT_PERMISSION');
      const transactionIds = strList(args, 'transactionIds', itemLimit);
      if (!transactionIds.length) throw new ToolArgError('MISSING_TRANSACTION_IDS');
      return proposal(
        ctx,
        'list.addItems',
        `Add transactions to “${list.name}”`,
        {
          listId,
          transactionIds,
        },
        [{ label: 'Transactions', value: String(transactionIds.length) }],
      );
    },
  },
  {
    name: 'propose_list_remove_transaction',
    description:
      'Prepare removing one list item. Owners can remove any item; editors only their own.',
    parameters: s.object(
      {
        listId: s.string('List id.'),
        itemId: s.string('List-item id from view_transaction_list.'),
      },
      ['listId', 'itemId'],
    ),
    progress: { stage: 'working', label: 'Preparing item removal…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const itemId = requiredStr(args, 'itemId', 64);
      const list = await getList(ctx, listId);
      const item = (list.items as ItemRow[]).find((row) => row.id === itemId);
      if (!item || !item.canRemove) throw new ToolArgError('INSUFFICIENT_PERMISSION');
      return proposal(
        ctx,
        'list.removeItem',
        `Remove “${item.title}” from “${list.name}”`,
        {
          listId,
          itemId,
        },
        [{ label: 'Transaction', value: item.title }],
      );
    },
  },
  {
    name: 'propose_list_share_with_user',
    description:
      'Prepare sharing a list with one username or email using viewer, editor, or owner access.',
    parameters: s.object(
      {
        listId: s.string('List id.'),
        recipient: s.string('Username, @username, or email address.'),
        role: s.enumOf('Access level for that person.', [...memberRoles]),
        notify: { type: 'BOOLEAN', description: 'Send an in-app notification after sharing.' },
      },
      ['listId', 'recipient', 'role'],
    ),
    progress: { stage: 'working', label: 'Preparing list access…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const recipient = requiredStr(args, 'recipient', 254);
      const role = oneOf(args, 'role', memberRoles);
      if (!role) throw new ToolArgError('INVALID_ROLE');
      return proposal(
        ctx,
        'list.setMember',
        `Share “${list.name}” with ${recipient}`,
        {
          listId,
          recipient,
          role,
          notify: args.notify === true,
        },
        [
          { label: 'Person', value: recipient },
          { label: 'Access', value: role },
          { label: 'Notification', value: args.notify === true ? 'Send' : 'Do not send' },
        ],
      );
    },
  },
  {
    name: 'propose_list_remove_member',
    description:
      'Prepare removing one named collaborator. The creator cannot be removed by another owner.',
    parameters: s.object(
      { listId: s.string('List id.'), recipient: s.string('Username or email address.') },
      ['listId', 'recipient'],
    ),
    progress: { stage: 'working', label: 'Preparing access removal…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const recipient = requiredStr(args, 'recipient', 254);
      return proposal(
        ctx,
        'list.removeMember',
        `Remove ${recipient} from “${list.name}”`,
        {
          listId,
          recipient,
        },
        [{ label: 'Person', value: recipient }],
      );
    },
  },
  {
    name: 'propose_list_create_link',
    description:
      'Prepare an anyone-with-the-link viewer or editor link with an optional expiry date. Its URL appears only in the owner’s completed action card.',
    parameters: s.object(
      {
        listId: s.string('List id.'),
        role: s.enumOf('Link access.', [...linkRoles]),
        expiresAt: s.date('Optional expiry date.'),
      },
      ['listId', 'role'],
    ),
    progress: { stage: 'working', label: 'Preparing a share link…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const role = oneOf(args, 'role', linkRoles);
      if (!role) throw new ToolArgError('INVALID_ROLE');
      const expiresAt = date(args, 'expiresAt');
      return proposal(
        ctx,
        'list.createLink',
        `Create a ${role} link for “${list.name}”`,
        {
          listId,
          role,
          expiresAt,
        },
        [
          {
            label: 'Access',
            value:
              role === 'viewer'
                ? 'Anyone with the link can view'
                : 'Anyone with the link can edit their own transactions',
          },
          { label: 'Expires', value: expiresAt ? shortDate(expiresAt, ctx.timeZone) : 'Never' },
        ],
      );
    },
  },
  {
    name: 'propose_list_rotate_link',
    description: 'Prepare replacing a share link. The previous URL is invalidated immediately.',
    parameters: s.object(
      {
        listId: s.string('List id.'),
        linkId: s.string('Link id from view_transaction_list, without its URL token.'),
        role: s.enumOf('New link access.', [...linkRoles]),
        expiresAt: s.date('Optional expiry date.'),
      },
      ['listId', 'linkId', 'role'],
    ),
    progress: { stage: 'working', label: 'Preparing link refresh…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const linkId = requiredStr(args, 'linkId', 64);
      const role = oneOf(args, 'role', linkRoles);
      if (!role) throw new ToolArgError('INVALID_ROLE');
      const expiresAt = date(args, 'expiresAt');
      return proposal(
        ctx,
        'list.rotateLink',
        `Refresh a link for “${list.name}”`,
        {
          listId,
          linkId,
          role,
          expiresAt,
        },
        [
          { label: 'Previous link', value: 'Will expire immediately' },
          { label: 'New access', value: role },
        ],
      );
    },
  },
  {
    name: 'propose_list_revoke_link',
    description: 'Prepare revoking an active share link immediately.',
    parameters: s.object(
      { listId: s.string('List id.'), linkId: s.string('Link id without its token.') },
      ['listId', 'linkId'],
    ),
    progress: { stage: 'working', label: 'Preparing link revocation…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      const linkId = requiredStr(args, 'linkId', 64);
      return proposal(
        ctx,
        'list.revokeLink',
        `Revoke a link for “${list.name}”`,
        {
          listId,
          linkId,
        },
        [{ label: 'Effect', value: 'Anyone using this link will lose access' }],
      );
    },
  },
  {
    name: 'propose_list_archive',
    description: 'Prepare archiving a collaborator list in your personal directory.',
    parameters: s.object({ listId: s.string('List id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing archive…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await getList(ctx, listId);
      if (list.role === 'owner') throw new ToolArgError('OWNER_MUST_LEAVE_LIST_TO_REMOVE');
      return proposal(ctx, 'list.archive', `Archive “${list.name}”`, { listId }, [
        { label: 'Effect', value: 'Only hidden from your list directory' },
      ]);
    },
  },
  {
    name: 'propose_list_unarchive',
    description: 'Prepare restoring an archived list to your directory.',
    parameters: s.object({ listId: s.string('List id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing restore…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await getList(ctx, listId);
      return proposal(
        ctx,
        'list.unarchive',
        `Restore “${list.name}” to your lists`,
        { listId },
        [],
      );
    },
  },
  {
    name: 'propose_list_remove_for_me',
    description:
      'Prepare removing a shared list from your directory without affecting other people.',
    parameters: s.object({ listId: s.string('List id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing list removal…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await getList(ctx, listId);
      if (list.role === 'owner') throw new ToolArgError('OWNER_MUST_LEAVE_LIST_TO_REMOVE');
      return proposal(
        ctx,
        'list.removeForMe',
        `Remove “${list.name}” from your lists`,
        { listId },
        [{ label: 'Effect', value: 'Only your direct access is removed' }],
      );
    },
  },
  {
    name: 'propose_list_leave',
    description: 'Prepare leaving an owned or shared list. Another owner must remain.',
    parameters: s.object({ listId: s.string('List id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing to leave…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await getList(ctx, listId);
      return proposal(ctx, 'list.leave', `Leave “${list.name}”`, { listId }, [
        { label: 'Effect', value: 'At least one other owner must remain' },
      ]);
    },
  },
  {
    name: 'propose_list_trash',
    description:
      'Prepare moving a list to Trash. Its transactions remain in their owners’ transaction records.',
    parameters: s.object({ listId: s.string('List id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing list Trash…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const list = await requireOwner(ctx, listId);
      return proposal(ctx, 'list.trash', `Move “${list.name}” to Trash`, { listId }, [
        { label: 'Transactions', value: 'Remain in each owner’s records' },
        { label: 'Shared links', value: 'Revoked' },
      ]);
    },
  },
  {
    name: 'propose_list_restore',
    description:
      'Prepare restoring a transaction list from Trash. Named access remains; old links stay revoked.',
    parameters: s.object({ listId: s.string('Trashed list id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing list restore…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const trashed = await ctx.run.runQuery(api.trash.list, { kind: 'list' });
      if (!trashed.items.some((item) => item.id === listId)) throw new ToolArgError('NOT_FOUND');
      return proposal(ctx, 'list.restore', 'Restore transaction list', { listId }, [
        { label: 'Old links', value: 'Stay revoked' },
      ]);
    },
  },
  {
    name: 'propose_list_purge',
    description:
      'Prepare permanently deleting a list from Trash. Transactions remain in their owners’ records.',
    parameters: s.object({ listId: s.string('Trashed list id.') }, ['listId']),
    progress: { stage: 'working', label: 'Preparing permanent deletion…' },
    run: async (ctx, args) => {
      const listId = requiredStr(args, 'listId', 64);
      const trashed = await ctx.run.runQuery(api.trash.list, { kind: 'list' });
      const item = trashed.items.find((row) => row.id === listId);
      if (!item) throw new ToolArgError('NOT_FOUND');
      return proposal(ctx, 'list.purge', `Permanently delete “${item.title}”`, { listId }, [
        { label: 'Transactions', value: 'Remain in their owners’ records' },
        { label: 'This action', value: 'Cannot be undone' },
      ]);
    },
  },
];
