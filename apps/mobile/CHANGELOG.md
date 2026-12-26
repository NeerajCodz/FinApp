# Mobile app (@finapp/mobile)

## 1.16.0

- Switch between developer sections without scrolling through unrelated settings. Reduce API key permissions directly on mobile.

## 1.15.0

- Group workspace links on Profile, and keep the floating FinAI button off those links.
- Use compact finance pages with larger Android tap targets in list forms, account filters, recurring reminders, Analytics, and Trash.
- Make existing list selections visible when editing, and save visibility settings when creating a shared list.
- Keep the selected date range when opening an Analytics breakdown.

## 1.14.1

- Recover account balances after an interrupted sync or app restart, without clearing local history or unsynced edits.
- Show when a balance is still updating on Home, Accounts, and account details.

## 1.14.0

- Rebuild Activity with transaction-style rows, date filters, and period comparisons.
- Keep amounts visible beneath the floating FinAI button and prevent Activity controls from wrapping.
- Start with editable categories and add an account or category while recording a transaction.
- Open the right screen from support, group invite, and account notifications.
- Speed up transaction, category, and group detail screens.
- Fix the FinApp launcher icon in standard and themed Android modes.

## 1.13.5

- Defer loading the transaction picker until it is opened.
- Improve offline sync recovery and conflict review, with faster local sync lookups.
- Support group expenses with multiple payers and an optional creator account.
- Improve onboarding, password-reset security, and touch controls.

## 1.13.4

- Improve list analytics, sharing, and editing layouts on mobile.
- Improve shared-list loading and transaction row readability.
- Add list transaction details, swipe removal, and multi-selection.
- Exclude opted-out accounts from Home, Activity, and Analytics by default; select them in Activity or Analytics when needed.
- Net refunds against spending rather than reporting them as income.

## 1.13.2

- Restore owner actions and correct shared badges and access labels.
- Add list analytics for signed-in lists and public share links.

## 1.13.0

### Minor Changes

- Add curated transaction lists with optional private, link, and people sharing.

### Patch Changes

- Updated dependencies
  - @finapp/ui@1.13.0

Versions are tracked in the root `version.json`; see `docs/versioning.md`.

## 1.12.1

- Every finance screen follows the web layout: web app bar and tab bar, Home with a compact
  summary and shortcuts, Activity, transactions, People, Groups, Profile, settings, accounts,
  categories, goals, recurring, trash and analytics. Adds Settings → API & developer.
- One-screen add-transaction and split forms, attachments, and Settings → Defaults (also on
  Profile).
- FinAI start screen with a centred logo and starter prompts.
- "Checking your account" no longer flashes while you use the app.
- Sync keeps pulling changes after it catches up; devices with the old sync state re-read once.
- Rows, bold text and buttons with icons render correctly on Android.

## 1.12.0

- Home is the same dashboard as web (metrics, cash flow, limits, people, recent, groups, bills,
  goals, categories) with a native period sheet; People and Network stay on their tabs.
- FinAI, group chat and direct messages are full screens with a chat header, keyboard-safe
  composer on Android and iOS, and side-slide navigation; FinAI history is a full view; the
  group page shows a Recent messages preview.
- Update prompts from GitHub releases (ABI-matched APK, Later, Skip), a blocking screen when an
  update is required, and Settings → Check for updates. Adds `expo-device`.
- Support and Report screens under Profile; crash reporting from the error boundary, the global
  handler and promise rejections.

## 1.11.2

- Add People filters and deterministic suggestion sorting; add direct group-chat actions.
- Surface sync errors, retries and conflict details, privacy read failures, and security-session loading.
- Add per-tool MCP access controls with save-error feedback; preserve validated auth return paths and timezone.

## 1.11.1

- Retry queued push-read acknowledgements with bounded, owner-scoped backoff; recheck push
  registration after connectivity returns.
- Preserve edited receipt amounts across currency precision changes; show native build diagnostics
  and compare prerelease versions correctly.
- Route required iOS updates to the release page, relock after timed background resumes, and fix
  navigation regressions.

## 1.11.0

- Budget screens removed (old routes open Categories); category limits with alert levels
- Charts from `@finapp/ui/charts` across analytics, home, categories and goals
- Notifications inbox (swipe actions, pull to refresh), profile edit (photo upload) and About
  redesigned
- "Lock after" setting for the app lock (default 5 minutes)

## 1.10.1

- Redesigned app lock screen (brand, avatar in accent ring, name, @username, sign out)
- Two-factor step with authenticator, email and recovery codes; authenticator app (QR, key,
  open-in-app link) and recovery code settings in Security
- Signed-in users are sent from the welcome and sign-in screens to the app

## 1.10.0

- Tab bar: Home, Activity, +, People, Profile; sync and notifications on Home; Trash screen and
  settings; compact profile tiles with Trash
- FinAI: live text with smooth reveal; launcher orb and unread badge; toast with Open on any
  screen; attachments from Photos, Camera or Files; attachment settings
- MCP access control, per-app permissions, dashboard shortcuts
- Redesigned Security (devices, sign-in alerts, app lock), Privacy, Appearance, Currency,
  Notifications and Sync settings

## 1.9.0

- Settings hub and Profile AI section; FinAI, API keys and MCP connections screens
- Floating FinAI button and step list follow FinAI settings

## 1.7.1

- Redesigned public profile: cover, avatar, actions, stats, shared groups, mutual friends

## 1.7.0

- People tab hub with people cards and groups, Goals tab, people and person analytics screens

## 1.6.0

- Voice messages via expo-audio (microphone permission added)
- Compact group chat header (online/typing) that opens group settings; new message bar

## 1.5.2

- Profile is an avatar at the top right of Home; tab bar: Home, Activity, +, Groups, People

## 1.5.1

- Redesigned bottom navigation bar (solid, icons contained, + inline)

## 1.5.0

- FinAI logo, tool steps and Markdown replies; launcher inside the app-lock boundary
- New typography roles (Manrope reading face, Source Serif for FinAI)

## 1.4.0

Shipped in FinApp 1.4.0. See the root [CHANGELOG](../../CHANGELOG.md) for highlights.
