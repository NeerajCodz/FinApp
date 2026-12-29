# Normal recurring, category and budget source composition

Tracking #539, #538, #526, #530, #531, #533, #534, #535, #515 and
#516; Tony #425/#427. Exact source composition only; no actual grants,
financial records, account/provider calls, installed app or runtime claim.

The existing normal transaction/group source base is
`5f3bcde8861788b6b97d20b6913a4c5d80f20753` (#538). Keep all its
source exports, existing compiled-source conditions, peers,
dependencies, lock, package versions and transaction-only registry.
Copy the current recurring model `ac26c69c3a1918d333c4a3f52637705596d460ba`
(#526) and corrected category/budget model
`1df2a34c31594862c2fb294957c149246048b74d` (#530). Do not replace
#530 with original #522. Compose exact previously reviewed #533 v2,
#534 and #535 source/test/changeset leaves, plus the exact four
#531 internal Meter extraction files; #531 was historically reviewed
on #522 but its chart wrapper preimage still matches and its older
model is not copied. Deduplicate byte-identical #516 data/font helpers,
CategoryIconView and the #531 internal MeterView. #538 already includes
the current canonical #518 formatter and #516 money wrapper.

The manifest adds only these explicit direct group-independent paths:
`@finapp/ui/widgets/recurring/model`, `@finapp/ui/widgets/recurring/web`,
`@finapp/ui/widgets/categories/model`, `@finapp/ui/widgets/categories/web`,
and `@finapp/ui/widgets/budgets/web`. The current category/budget model
is shared by category and budget views; budget does not get a competing
model or category join. The original shared CSS modules and three
portable CSS modules are explicitly retained in the additive side-effect
closure. No new broad catalog/web-barrel entry, public MeterView export,
package alias or native web-DOM substitution.

The original FinApp RecurringScreens identity/cadence extraction,
CategoriesOverview identity and actual public Charts.Meter wrapper
are exact reviewed changes. Existing operational buttons, money
formatters, default geometry, chart model, JSX/CSS semantics, accessibility,
other home chart code and HomeCategoryLimits stay intact. The portable
budget view shares the same internal MeterView and original CSS with
the normal public Meter; it is not a new meter API. Original screen
React parity suites remain independently required.

## Independent reported resource semantics

Category directory copies current returned identity, reported icon
and reported valuation currency only. It does not infer classification,
amounts, activity, account ownership or a budget from category fields.
Budget rows use the independently authorized actual current UTC month,
reported exact signed64 amounts and provider-consistent basis points.
Negative/refund, zero, equal/over and unavailable amounts remain distinct;
bounded visual meter is not a rounded money calculation. Formatting
failure hides that row's amounts, reported status and meter. Recurrence
uses actual reported schedule metadata and separately reported flags, no
inferred lifecycle, costs, template currency, charge, generated recurrence
or automatic execution. No cross-resource joins, display identities,
actual provider proofs, mutation callbacks or positive Tony routing.

The new cross-presentation fixture uses separate synthetic current
observations and independent resource scopes. The category and budget
rows intentionally use the same opaque synthetic ID but independent
labels/currencies; this does not authorize or blend them. Only the
tested portable copy has ordinal row keys; raw provider IDs are not
rendered. Real current consent/identity and source isolation remain a
host responsibility. The existing personal/group synthetic contexts
are independent of the new context.

## Verification gates

Run the new pure composition test plus exact current #538, #526/#530,
#533/#534/#535 and canonical money/token regressions. Source tests on a
different runner are diagnostic, not pinned FinApp runtime evidence.
Actual FinApp Bun 1.3.14 frozen install, checked-in resolver, package
and test typecheck, actual Vitest/React SSR/mount, original operational
RecurringScreens/CategoriesOverview/HomeCategoryLimits and #531 Meter
parity, new simultaneous public source-export React tests and actual
browser computed theme/fonts/accent/mobile/wide checks are separate.
No additional alias or mocked module closure can establish them.

Before a separate candidate private archive, verify actual pinned
package build and explicit import/CSS/peer/provenance closure. The
historic #515 transaction-only stager and local archive
SHA256 `c94883a9463eceb0b3a998ab9574a5d3e9ac3ea4ca08fc35043baba6c30fb936`
stay unchanged, their old pins must not be widened or bypassed.
A clean sterile real installed Next consumer must verify actual
React/DOM singleton, resolution, TypeScript, build, SSR and browser,
no dotenv/API/provider requests, independent local token/font styles
and no host document/storage changes. Actual native peer mismatch
(Tony Expo52/React18/RN0.76 vs FinApp React19/RN0.86) remains blocked.
No registry publication, deployment, main integration, real provider
or account access is implied by this source composition.
