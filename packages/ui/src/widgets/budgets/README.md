# Normal monthly budget usage

Read-only current provider budget observation, using the exact corrected #530
categories/budgets model with no categories input. Proposed exports:
`@finapp/ui/widgets/categories/model` (the same existing controlled model)
and `@finapp/ui/widgets/budgets/web`. No broad normal widget registry or
native export is proposed. Actual GET /budgets (budgets:read) calls the category
limits query and returns category identity, currency, current UTC start/end,
limit/spent/remaining minor units, alert, percent and status.

The host must supply an independent verified whole-account grant, exact current
generation and observation. Unsupported selected account, stale data, duplicate
identity, invalid month, missing read scope and partial pages remain guarded
through #530; the model is not real authorization. Only the received row's
validated currency/month and exact amounts are formatted; no category join,
historical window, aggregated totals, FX, inferred recurring cost or forecast.
Negative net spend (refunds), signed remaining, zero and unknown are distinct.

Supply the actual reviewed #518 canonical formatMinor callback. It must preserve
exact signed minor units, including whole values larger than a safe Number.
Formatting exceptions or invalid output suppress all the row's monetary labels,
usage, status and meter; missing/inconsistent model amounts are likewise
unavailable. Ordinal display keys never expose provider IDs. No action callback.

Usage is the model's exact signed, truncated basis points, validated against
the REST percent. The visible label remains signed and may exceed 100%.
Only the bounded 0–10000 meter basis points become a visual percentage.
The provider's verified normal / warning / near-limit / exceeded status maps to
FinApp's income / warning / warning / expense tones; exact equality renders
At limit (not Over limit). Meter is decorative because adjacent text conveys
the actual values and status. No numeric money is converted to Number.

The actual previously reviewed #531 package-internal MeterView is a held exact
add-only prerequisite, not a new chart implementation/public width-color API.
The full #531 original-wrapper parity tests and actual integration must pass
before promoting this candidate. Existing HomeCategoryLimits, Charts Meter
wrapper and chart CSS remain byte-identical here. Other theme helpers are the
exact held #516 data/installed-font prerequisites. No root or host theme change.

TypeScript/Vitest, actual #518 formatter and #531 parity composition,
SSR/mount tests, browser theme/custom accent/font/accessibility and pack/clean
consumer with actual exports/CSS closure are required. The corrected #518 money
source is a separate verified dependency, not overwritten in this held
#530-based candidate; run precision tests only on the exact composed formatter.
No old artifact repin, real finance/provider/account access, AI/MCP, operation,
publication or deployment claim.
