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
- Target at least 15 focused commits, each authored as `NeerajCodz`; additional security and review fixes may add slices.

## Review Focus

- **Public-link data minimization and display settings:** payload is title/type/amount/currency;
  category icon/name and date/time are absent unless enabled; account IDs/names, notes,
  attachments, merchant fields, transaction IDs, and category IDs never leak.
- **Role escalation:** editors cannot add someone else's transaction, remove another person's
  transaction, change list settings, or manage links; owners cannot add someone else's transaction.
- **Creator protection and owner exit:** collaborator owners cannot remove/demote creator; any
  owner exit preserves at least one owner.
- **Link lifecycle:** expired, revoked, rotated, or trashed links fail immediately on both clients.
- **Per-user archive/remove:** archive only hides the caller's directory entry; remove-for-me
  denies direct membership access without revoking independently-held valid links.
- **AI/MCP parity:** tools use the same authorization paths, respect MCP scopes, and avoid
  exposing list contents beyond the caller's role.

## Decision Ledger

- Ruling: Keep `ownerId` as the current primary owner/trash anchor and add immutable `creatorId` —
  this preserves existing lists while supporting voluntary creator exit — cost if wrong: legacy
  owner migration needs a corrective migration.
- Ruling: Effective access is the strongest of direct role and a presented valid link role —
  this lets one collaborator use both named and link grants without privilege escalation — cost if
  wrong: a stricter policy might require an explicit per-user cap on link edit access.
- Ruling: Public and shared transaction data uses the allowlist in the product spec; optional
  category/date fields default off — minimizing transaction privacy exposure is safer than
  preserving the previous broader projection — cost if wrong: owners may need to turn fields on.
- Ruling: Archive is personal and preserves access; Remove for me hides direct access but does not
  invalidate a bearer link the user independently has — this keeps archive reversible and avoids
  changing other users' grants — cost if wrong: a user might expect remove-for-me to revoke every
  link they know.
- Ruling: Any active owner may trash/restore; the current primary owner and trashing owner see the
  item in Trash; restore preserves named grants but revoked links stay revoked — this keeps trash
  recoverable without reviving bearer credentials — cost if wrong: Trash may be visible to more
  than one owner.
- Ruling: MCP list writes use existing finance scopes; FinAI uses a new list data scope plus
  existing action confirmation — this avoids widening OAuth scopes while exposing the requested
  capabilities — cost if wrong: connected clients may need users to reauthorize finance writes.

## TODO / Commit Slices

### Task 0: Plan and branch hygiene

**Files:**

- Create: this plan and `docs/superpowers/specs/2026-12-07-list-sharing-rbac.md`

- [x] Confirm PR #303 is merged and fetch latest `origin/main`.
- [x] Create `feat/list-sharing-rbac-v131` from latest `origin/main`.
- [x] Delete the old local branch `feat/transaction-lists`.
- [x] Delete the old merged remote branch `feat/transaction-lists`.
- [x] Commit the product spec and TODO plan.

### Task 1: Role and sharing data model

**Files:** `convex/schema.ts`, `convex/lists/access.ts`, `convex/lists/migrations.ts`, generated
Convex API/types.

- [x] Add per-user role grants (viewer/editor/owner), multiple expiring/revocable viewer/editor
      links, immutable creator identity, per-user archive/removal state, visibility settings, trash
      timestamps, and item attribution.
- [x] Preserve existing 1.13.0 lists and grants with a migration or safe legacy fallback.
- [x] Commit: `feat(lists): model collaborator roles and links`.

### Task 2: Shared authorization and safe queries

**Files:** `convex/lists/queries.ts`, `convex/lists/mutations.ts`, `convex/lists/access.ts`.

- [x] Add shared access helpers resolving `owner`, `editor`, `viewer`, or no access with a
      separate immutable creator flag; default legacy grants to viewer and enforce last-owner rules.
- [x] Add role-filtered directory, detail, Info, transaction-picker, and unauthenticated link
      queries; enforce the safe transaction payload allowlist and personal archive/removal state.
- [x] Commit: `feat(lists): add role-aware list access queries`.

### Task 3: Item and owner-only list changes

**Files:** `convex/lists/mutations.ts`, `convex/lists/access.ts`.

- [x] Add/remove list items using server-derived transaction ownership: creator/owner add only
      their transactions and may remove any; editors add/remove only their own.
- [x] Add owner-only metadata and category/date visibility settings. Editors cannot edit list
      name, settings, item order, or sharing.
- [x] Make every mutation derive actor identity from auth, never caller-supplied `addedBy`/role.
- [x] Commit: `feat(lists): enforce transaction item ownership`.

### Task 4: Named access and expiring link management

**Files:** `convex/lists/mutations.ts`, `convex/lists/queries.ts`, `convex/lists/access.ts`.

- [x] Add/update/revoke people grants by username/email with viewer/editor/owner roles.
- [x] Add multiple view/edit links with expiry, immediate revoke, and refresh/rotation; validate
      token, expiry, revoke, and trash status on every read/write.
- [x] Keep existing public tokens view-only until the owner revokes them.
- [x] Commit: `feat(lists): manage people and expiring share links`.

### Task 5: Personal archive and List Trash lifecycle

**Files:** `convex/trash.ts`, list mutations, web/mobile Trash screens and types.

- [x] Add personal archive/unarchive and remove-for-me behavior, including directory membership
      created when a signed-in viewer opens a link.
- [x] Extend existing Trash to restore or purge a list without deleting transactions; trash
      immediately revokes links and restore does not revive old bearer tokens.
- [x] Commit: `feat(lists): move deleted lists to trash`.

### Task 6: Compact web directory/detail UX

**Files:** `apps/web/components/finance/lists/*`, `apps/web/app/(finance)/lists/*`, finance
styles.

- [x] Replace the oversized all-in-one detail layout with a compact list header, Share, Info,
      Edit/settings and More actions; add directory search/sort and transaction search, filters, and
      sort controls.
- [x] Add the Drive-style sharing dialog with per-person role dropdowns, link role/expiry, copy,
      refresh and revoke; use existing components/tokens, compact spacing, and no gradients.
- [x] Add Info dialog for effective role and owner-controlled category/date display flags.
- [x] Add archive, restore, and per-user remove actions; show shared badge on list icon.
- [x] Commit: `feat(web): redesign transaction list sharing and detail`.

### Task 7: Compact mobile directory/detail UX

**Files:** `apps/mobile/components/lists/*`, `apps/mobile/app/lists/*`, `apps/mobile/app/shared-list/*`.

- [x] Match web list detail, search/filter/sort, Share/Info/Edit actions and per-person role rows.
- [x] Add archive screen and list action menu; render public view links without auth and require
      auth only for edit operations.
- [x] Commit: `feat(mobile): add compact list collaboration screens`.

### Task 8: Home and navigation

**Files:** `packages/ui/src/home/{web,native}/*`, web finance shell, mobile routes/navigation.

- [x] Replace Home's Groups shortcut with Lists and remove the redundant large Lists panel.
- [x] Add a compact shared badge at the lower corner of the list icon; expose list archive route.
- [x] Commit: `feat(home): replace groups shortcut with lists`.

### Task 9: MCP tools and widgets

**Files:** `convex/mcp.ts`, `packages/mcp/src/tools/lists.ts`, `packages/mcp/src/server.ts`,
`packages/mcp/src/mobileCatalog.ts`, `packages/widgets/src/widgets/lists.ts`, widget
registry/types/styles, `docs/mcp-coverage.md`.

- [x] Add list browse/search/get/create/update/item/share/link/archive/trash tools using the same
      Convex permission checks. Use `finapp:read` for reads and `finapp:write:finance` for writes;
      preserve explicit confirmation for destructive tools.
- [x] Add compact list and link widgets and register tool-to-widget mappings.
- [x] Document tool coverage and inputs/outputs.
- [x] Commit: `feat(mcp): expose lists with sharing widgets`.

### Task 10: FinAI tools and confirmed actions

**Files:** `convex/ai/assistantTools.ts`, new `convex/ai/listTools.ts`,
`convex/ai/manageTools.ts`, `convex/ai/manageActions.ts`, `convex/ai/validators.ts`, prompts.

- [x] Add a Transaction lists data-scope toggle and explicitly map every list read tool to it.
- [x] Add list discovery/search/view and create/edit/share/link/role/archive/trash tools.
- [x] Require both the data-scope and `allowActions` for writes; route them through existing
      confirmation/action pipeline and enforce actor roles again inside the final mutation.
- [x] Surface a created bearer URL only to the list owner in an action result card; keep it out of
      model steps and logs.
- [x] Commit: `feat(finai): manage lists through confirmed actions`.

### Task 11: Versioning and user documentation

**Files:** `version.json`, generated component versions, MCP guide and coverage docs.

- [x] Patch product/web/mobile/UI/backend to 1.13.1, increment Android/iOS builds, and bump
      schema compatibility per the repository's scripts.
- [x] Update Lists and MCP/FinAI docs.
- [x] Commit: `chore(release): version list collaboration as 1.13.1`.

### Task 12: Independent review and final PR

- [x] Request web/mobile UX, RBAC/privacy, and MCP/FinAI reviews; fix critical findings.
- [x] Complete the whole-branch review and address the mobile link-expiry and owner-exit findings.
- [x] Fix critical and important findings in focused commits; check formatting, web/mobile
      typechecks, version consistency, and `git diff --check`.
- [x] Push `feat/list-sharing-rbac-v131` and open PR [#304](https://github.com/NeerajCodz/FinApp/pull/304) against `main`.
