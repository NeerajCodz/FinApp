# Controlled normal finance model source composition

This is a source-level composition for the private `@finapp/ui` package, building on [transaction and group expense presentation](normal-finance-source-composition.md), [recurring, category, and budget presentation](normal-finance-planning-source-composition.md), and the account-balance parser isolation. It brings the previously independent goal, list, analytics, receipt metadata, and personal ledger itemization projections into the same review branch. It does not introduce a new renderer, registry entry, provider adapter, authorization issuer, endpoint, or live Tony route.

## Direct source entry points

| Entry point | Controlled model builder | Existing upstream scope |
| --- | --- | --- |
| `@finapp/ui/widgets/goals/model` | `buildGoalWidgetModel` | #523 |
| `@finapp/ui/widgets/lists/model` | `buildFinanceListModel` | #525 |
| `@finapp/ui/widgets/analytics/model` | `buildFinanceAnalyticsModel` | #527 |
| `@finapp/ui/widgets/receipt-metadata/model` | `buildReceiptMetadataModel` | #528 |
| `@finapp/ui/widgets/personal-itemization/model` | `buildPersonalItemModel` | #528 |

These entries expose existing controlled pure source functions. A model import is neither an authorization grant nor proof of an installed package or a working UI. The existing transaction, group expense, recurring, category, and budget exports and CSS remain unchanged. Existing app and operational screen behavior, registry, web barrel, dependencies, versions, lockfile, and old staged package fingerprints remain unchanged.

## Observations and boundaries

The trusted caller must independently establish each resource's documented current actor, profile/connection, scope, selection, receipt or access proof, read generation, freshness, and response coverage. The pure functions are not trusted issuers of those facts. A positive result from one model does not make another model eligible, even if their visible account labels, actor strings, or generation numbers coincide. Selected-account execution and resource-specific proof issuance must be established at the authorized server boundary before any future live adapter uses these models.

- Goals: actual reported goal metadata and independently authorized account and contribution observations, exact minor units and currencies. Target, listed contributions, saved balance, and progress are different concepts. Missing progress is not zero.
- Lists: actual returned active or archived directory and selected detail under its own current access proof. Reported linked count is not visible item count. Private item details require independent owner-specific proof; no share secrets, private collaborator details, or hidden underlying transaction IDs are exposed by the model.
- Analytics: the ordinary summary route's exact request and provider-default currency/time zone, corroborated current bucket geometry, explicit reported monetary fields, and separate breakdowns. No FX, forecast, count, inferred prior income, or complete-history claim.
- Receipt metadata: independently authorized, current, nondeleted target eligibility and sanitized, URL-free metadata only. A current visible transaction, group audit row, or itemization result does not qualify a receipt automatically. A safe adapter and target-proof issuer are still required; the model performs no URL lookup, file retrieval, content preview or availability check. Returned coverage is not total attachment count.
- Personal itemization: independently authorized current nondeleted personal transaction detail with its actual embedded line items, precise reconciled positive minor amounts and reported transaction metadata. Omitted, empty, unknown and invalid itemization are distinct. Line items are not receipt scans, participant data, payment actions, or a proxy for receipt eligibility.

## Validation and packaging

The five unchanged resource-specific test files contain 75 declarations and retain the original regular, stale, malformed, zero, unknown, partial, scoped, and privacy cases. The additional joint source test imports the five actual model leaves, exercises independently matched synthetic observations, checks rejected permission/selection and mismatched generation before body observation, and ensures stale or unknown data does not become known empty or zero. It also checks the direct manifest targets and preservation of the earlier normal widget exports. All fixture identities and observed values are synthetic; they are not provider grants, real account records or financial actions.

The models only import the repository's existing pure analytics and split-domain helpers (and the latter's existing money and error helpers). No new dependency or resolver is required for the original workspace tests. The analytics geometry uses the actual domain boundary helper, never its generated default amounts as observed financial data.

Run these focused repository tests using the checked-in workspace Vitest configuration and pinned toolchain, separately from unrelated integration suites. Source diagnostics do not replace the actual pinned FinApp compiler and Vitest runner. The future installed private consumer requires a new independently verified source artifact with resolved domain dependencies, exact provenance and installed bytes; the original transaction-only artifact remains pinned and untouched. Genuine renderer parity, computed style/browser and compatibility checks remain separate. These source-model entries establish neither native renderer support nor compatibility with the older Tony Expo/RN peers. No release, external registry publication, deployment or main merge is implied.
