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
- People-based access requires sign-in and is configured per username/email with a role.
- Link access supports view or edit, optional expiry, multiple active links, revocation, and
  rotation. A public view link works without sign-in on web and mobile. Link editors must sign in
  before making owner-scoped changes.
- List display settings are owner-only. A category shown to collaborators is limited to its icon
  and name; a date/time is included only when its visibility toggle is enabled. Collaborators can
  inspect these settings in an Info dialog.
- List detail screens are compact, with search, filters, sorting, a top-right Share action, an
  Info action, and separate edit/settings controls. Sharing uses a familiar Drive-style dialog:
  add people, choose a role per person, review current access, configure link role/expiry, copy,
  rotate, or revoke links. Do not use Google logos/assets or gradients.
- Collaborators can archive a list or remove it from their own directory without affecting other
  users. Archive has a dedicated screen. Owners can move their list to Trash; restore is possible
  through the existing Trash flow. Deleting a list never deletes its transactions.
- The list icon has a small shared-access badge when applicable. Its tile uses the current theme's
  neutral surface while the filled Phosphor glyph uses the selected icon color.
- Home quick actions replace Groups with Lists. Web sidebar and mobile navigation continue to
  expose the Lists directory.
- MCP and FinAI can list, search, view, create, edit, share, manage links, archive, and trash lists
  within the same server-enforced permissions. FinAI writes use its existing user-confirmation
  action flow. MCP list tools have matching list widgets.
- Product, web, mobile, UI, and backend versions target 1.13.1; bump mobile build numbers and
  schema version according to repository rules.

## Decisions

- “Anyone can edit” links still require an authenticated account for writes. Anonymous visitors
  may open and view them; the server attributes every added transaction to the signed-in user and
  validates ownership on every edit.
- Link roles are limited to viewer/editor. Only named users may be owners.
- Link expiration is enforced by the server for every read and write, even if a cached URL or
  client screen remains open.
- List Trash is owner-scoped and soft-deletes the list record plus its access grants/links. Its
  restore/purge flow affects list relations only, never transaction records.
