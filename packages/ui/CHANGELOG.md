# UI library (@finapp/ui)

## 1.16.0

- Keep developer navigation and API key permission management consistent across web and mobile.

## 1.15.0

- Tighten finance forms, ledgers, and charts without hiding important actions or currency amounts on narrow screens.
- Keep the saved accent, avatars, and category icons in the updated layouts.
- Increase tap targets on Android for finance navigation, pickers, and filters.

## 1.14.1

- Use the same balance calculation on Home, Accounts, and account details. Account edits and pending transactions no longer count the original amount twice.
- Show when an included account or a currency total is still updating.

## 1.14.0

- Share Activity ledger rows, filtering, and period comparisons across web and mobile.
- Improve light-mode chart contrast, keyboard focus, form controls, and accessible table headings.
- Share chart calculations between web and native renderers.
- Add shared chart and analytics models and a reusable quick account form.

## 1.13.5

- Improve accessible charts, form controls, focus indicators, and color contrast.
- Add shared search, keyboard navigation, and sync conflict display primitives.

## 1.13.4

- Improve account balance, cash-flow, and detail layouts on web and mobile.
- Add shared filtering and sorting for list analytics.
- Show refunds as reductions to spending in home, category, and list analytics.

## 1.13.2

- Share role display and list analytics logic between web and mobile.

## 1.13.0

### Minor Changes

- Add curated transaction lists with optional private, link, and people sharing.

Versions are tracked in the root `version.json`; see `docs/versioning.md`.

## 1.12.1

- Native `Pressable` wrapper that resolves function styles (NativeWind dropped them); native
  text maps font weights to Manrope faces; icon buttons keep their labels.
- `QuickForm` pieces (type segment, amount row, field chips, extra tiles, picker sheet,
  attachment strip) and rewritten transaction, split, line-item and receipt-scan screens on web
  and native.
- Native activity, analytics, settings and home metrics follow web; `FINAI_STARTERS`.
- Shared sync cursor and rejected-default helpers; `Tile` takes a size.

## 1.12.0

- Native home sections match web; shared home copy (`home/copy.ts`); `CalendarClock` and
  `PiggyBank` native icons.
- Native chat frame, header and route options for full-screen chats; FinAI history view.
- Support, report and developer settings screens; crash reporter.
- `apps/ui` showcase documents every export.

## 1.11.2

- Add an accessible direct-chat action alongside group-card navigation.

## 1.11.1

- Keep the shared version model platform-neutral while accepting native build data from mobile.
- Aggregate omitted category spending into an Other series and compare SemVer prerelease
  identifiers numerically.

## 1.11.0

- `@finapp/ui/charts`: line/area, columns (grouped, stacked, diverging with a line), ranked bars,
  donut, sparklines, spark bars, meter (`warnAt`), ring, segmented bar and heatmap for web and
  native, on a validated colour-blind-safe palette
- Analytics charts rebuilt on it; category and goal screens use it; `GoalsBudgetsParts` →
  `GoalsParts`; budget screens removed
- Notifications inbox (web and native), profile edit, About; lock timeout helpers

## 1.10.1

- `LockScreen` (web and native) and `LockPinInput` (web)

## 1.10.0

- Category delete sheet (keep or trash transactions); compact profile tiles
- FinAI: `useStreamedText` (adaptive reveal, balanced partial Markdown), unread and working
  indicators in chat lists, composer attachments and sent-file previews (web and native),
  `useComposerFiles`
- Settings kit: `SettingsItem` (custom trailing and body) on both platforms, `SettingsField` (web)

## 1.9.0

- Settings kit for web and native (shell, groups, link/switch/choice/text rows, hero)
- `showSteps` on the FinAI assistant screens; error copy for `AI_DISABLED` and `AI_KEY_INVALID`

## 1.7.1

- No UI library changes (version aligned with the 1.7.1 release)

## 1.7.0

- `PeopleHubScreen`, `PeopleAnalyticsScreen`, `PersonAnalyticsScreen` (web and native),
  `peopleHub` model helpers; native `ChartBar`, `ChatCircle`, `Target` icons

## 1.6.0

- `VoiceBubble`, `useVoiceRecorder` (web and native), emoji picker, `chatHeaderSubtitle`, `recordTime`

## 1.5.2

- `User` icon for the native tab bar

## 1.5.1

- Redesigned bottom navigation bar (solid, icons contained, + inline)

## 1.5.0

- `FinaiLogo`, `FinaiSteps`, `FinaiMarkdown` (web and native); `fontFamilies` tokens

## 1.4.0

Shipped in FinApp 1.4.0. See the root [CHANGELOG](../../CHANGELOG.md) for highlights.
