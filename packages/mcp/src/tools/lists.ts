import { api } from '../../../../convex/_generated/api';
import type { ConvexHttpClient } from 'convex/browser';
import { z } from 'zod';
import { confirm, defineTool, docId, id, limit, timestamp, type ToolFactory } from '../toolkit';

const role = z.enum(['viewer', 'editor', 'owner']);
const linkRole = z.enum(['viewer', 'editor']);

function shareUrl(token: string) {
  const path = `/list/shared/${encodeURIComponent(token)}`;
  const base = process.env.MCP_ISSUER_URL?.trim();
  try {
    return base ? new URL(path, base).toString() : path;
  } catch {
    return path;
  }
}

/** Owner queries include bearer tokens so the first-party UI can copy them.
 * MCP read results must never disclose those tokens as fields. The explicit
 * create/rotate actions below return a URL because the owner asked for a link.
 */
function redactListSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactListSecrets);
  if (!value || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  const safe = Object.fromEntries(
    Object.entries(object)
      .filter(([key]) => key !== 'token' && key !== 'publicToken')
      .map(([key, item]) => [key, redactListSecrets(item)]),
  );
  if ('publicToken' in object) safe.hasLegacyLink = Boolean(object.publicToken);
  return safe;
}

export const listTools: ToolFactory = (client) => [
  defineTool({
    name: 'finapp.finance.lists.list',
    title: 'List transaction lists',
    description:
      'Browse active lists you own or can access by username, email or a signed-in link visit. Each entry includes your role and transaction count. Search the returned items by name or description.',
    scope: 'finapp:read',
    widget: 'lists.directory',
    input: { search: z.string().max(120).optional(), limit },
    run: async (args) => {
      const result = await client.query(api.lists.queries.mine, {});
      const term = args.search?.trim().toLowerCase();
      const items = term
        ? result.filter((item) =>
            `${item.name} ${item.description ?? ''}`.toLowerCase().includes(term),
          )
        : result;
      return { items: items.slice(0, args.limit), isDone: true };
    },
    summarize: (data) => {
      const items = (data as { items?: unknown[] } | null)?.items;
      return `${Array.isArray(items) ? items.length : 0} list(s) on this page.`;
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.search',
    title: 'Search transaction lists',
    description:
      'Find lists by name or description in your active Lists directory. Search only considers lists you can access.',
    scope: 'finapp:read',
    widget: 'lists.directory',
    input: { query: z.string().min(1).max(120), limit },
    run: async (args) => {
      const query = args.query.trim().toLowerCase();
      const items = await client.query(api.lists.queries.mine, {});
      return {
        query: args.query,
        items: items
          .filter((item) => `${item.name} ${item.description ?? ''}`.toLowerCase().includes(query))
          .slice(0, args.limit),
        isDone: true,
      };
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.archived',
    title: 'List archived transaction lists',
    description:
      'Browse lists you archived personally. Restore a list with finapp.finance.lists.unarchive.',
    scope: 'finapp:read',
    widget: 'lists.directory',
    input: { limit },
    run: async (args) => ({
      items: (await client.query(api.lists.queries.archived, {})).slice(0, args.limit),
      isDone: true,
    }),
  }),
  defineTool({
    name: 'finapp.finance.lists.get',
    title: 'Get transaction list',
    description:
      'Read a list that you can access by id, or read a public viewer link by token. Public viewer links open without sign-in in the app and website; editing through an editor link requires a signed-in user. Shared transaction results include only fields allowed by the owner’s display settings.',
    scope: 'finapp:read',
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list').optional(),
      linkToken: z.string().min(1).max(128).optional().describe('Bearer token from a list link.'),
    },
    run: async (args) => {
      if (args.linkToken) {
        return args.listId
          ? redactListSecrets(
              await client.query(api.lists.queries.get, {
                listId: id<'transactionLists'>(args.listId),
                linkToken: args.linkToken,
              }),
            )
          : client.query(api.lists.queries.getPublic, { token: args.linkToken });
      }
      if (!args.listId) throw new Error('LIST_ID_OR_LINK_TOKEN_REQUIRED');
      return redactListSecrets(
        await client.query(api.lists.queries.get, {
          listId: id<'transactionLists'>(args.listId),
        }),
      );
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.create',
    title: 'Create transaction list',
    description:
      'Create a private transaction list from your own transaction ids. Add only transactions you own; share the list after it is created.',
    scope: 'finapp:write:finance',
    widget: 'lists.detail',
    input: {
      name: z.string().min(1).max(80),
      description: z.string().max(240).optional(),
      icon: z.string().max(96).optional(),
      color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
      transactionIds: z.array(docId('Your transaction')).max(300).default([]),
    },
    run: async (args) => {
      const listId = await client.mutation(api.lists.mutations.create, {
        ...args,
        transactionIds: args.transactionIds,
      });
      return redactListSecrets(
        await client.query(api.lists.queries.get, {
          listId: id<'transactionLists'>(String(listId)),
        }),
      );
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.update',
    title: 'Update transaction list settings',
    description:
      'Change list name, description, filled icon, icon color, or owner-only category/date visibility. Only the list owner may change settings. Do not include transactionIds unless the user explicitly wants to replace the list contents.',
    scope: 'finapp:write:finance',
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list'),
      name: z.string().min(1).max(80),
      description: z.string().max(240).optional(),
      icon: z.string().max(96).optional(),
      color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .optional(),
      showCategory: z.boolean().optional().describe('Show only category icon and name to viewers.'),
      showDateTime: z.boolean().optional().describe('Show transaction date and time to viewers.'),
      transactionIds: z.array(docId('Transaction or current list-item id')).max(300).optional(),
    },
    run: async (args) => {
      const listId = id<'transactionLists'>(args.listId);
      await client.mutation(api.lists.mutations.update, {
        ...args,
        listId,
      });
      return redactListSecrets(await client.query(api.lists.queries.get, { listId }));
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.items.add',
    title: 'Add transactions to a list',
    description:
      'Add your own transaction ids to a list you can edit. Owners and editors may add only their own transactions. A signed-in editor-link holder may provide linkToken.',
    scope: 'finapp:write:finance',
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list'),
      transactionIds: z.array(docId('Your transaction')).min(1).max(300),
      linkToken: z.string().max(128).optional(),
    },
    run: async (args) => {
      const listId = id<'transactionLists'>(args.listId);
      await client.mutation(api.lists.mutations.addItems, {
        listId,
        transactionIds: args.transactionIds,
        linkToken: args.linkToken,
      });
      return redactListSecrets(
        await client.query(api.lists.queries.get, { listId, linkToken: args.linkToken }),
      );
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.items.remove',
    title: 'Remove a transaction from a list',
    description:
      'Remove a list-item relation without deleting the transaction. Owners may remove any list item; editors may remove only items whose transaction they own. This change cannot be undone from the list.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list'),
      itemId: docId('List item'),
      confirm: confirm('remove this transaction from the list'),
      linkToken: z.string().max(128).optional(),
    },
    run: async (args) => {
      const listId = id<'transactionLists'>(args.listId);
      await client.mutation(api.lists.mutations.removeItem, {
        listId,
        itemId: id<'transactionListItems'>(args.itemId),
        linkToken: args.linkToken,
      });
      return redactListSecrets(
        await client.query(api.lists.queries.get, { listId, linkToken: args.linkToken }),
      );
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.people.set',
    title: 'Share a list with a person',
    description:
      'Grant a registered username or email viewer, editor, or owner access. Only a list owner may change access. Editors can add/remove their own transactions; owners can remove any transaction and manage the list. Notifications are optional.',
    scope: 'finapp:write:finance',
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list'),
      recipient: z
        .string()
        .min(1)
        .max(254)
        .describe('FinApp username (optionally with @) or email.'),
      role,
      notify: z.boolean().default(false).describe('Send an in-app notification to the person.'),
    },
    run: async (args) => {
      const listId = id<'transactionLists'>(args.listId);
      await client.mutation(api.lists.mutations.setMember, {
        listId,
        recipient: args.recipient,
        role: args.role,
        notify: args.notify,
      });
      return redactListSecrets(await client.query(api.lists.queries.get, { listId }));
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.people.remove',
    title: 'Remove a person from a list',
    description: 'Revoke a named collaborator grant. Only a list owner may remove a person.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.detail',
    input: {
      listId: docId('Transaction list'),
      recipient: z.string().min(1).max(254),
      confirm: confirm('remove this person from the list'),
    },
    run: async (args) => {
      const listId = id<'transactionLists'>(args.listId);
      await client.mutation(api.lists.mutations.removeMember, {
        listId,
        recipient: args.recipient,
      });
      return redactListSecrets(await client.query(api.lists.queries.get, { listId }));
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.leave',
    title: 'Leave a shared list',
    description:
      'Leave a named viewer/editor/owner role. Owners can leave only if another owner remains; list creator protection is enforced by FinApp.',
    scope: 'finapp:write:finance',
    destructive: true,
    input: {
      listId: docId('Transaction list'),
      confirm: confirm('leave this list'),
    },
    run: (args) =>
      client.mutation(api.lists.mutations.leave, { listId: id<'transactionLists'>(args.listId) }),
  }),
  defineTool({
    name: 'finapp.finance.lists.links.create',
    title: 'Create a list sharing link',
    description:
      'Create a bearer link with viewer or editor access and optional expiry. The raw bearer token is returned only to this list owner; editor writes still require a signed-in user and their own transactions.',
    scope: 'finapp:write:finance',
    widget: 'lists.link',
    input: {
      listId: docId('Transaction list'),
      role: linkRole,
      expiresAt: timestamp.optional().describe('Optional expiry timestamp in epoch milliseconds.'),
    },
    run: async (args) => {
      const link = await client.mutation(api.lists.mutations.createLink, {
        listId: id<'transactionLists'>(args.listId),
        role: args.role,
        expiresAt: args.expiresAt,
      });
      return {
        linkId: link.linkId,
        url: shareUrl(link.token),
        role: link.role,
        expiresAt: link.expiresAt,
      };
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.links.rotate',
    title: 'Refresh a list sharing link',
    description:
      'Revoke an existing bearer link and create a fresh link with the selected role and expiry. Anyone using the old link loses access immediately.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.link',
    input: {
      listId: docId('Transaction list'),
      linkId: docId('Sharing link'),
      role: linkRole,
      expiresAt: timestamp.optional(),
      confirm: confirm('refresh this sharing link'),
    },
    run: async (args) => {
      const link = await client.mutation(api.lists.mutations.rotateLink, {
        listId: id<'transactionLists'>(args.listId),
        linkId: id<'transactionListLinks'>(args.linkId),
        role: args.role,
        expiresAt: args.expiresAt,
      });
      return {
        linkId: link.linkId,
        url: shareUrl(link.token),
        role: link.role,
        expiresAt: link.expiresAt,
      };
    },
  }),
  defineTool({
    name: 'finapp.finance.lists.links.revoke',
    title: 'Revoke a list sharing link',
    description: 'Revoke a bearer link immediately. Only a list owner may revoke links.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.link',
    input: {
      listId: docId('Transaction list'),
      linkId: docId('Sharing link'),
      confirm: confirm('revoke this sharing link'),
    },
    run: (args) =>
      client.mutation(api.lists.mutations.revokeLink, {
        listId: id<'transactionLists'>(args.listId),
        linkId: id<'transactionListLinks'>(args.linkId),
      }),
  }),
  defineTool({
    name: 'finapp.finance.lists.links.revoke_legacy',
    title: 'Revoke the legacy list sharing link',
    description:
      'Revoke a view-only publicToken link created by an older FinApp version. This clears the old link token immediately. Only a list owner can revoke it.',
    scope: 'finapp:write:finance',
    destructive: true,
    input: {
      listId: docId('Transaction list'),
      confirm: confirm('revoke the old public sharing link'),
    },
    run: (args) =>
      client.mutation(api.lists.mutations.revokeLegacyLink, {
        listId: id<'transactionLists'>(args.listId),
      }),
  }),
  defineTool({
    name: 'finapp.finance.lists.archive',
    title: 'Archive a list for me',
    description:
      'Hide a shared list from your active directory without changing anyone else’s access. List owners keep owned lists in Trash instead.',
    scope: 'finapp:write:finance',
    widget: 'lists.directory',
    input: { listId: docId('Transaction list') },
    run: (args) =>
      client.mutation(api.lists.lifecycle.archive, { listId: id<'transactionLists'>(args.listId) }),
  }),
  defineTool({
    name: 'finapp.finance.lists.unarchive',
    title: 'Restore a list from my archive',
    description: 'Return an archived list to your active directory, if you still have access.',
    scope: 'finapp:write:finance',
    widget: 'lists.directory',
    input: { listId: docId('Transaction list') },
    run: (args) =>
      client.mutation(api.lists.lifecycle.unarchive, {
        listId: id<'transactionLists'>(args.listId),
      }),
  }),
  defineTool({
    name: 'finapp.finance.lists.remove_for_me',
    title: 'Remove a shared list from my directory',
    description:
      'Hide and leave your direct access to a shared list. This does not affect another user’s list or a bearer link you hold separately.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.directory',
    input: {
      listId: docId('Transaction list'),
      confirm: confirm('remove this list from your directory'),
    },
    run: (args) =>
      client.mutation(api.lists.lifecycle.removeForMe, {
        listId: id<'transactionLists'>(args.listId),
      }),
  }),
  defineTool({
    name: 'finapp.finance.lists.trash',
    title: 'Move a list to Trash',
    description:
      'Move a list you own to Trash. This revokes list links, preserves named grants for restore, and never deletes underlying transactions.',
    scope: 'finapp:write:finance',
    destructive: true,
    widget: 'lists.directory',
    input: { listId: docId('Transaction list'), confirm: confirm('move this list to Trash') },
    run: (args) =>
      client.mutation(api.lists.mutations.remove, { listId: id<'transactionLists'>(args.listId) }),
  }),
  defineTool({
    name: 'finapp.finance.lists.trash.restore',
    title: 'Restore a list from Trash',
    description:
      'Restore a list from Trash. Old bearer links stay revoked; named grants remain in place.',
    scope: 'finapp:write:finance',
    widget: 'lists.directory',
    input: { listId: docId('Transaction list') },
    run: (args) => client.mutation(api.trash.restore, { kind: 'list', id: args.listId }),
  }),
  defineTool({
    name: 'finapp.finance.lists.trash.purge',
    title: 'Permanently delete a list from Trash',
    description:
      'Permanently remove a trashed list and its access/item relations, never its underlying transactions.',
    scope: 'finapp:write:finance',
    destructive: true,
    input: {
      listId: docId('Transaction list'),
      confirm: confirm('permanently delete this list from Trash'),
    },
    run: (args) => client.mutation(api.trash.purge, { kind: 'list', id: args.listId }),
  }),
];
