# Transaction Lists 1.13.1 — Product Spec

## Purpose

Make Lists a compact, collaborative way to collect transactions with explicit privacy and
role-based access across web, mobile, FinAI, and MCP.

## Behavior

- A list has an immutable creator identity, one or more active owners, editors, and viewers.
- A creator is the super-owner: other owners cannot demote or remove the creator. The creator
  may leave only if another owner remains. Any owner may leave if another owner remains.
- Owners may change list settings and sharing, add their own transactions, and remove any list
  item. They may not add another person's transaction.
- Editors may add their own transactions and remove only transactions they own. They cannot
  change list settings or sharing. Viewers can only view.
- People-based access requires sign-in and is configured per username/email with a role; the
  owner may choose whether to send an in-app notification when granting access.
- Link access supports view or edit, optional expiry, multiple active links, revocation, and
  rotation. A public view link works without sign-in on web and mobile. Link editors must sign in
  before adding/removing their own transactions.
- The canonical public link path is `/list/shared/[token]`; the plural
  `/lists/shared/[token]` alias and legacy `/shared-list/[token]` path remain supported.
- Shared transaction payloads have an explicit allowlist: title, type, amount, and currency;
  category icon/name and date/time are returned only when their owner-only toggles are enabled.
  Never include account IDs/names, notes, attachments, merchant fields, transaction IDs, or
  category IDs in shared views. Authenticated owners/editors receive only the list-item ID needed
  for permitted item removal.
- List display settings are owner-only. A category shown to collaborators is limited to its icon
  and name; a date/time is included only when its visibility toggle is enabled. Collaborators can
  inspect these settings in an Info dialog.
- List detail screens are compact, with search, filters, sorting, a top-right Share action, an
  Info action, and separate edit/settings controls. Sharing uses a familiar Drive-style dialog:
  add people, choose a role per person, review current access, configure link role/expiry, copy,
  rotate, or revoke links. Do not use Google logos/assets or gradients.
- UX reference: [Google Drive sharing and access controls](https://support.google.com/drive/answer/7166529)
  for the interaction pattern of named people rows, role selectors, general link access, and
  expiration. FinApp keeps its own layout, copy, theme, and permission semantics.
- Collaborators can archive a list or remove it from their own directory without affecting other
  users. Archive has a dedicated screen. Owners can move their list to Trash; restore is possible
  through the existing Trash flow. Deleting a list never deletes its transactions.
- Archive is per-user and does not revoke a grant or link; the collaborator can still use a valid
  direct link and can unarchive from the Archive screen. “Remove for me” hides and denies the
  caller’s direct membership route; a separately held valid bearer link still works.
- If a logged-in user opens an active link, the app records a personal directory entry. Expired,
  revoked, trashed, or invalid links do not create a usable entry.
- The list icon has a small shared-access badge when applicable. Its tile uses the current theme's
  neutral surface while the filled Phosphor glyph uses the selected icon color.
- Home quick actions replace Groups with Lists. Web sidebar and mobile navigation continue to
  expose the Lists directory.
- MCP and FinAI can list, search, view, create, edit, share, manage links, archive, and trash lists
  within the same server-enforced permissions. FinAI writes use its existing user-confirmation
  action flow. MCP list tools have matching list widgets.
- Product, web, mobile, UI, and backend versions target 1.13.1; bump mobile build numbers and
  schema version according to repository rules.

## Authorization and data rulings

- **Role precedence:** direct membership and a presented active link are evaluated together;
  the strongest valid access applies. A link can grant viewer/editor only, never owner. The
  server derives the actor from auth and the transaction owner from the transaction record.
- **Transaction writes versus list administration:** editors may only add a transaction they
  own or remove an item whose transaction they own. Owners may add only their own transactions,
  may remove any list item, and may administer list settings and access. A link editor must be
  signed in; an anonymous editor link is a read-only public page until sign-in.
- **Creator and owners:** the creator identity is immutable and cannot be demoted or removed by
  another owner. The creator may leave only if another owner remains; leaving transfers the
  primary owner/trash anchor to a remaining owner. Every owner leave/demotion/removal is checked
  atomically and leaves at least one owner.
- **Legacy migration:** an existing 1.13.0 list's `ownerId` becomes its creator/primary owner;
  existing person grants default to viewer; existing item attribution falls back to transaction
  ownership. Existing public tokens stay view-only until the owner revokes them; new links have
  explicit roles/expiry/revocation. Keep the old shared-link route as a redirect/alias.
- **Link lifecycle:** token, expiry, revocation, and list Trash are checked server-side on every
  read/write. Rotating/revoking a link invalidates it immediately. Restoring a trashed list does
  not revive old bearer links; the owner must create a new one. Named grants are restored with the
  list.
- **Trash ownership:** any active owner may move a list to Trash; it appears for the current
  primary owner and the owner who trashed it. Any active owner can restore; permanent purge removes
  only the list and its relation/access rows. Transactions remain in their owners' records/Trash.
- **MCP scopes:** list/detail/search reads use `finapp:read`; list metadata/item/archive/trash
  writes use `finapp:write:finance`; member roles and link management also use
  `finapp:write:finance`. Existing authorization and each tool's per-list role check still apply.
- **FinAI scope:** add a Transaction lists data-scope toggle, enabled by default. All list read
  tools are explicitly assigned to it; writes require both that data scope and `allowActions`,
  then run through the existing confirmed action pipeline. Never put bearer tokens in model steps
  or logs; show created links only in an owner-only result card.

## Decisions

- “Anyone can edit” links still require an authenticated account for writes. Anonymous visitors
  may open and view them; the server attributes every added transaction to the signed-in user and
  validates ownership on every edit.
- Link roles are limited to viewer/editor. Only named users may be owners.
- Link expiration is enforced by the server for every read and write, even if a cached URL or
  client screen remains open.
- List Trash is recoverable, preserves named grants for restore, and revokes all bearer links.
  Its purge flow affects list relations only, never transaction records.
