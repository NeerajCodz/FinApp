# Normal read-only group expense rows

This controlled web view uses the corrected #536 group model and actual
`GET /groups/{groupId}/expenses` (splits read). Its proposed narrow exports
are `@finapp/ui/widgets/groups/model` and
`@finapp/ui/widgets/groups/expenses/web`. The actual FinApp group expense
timeline and this view share the existing title, secondary text and amount
content; the original day and joined markers, icon, text fallback, button,
formatter, callback and CSS remain unchanged.

The host must independently bind the current all-accounts grant, selected
group and currency, scope generation, active group-member receipt and exact
authorized UTC read window. If an independently authorized current group
roster already exists, supply it to preserve the model's complete-roster
contradiction check; do not fetch roster or any other resource just for this
view. Selected-account group resources are not supported. The model checks
current scope, membership, stamp, time/window and duplicate canonical
identities before exposing eligible rows. No positive Tony routing, auth,
provider access, credential handling, network or grant creation here.

Only reported eligible expense title, exact positive minor-unit amount,
currency and reported timestamp are shown. A reported zero epoch is an
actual timestamp (1970 UTC), never null or current time. The UTC request
window is half-open, and the returned rows are not the full group ledger.
Partial, unknown, incomplete, empty-complete, loading and unavailable are
distinct; a filtered empty page may still have more. Posting status is
not returned, including when a synthetic input supplies a value. No
inferred group name, payer, member, share, creator, version, account,
category, line items, receipt, totals, settlement, balance, refund,
personal-spend sign or activity classification. No action callback,
navigation, payment or generated activity. Only ephemeral ordinals are
used for keys; the pure copy and DOM do not expose raw record identities.

The caller supplies the exact reviewed #518 canonical FinApp formatter,
without rounding through a JavaScript number or fallback currency; format
failure suppresses only the amount and truthfully marks the presentation
partial. The original operational timeline uses its existing formatter
as before. Scoped FinApp tokens and exact #516 installed-font helpers
never update global theme, storage or document styles.

Source-only declarations are not runtime or consumer proof. Before
publication verify actual FinApp pinned TypeScript/Vitest, corrected
#536 model regression suites, the #518 formatter composition, actual
web SSR/mount and original group timeline parity; build the exact
package export/CSS closure and a clean separate consumer (no old archive
repin), check scoped theme/fonts and narrow/wide browser layouts. Combine
only reviewed manifest additions with other held group-directory leaves.
No broad widget registry, native web-DOM substitution, publication or
deployment is claimed.
