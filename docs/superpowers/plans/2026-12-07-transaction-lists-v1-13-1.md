# Transaction Lists 1.13.1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to
> implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework Lists into a compact, permission-safe collaborative feature for the app, FinAI,
and MCP, then ship it as 1.13.1.

**Architecture:** Keep list membership, link, item, archive, and trash authorization in Convex.
Web/mobile screens call the same APIs; anonymous links expose a reduced, policy-filtered payload.
FinAI and MCP call those same server functions so neither surface can exceed a user's list role.

**Tech Stack:** Convex, Next.js, Expo Router, shared `@finapp/ui`, `@finapp/widgets`, Changesets,
TypeScript.

**Spec:** [Transaction Lists 1.13.1 product spec](../specs/2026-12-07-list-sharing-rbac.md)

## Global Constraints

- Product and component version target: **1.13.1**.
- Public viewer links open without authentication on web and mobile; private usernames require
  authentication; writes always require an authenticated transaction owner.
- Owners can add their own transactions and remove any item; editors can add/remove only their
  own transactions; viewers are read-only.
- Only the immutable list creator can remove their own creator role; no other owner can demote
  them. A user can leave owner role only when another active owner remains.
- Only list owners edit presentation/privacy settings, manage grants/links, or move a list to
  Trash. Trash and per-user removal never delete transaction records.
- Keep existing theme tokens and compact finance screen conventions. No gradients or Google
  branding/assets.
- Delegate UI implementation/audits and request independent spec and security reviews. Do not add
  or run test suites unless the user asks; run typechecks, format checks, and source-level review.
- Target 12–15 focused commits, each authored as `NeerajCodz`.

## Review Focus

- **Public-link data minimization and display settings:** category icon/name and date/time are
  absent unless enabled; account, note, and attachment details never leak.
- **Role escalation:** editors cannot add someone else's transaction, remove another person's
  transaction, change list settings, or manage links; owners cannot add someone else's transaction.
- **Creator protection and owner exit:** collaborator owners cannot remove/demote creator; any
  owner exit preserves at least one owner.
- **Link lifecycle:** expired, revoked, rotated, or trashed links fail immediately on both clients.
- **Per-user archive/remove:** collaborator actions hide only their own directory entry and never
  change the owner's list or other collaborators' view.
- **AI/MCP parity:** tools use the same authorization paths, respect MCP scopes, and avoid
  exposing list contents beyond the caller's role.

## TODO / Commit Slices

### Task 0: Plan and branch hygiene

**Files:**
- Create: this plan and `docs/superpowers/specs/2026-12-07-list-sharing-rbac.md`

- [x] Confirm PR #303 is merged and fetch latest `origin/main`.
- [x] Create `feat/list-sharing-rbac-v131` from latest `origin/main`.
- [x] Delete the old local branch `feat/transaction-lists`.
- [ ] Commit the product spec and TODO plan.

### Task 1: Role and sharing data model

**Files:** `convex/schema.ts`, `convex/lists/access.ts`, `convex/lists/migrations.ts`, generated
Convex API/types.

- [ ] Add per-user role grants (viewer/editor/owner), multiple expiring/revocable viewer/editor
  links, immutable creator identity, per-user archive/removal state, visibility settings, trash
  timestamps, and item attribution.
- [ ] Preserve existing 1.13.0 lists and grants with a migration or safe legacy fallback.
- [ ] Add shared access helpers that return the effective role without widening access.
- [ ] Commit: `feat(lists): model collaborator roles and links`.

### Task 2: Server authorization and list operations

**Files:** `convex/lists/queries.ts`, `convex/lists/mutations.ts`, `convex/lists/access.ts`.

- [ ] Add role-filtered directory, detail, Info, transaction-picker, and unauthenticated link
  queries; return only list items and fields allowed by list display policy.
- [ ] Add/update/remove list items with per-transaction ownership checks and stable ordering.
- [ ] Add per-person role changes, creator-protected owner lifecycle, public link creation,
  expiry, revoke, rotate, archive, unarchive, remove-for-me, and owner metadata/settings updates.
- [ ] Make every mutation derive actor identity from auth, never caller-supplied `addedBy`/role.
- [ ] Commit: `feat(lists): enforce role based list access`.

### Task 3: List Trash lifecycle

**Files:** `convex/trash.ts`, list mutations, web/mobile Trash screens and types.

- [ ] Extend existing Trash to restore or purge a list without deleting transactions.
- [ ] Ensure trashed lists invalidate links/grants at once and restore follows the documented
  retention behavior.
- [ ] Commit: `feat(lists): move deleted lists to trash`.

### Task 4: Compact web directory/detail UX

**Files:** `apps/web/components/finance/lists/*`, `apps/web/app/(finance)/lists/*`, finance
styles.

- [ ] Replace the oversized all-in-one detail layout with a compact list header, Share, Info,
  Edit/settings and More actions; show transactions with search, filters, and sort controls.
- [ ] Add the Drive-style sharing dialog with per-person role dropdowns, link role/expiry, copy,
  refresh and revoke; use existing components/tokens, compact spacing, and no gradients.
- [ ] Add Info dialog for effective role and owner-controlled category/date display flags.
- [ ] Add archive, restore, and per-user remove actions; show shared badge on list icon.
- [ ] Commit: `feat(web): redesign transaction list sharing and detail`.

### Task 5: Compact mobile directory/detail UX

**Files:** `apps/mobile/components/lists/*`, `apps/mobile/app/lists/*`, `apps/mobile/app/shared-list/*`.

- [ ] Match web list detail, search/filter/sort, Share/Info/Edit actions and per-person role rows.
- [ ] Add archive screen and list action menu; render public view links without auth and require
  auth only for edit operations.
- [ ] Commit: `feat(mobile): add compact list collaboration screens`.

### Task 6: Home and navigation

**Files:** `packages/ui/src/home/{web,native}/*`, web finance shell, mobile routes/navigation.

- [ ] Replace the Home Groups quick action with Lists and remove the extra large Home Lists panel.
- [ ] Keep list icon badges compact and provide directory/archive routes from platform navigation.
- [ ] Commit: `feat(home): replace groups shortcut with lists`.

### Task 7: MCP tools and widgets

**Files:** `convex/mcp.ts`, `packages/mcp/src/tools/lists.ts`, `packages/mcp/src/tools/index.ts`,
`packages/widgets/src/widgets/lists.ts`, widget registry/types/styles, `docs/mcp-coverage.md`.

- [ ] Add list browse/search/get/create/update/item/share/link/archive/trash tools using the same
  Convex permission checks and existing read/write scopes.
- [ ] Add compact list and link widgets and register tool-to-widget mappings.
- [ ] Document tool coverage and inputs/outputs.
- [ ] Commit: `feat(mcp): expose lists with sharing widgets`.

### Task 8: FinAI tools and confirmed actions

**Files:** `convex/ai/assistantTools.ts`, new `convex/ai/listTools.ts`,
`convex/ai/manageTools.ts`, `convex/ai/manageActions.ts`, `convex/ai/validators.ts`, prompts.

- [ ] Add list discovery/search/view and create/edit/share/link/role/archive/trash tools.
- [ ] Route writes through the existing confirmation/action pipeline; enforce actor roles again
  inside the final mutation.
- [ ] Commit: `feat(finai): manage lists through confirmed actions`.

### Task 9: Home lists and directory indicators

**Files:** existing home/list directory screens, styles, notification routes as needed.

- [ ] Show shared badge at the lower corner of the icon, differentiate archived lists, and keep
  owner/shared metadata compact.
- [ ] Commit: `feat(lists): surface shared and archived status`.

### Task 10: Versioning and user documentation

**Files:** `.changeset/*`, `version.json`, generated versions/changelogs, docs guide.

- [ ] Patch product/web/mobile/UI/backend to 1.13.1 and bump mobile build/schema compatibility
  per the repository's scripts.
- [ ] Update Lists and MCP/FinAI docs.
- [ ] Commit: `chore(release): version list collaboration as 1.13.1`.

### Task 11: Independent review and final PR

- [ ] Request separate web/mobile UX, RBAC/privacy, MCP/FinAI, and whole-branch reviews.
- [ ] Fix critical and important findings in focused commits; check formatting, web/mobile
  typechecks, version consistency, and `git diff --check`.
- [ ] Push the feature branch and open a PR against `main`.
