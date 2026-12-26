# Convex backend

Versions are tracked in the root `version.json`; see `docs/versioning.md`.

## 1.16.0

- Add REST endpoints for visible lists, receipt files, people, chat history and Trash. Apply key and OAuth permissions to related data and webhook delivery.
- Allow API key permission reductions and OAuth scope reductions on refresh. Disconnect all authorizations for an app from one control.

## 1.15.0

- Ships with the FinApp 1.15.0 release. API compatibility and schema version remain unchanged.

## 1.14.1

- Refresh synced account balances when background reconciliation completes without changing account metadata or creating an edit conflict.

## 1.14.0

- Supply the signed-in user's accent and authorized visual details to connector widgets.
- Reconcile account balances and store per-member group balances for quicker reads.
- Link generated transactions to recurring rules and sync editable starter categories without duplicates.
- Enforce two-factor sign-in limits, verified email for list shares, and MCP client-metadata quotas.
- Correct notification destinations for security alerts and developer app connections.
- Schema 13: add balance reconciliation fields, group member balances, and recurring transaction links.

## 1.13.5

- Reduce shared-list access and transaction projection queries.
- Support group expenses with multiple payers and an optional creator account.
- Enforce account restrictions and MFA checks on password reset.

## 1.13.4

- Include a transaction's merchant and note in list details only for its authenticated owner.
- Subtract refunds from spending in analytics, categories, budgets, dashboards, and MCP summaries.

## 1.13.2

- Keep list ownership independent of a user's directory flags and validate ownership transfers against effective access.
- Project private contributor labels for analytics and report active sharing consistently.

## 1.13.0

- Schema 11: add owner-managed transaction lists, ordered items and explicit account/email grants.
- Add private, people and bearer-link access with owner-only write mutations.
- Add list-sharing notification preferences and optional in-app notifications.

## 1.12.1

- `transactions/attachments`: upload URL, attach, list and remove photos and PDFs on a
  transaction, stored in the existing `receipts` table (no schema change).
- `sync.changes` takes an optional `afterRevision`, so clients page by revision instead of a
  finished cursor. Older clients are unaffected.

## 1.12.0

- Schema 10. Public API: `/api/v1` HTTP routes, `personalAccessTokens`, `developerApps` and
  grants (OAuth 2.1 + PKCE), webhooks with signed deliveries and retries, rate limits,
  idempotency, developer audit; env `WEBHOOK_SECRET_KEY` (optional `PUBLIC_API_IP_SALT`,
  `PUBLIC_API_URL`).
- Admin: roles and permissions, bans enforced in auth, usage counters (event kinds only),
  analytics, audit log, support tickets with AI triage, reports, announcements; env
  `ADMIN_DATA_KEY`; bootstrap with `admin/roles:bootstrapOwner`.
- Crash reports: ingest, fingerprint grouping, regressions, version-skew alerts, AI diagnosis,
  30-day pruning.

## 1.11.2

- Version alignment only; no backend API or schema changes in this release.

## 1.11.1

- Keep MFA and recovery sign-in usable when fallback email delivery fails; alert on other active
  sign-ins.
- Maintain MCP grant scopes atomically through token refresh and bound grant revocation work.
- Protect trash restores and purges from live group references, in-progress cleanup, and repeated
  expiry scans.

## 1.11.0

- Category limits replace budgets: `limitAlertPercent`, limit alerts at the alert level and 100%,
  `categories.queries.limits`; `migrations:foldBudgetsIntoCategoryLimits` (idempotent; overall
  budgets are retired with a notice); public `budgets/*` functions removed
- FinAI: `list_category_limits` and `propose_category_limit` replace the budget tools
- Notifications: `markUnread`, `remove`
- Profile: `bio`, `usernameAvailability`, avatar photo upload and removal, reserved usernames
- Social: `removeFriend`; `mcp.notificationState`

## 1.10.1

- `mfa`: TOTP authenticator apps (secret encrypted with the key vault, replay protection) and
  hashed single-use recovery codes; enrollment actions; security notifications
- Sign-in: `requestEmailTwoFactor` returns the available methods and skips the email when an
  authenticator app is on; `sendTwoFactorEmailCode`; `twoFactorVerification` accepts
  `method: totp | email | recovery`
- QR codes as SVG paths from qrcode's core encoder

## 1.10.0

- Trash: list, restore with companions, purge with cascades, empty, daily retention purge;
  category delete with transactions; recurring delete
- Friend and MCP-connection notifications; consistent notification copy
- FinAI management tools and confirmed actions (create, edit, delete, restore, purge); bulk
  spreadsheet import (`transaction.import`)
- FinAI streaming: non-blocking 80ms live writes; connect, first-chunk and idle timeouts; thought
  summaries; stall retry; lite fallback model; background reply state (`ai.assistant.activity`,
  `markRead`)
- `finaiAttachments` (10MB images, PDFs, xlsx/csv/tsv, text), inline model input, BYOK media
  parts, retention setting with hourly purge
- MCP access policy (`mcpSettings`, per-grant scopes) enforced by the MCP server
- `security`: discoverability and friend-request controls, sign-in alerts, `sessionDevices` with
  sign out per device or everywhere else, account deletion requests

## 1.9.0

- `finaiSettings` (`ai.settings.get/update/clearHistory`) applied to prompts, tools, mentions and
  receipt categorisation
- BYOK: `aiProviderKeys` (AES-256-GCM, `AI_KEYS_SECRET`), `ai.keys.*`, provider adapters for
  OpenAI-compatible, Anthropic and Gemini APIs with tool calling

## 1.8.0

- MCP OAuth: client registration kinds (`dcr` / `static` / `cimd`), token endpoint auth methods,
  hashed client secrets, `resolveClient` (CIMD fetch and validation),
  `exchangeWithClientAssertion` / `refreshWithClientAssertion`, rotating refresh tokens,
  `mcpOAuthAssertionJtis`

## 1.7.1

- `users.publicProfile` includes the user id

## 1.7.0

- `social.peopleHub` and `social.personAnalytics`

## 1.6.0

- `audio` message kind with `durationMs`; `groups.sendVoiceMessage`, `directMessages.sendVoice`
- Retention changes applied in batches (`applyMessageRetention`)

## 1.5.0

- FinAI replies record each tool call as `steps` (schema 5)
- Review fixes: payment matrix, unread slots, retry-only interrupted actions

## 1.4.0

Shipped in FinApp 1.4.0. See the root [CHANGELOG](../CHANGELOG.md) for highlights.
