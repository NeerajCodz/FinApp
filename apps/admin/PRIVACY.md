# Admin console privacy

The admin console (`apps/admin`) and its backend (`convex/admin/*`, `convex/support/*`) are
built to run Finapp without looking into anyone's money. Staff see **usage, accounts, security
and moderation**. Nothing else.

## What is collected and shown to staff

| Area                  | Data                                                                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Usage counters        | Per day: how many times each whitelisted event kind happened (`transaction.create`, `chat.group_message`, `ai.chat`, `mcp.tool_call` …). Global totals, plus per-user daily counts per event kind. The list lives in `convex/admin/usageMetrics.ts`; anything else is dropped. |
| Activity              | Per user: first seen, last active time, last platform (`web` / `ios` / `android`). DAU, WAU, MAU, sign-ups, sessions and retention are computed from these.                                                                                                                    |
| AI and MCP            | Request counts per AI kind, prompt and output token totals, MCP tool-call counts, number of MCP connections, OAuth clients and bring-your-own-key keys (count and provider name only).                                                                                         |
| Bandwidth and storage | Bytes and file counts of uploads, and a daily snapshot of total stored bytes and files. Files are never opened.                                                                                                                                                                |
| Users                 | Username, display name, avatar, created and last-active time, platform, account state (active, suspended, banned), staff roles, number of groups, two-factor on or off, signed-in device labels, per-feature usage counts.                                                     |
| Groups                | Name, icon, member list (who and their group role), created time, daily activity counts. No ledger, amounts, expenses or chat.                                                                                                                                                 |
| Security              | Sign-ins, failed sign-ins, blocked sign-ins, MFA turned on or off, bans, suspensions, warnings, forced sign-outs, every admin action (audit log).                                                                                                                              |
| Support               | What a user writes to support (ticket subject and messages) and what staff reply.                                                                                                                                                                                              |
| Reports               | Reporter, target (user, group, message id or bug), reason and the reporter's description.                                                                                                                                                                                      |

## What is never collected or shown

- Transaction amounts, balances, merchants, notes, categories, budgets, category limits or goals.
- Accounts (bank, card, wallet) and anything inside them.
- Group ledgers, expenses, settlements or what people owe each other.
- Chat or direct-message text, voice notes, images or attachments. A reported message is stored
  as an id only; its text is never copied into the report or shown to staff.
- FinAI conversations, prompts, replies or uploaded files; receipts.
- Email addresses, phone numbers, passwords and second-factor secrets.
- IP addresses and device identifiers in the clear.

## Crash reports

When the web app, the mobile app or this console hits an error, it reports it (staff with
`VIEW_CRASHES` see them under Crashes). A report holds diagnostics only:

- error name, the message, stack and React component stack, all scrubbed on the device and again
  on the server: emails, amounts, long numbers, quoted values (form entries), ids and usernames are
  replaced with placeholders, URL query strings are dropped, sizes are capped. Code identifiers
  such as a property name or a Convex function path are kept so errors stay diagnosable;
- the screen route with ids stripped (`/group/:id/expenses`) and the last 20 breadcrumbs, which
  are event kinds only (`nav:/groups`, `net:offline`);
- app, component and backend versions, platform, OS version, device class or model, JS engine,
  build channel, online state, time, Convex error code, and a client/backend version-skew flag;
- a salted hash of a random install id, and the user id when signed in.

Never included: amounts, notes, message text, form values or anything else from the app's data.
Message, stacks and breadcrumbs are encrypted at rest. Reports are rate-limited per install,
queued offline and kept 30 days; resolved crash groups are deleted after 180 days without new
reports. The support AI diagnosis reads only these diagnostics.

## Protection at rest

- **Encrypted** (AES-256-GCM, `convex/admin/crypto.ts`): support ticket subjects and messages,
  internal staff notes on tickets, AI ticket summaries, report descriptions, staff notes about
  users and ban or suspension reasons. Each ciphertext is bound to its record kind and owner, so
  it can't be moved onto another record.
- **Hashed** (HMAC-SHA-256 with a secret salt): the identifier typed into a failed sign-in, and
  any IP or device identifier the console might store in future. Hashes can't be reversed; they
  only let staff see that the same identifier failed many times.
- **Key**: the Convex env var `ADMIN_DATA_KEY` (32 random bytes, base64). Without it, a key is
  derived from `AI_KEYS_SECRET` (HMAC-SHA-256 subkey). With neither, writes that need encryption fail; nothing
  is ever stored in plaintext. `ADMIN_HASH_SALT` optionally sets a separate hashing salt.

## AI

Support AI (triage, summaries, suggested replies, duplicate detection) sends the model only the
ticket's subject and the non-internal messages, plus other open tickets' subjects for duplicate
detection. It never reads the user's finance data. It can be turned off in console Settings.

## Retention

Per-user daily counters and group activity: 120 days. Global daily counters: 2 years. Security
events: 1 year. A daily cron (`admin usage rollup`) prunes older rows. Tickets, reports and the
admin audit log are kept as records.

## Access

Every admin query and mutation calls `requireAdminPermission` on the server. Staff roles follow
Discord rules (role order, ADMINISTRATOR, owners protected). Banned or suspended staff lose access
like any user. Hiding a page in the console is cosmetic; the server enforces every permission.
