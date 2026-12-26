# Web app (@finapp/web)

## 1.16.0

- Separate API keys, OAuth apps, connected apps, webhooks and activity in responsive developer settings. Review why each permission is needed before granting it.

## 1.15.0

- Group the finance workspace links on Profile and use compact layouts on phone, tablet, and desktop.
- Streamline list editing, archived lists, shared links, and list analytics. Keep sharing feedback next to the controls.
- Bring meaningful balances, status, and actions to the top of finance pages instead of repeating them in cards.

## 1.14.1

- Recover stale account balances on Home, Accounts, and account details after an interrupted sync.
- Refresh balances with **Sync now** even when there are no new transactions, without clearing local data or unsynced edits.
- Improve connector widget compatibility, connect more live views, and add read-only sample previews.

## 1.14.0

- Show Activity as a transaction ledger with date filters and period comparisons.
- Rebuild the connector widgets with saved accents, category icons, and avatars.
- Create accounts and categories directly inside the transaction form.
- Improve keyboard focus, control sizes, and table and chart accessibility across finance and admin.
- Open direct messages without loading the entire inbox first.

## 1.13.5

- Load public shared lists on the server before establishing the live subscription.
- Improve onboarding, password-reset security, and group expenses with multiple payers.
- Improve keyboard navigation, search, form accessibility, and sync conflict review.

## 1.13.4

- Fix responsive list analytics, sharing, and editing layouts.
- Improve shared-list loading and transaction row readability.
- Add list transaction details, swipe removal, and multi-selection.
- Exclude opted-out accounts from Home, Activity, and Analytics by default; select them in Activity or Analytics when needed.
- Net refunds against spending rather than reporting them as income.

## 1.13.3

- Capture MCP server-start and protocol failures without logging credentials or financial data.
- Exercise connector compatibility using Vercel's MCP client against the web route in tests.

## 1.13.2

- Restore the Share button and owner actions. Simplify search, filters, and empty states on list details.
- Add analytics for signed-in lists and public share links.

## 1.13.0

### Minor Changes

- Add curated transaction lists with optional private, link, and people sharing.

### Patch Changes

- Updated dependencies
  - @finapp/ui@1.13.0
  - @finapp/widgets@1.11.1
  - @finapp/mcp@1.11.1

Versions are tracked in the root `version.json`; see `docs/versioning.md`.

## 1.12.1

- One-screen add-transaction and split forms with tiles for Attach, Notes, Merchant and Items;
  time is chosen in the date picker; splits include the whole group by default.
- Transaction attachments (photos and PDFs), uploaded once the transaction syncs.
- Settings → Defaults for the default account and expense and income categories; the add form no
  longer has default toggles.
- Offline sync pages changes by revision, so changes made elsewhere keep arriving after a
  catch-up; rejected defaults are dropped instead of failing forever.

## 1.12.0

- Settings → API & developer: personal access tokens, connected apps, webhooks, your OAuth apps
  and activity; `/api/v1` proxy and `/oauth/consent`, `/oauth/revoke`.
- Profile → Support (tickets with replies) and Report (users, groups, bugs); staff badges on
  public profiles; suspended-account screen.
- Crash reporting from error pages, `window.onerror` and unhandled rejections, with "Report this
  problem".
- Home copy is shared with mobile; recent transactions show a Pending label.

## 1.11.2

- Version alignment only; no web-specific feature changes in this release.

## 1.11.1

- Preserve local edits through sync conflicts and sign-out, and keep finance routes at their intended
  full width.
- Aggregate category analytics accurately and bound unread/analytics work while honoring timezone
  offsets.
- Keep sync revisions consistent when offline operations and cloud echoes overlap.

## 1.11.0

- Budgets pages removed (`/budgets` and `/budget/*` redirect to `/categories`); category limits
  with alert levels on the category list, detail, form and analytics; home "Category limits"
- Charts from `@finapp/ui/charts` across analytics, home, categories and goals
- Notifications inbox, profile edit and About redesigned
- "Lock after" setting for the browser lock (default 5 minutes)
- One add-transaction button on Activity; logo status icons only on phones
- MCP server moved to `@finapp/mcp`; widgets from `@finapp/widgets`

## 1.10.1

- Redesigned browser lock screen (brand, avatar in accent ring, name, @username, PIN boxes, sign
  out)
- Two-factor step with authenticator, email and recovery codes; authenticator app and recovery
  code settings in Security
- Signed-in visitors are sent from the landing, sign-in and sign-up pages to the dashboard; no
  bounce back to sign-in right after two-factor sign-in

## 1.10.0

- Trash page and settings; category delete with keep or trash transactions
- Sync and notifications in the header and sidebar; sidebar notification and People badges;
  phone nav with Profile; compact profile tiles with Trash
- FinAI: live text with smooth reveal; launcher orb and unread badge while replies run in the
  background; toast with Open; `/finai?c=` opens a chat
- FinAI attachments: paperclip, drag and drop, paste, upload progress; attachment settings
- MCP access control, per-app permissions, dashboard shortcuts
- Redesigned Security (devices, sign-in alerts), Privacy (discoverability, friend requests,
  deletion request), Appearance, Currency, Notifications and Sync settings

## 1.9.0

- Settings hub and Profile redesigned; AI settings: FinAI, API keys (BYOK), MCP connections
- FinAI launcher and step list follow FinAI settings

## 1.8.0

- OAuth for every MCP client registration method (CIMD, DCR with secrets or `private_key_jwt`,
  dashboard client credentials). Adds refresh tokens, RFC 9207 `iss`, OpenID discovery and
  domain verification.
- _OAuth setup_ panel on the MCP dashboard

## 1.7.1

- Redesigned public profile, shown inside the app shell for signed-in viewers

## 1.7.0

- People hub (`/network`), people and person analytics; nav: People replaces Groups/People,
  Goals on the phone bar, profile avatar in the phone header

## 1.6.0

- Voice messages (record and play) in group chats and DMs
- Full-screen group chat with a compact header that opens group settings; new message bar

## 1.5.1

- Redesigned bottom navigation bar (solid, icons contained, + inline)

## 1.5.0

- FinAI launcher panel with logo, tool steps and Markdown replies
- Page width system for desktop; opaque popups; new typography roles

## 1.4.0

Shipped in FinApp 1.4.0. See the root [CHANGELOG](../../CHANGELOG.md) for highlights.
