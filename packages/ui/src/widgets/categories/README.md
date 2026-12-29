# Normal category metadata directory

Read-only current category identity metadata from the exact corrected
#530 model. The proposed explicit exports are
`@finapp/ui/widgets/categories/model` and `@finapp/ui/widgets/categories/web`.
The original CategoriesOverview retains its operational row actions,
money, limit meter, category kind, count, activity and CSS; only the
existing identity markup is extracted and shared.

The authenticated REST list route calls category overview, which strips
legacy kind and returns monthly values and monthCurrency but not the
explicit provider observation window. This directory therefore renders
name, optional reported icon (or the existing ordinary category-tile visual
fallback) and reported valuation currency, not classification, a category
account currency, month/date, amount, budget/limit, count or activity.
Even an attested synthetic model response with amounts cannot add these
fields to the directory. No budget snapshot input, category detail, actions,
provider calls, credentials, live finance data, positive Tony authorization
or AI tool integration.

Only the independently verified whole-account current context and exact
generation/observation pass the corrected model. Complete identity-page
coverage with unknown financial amounts is metadata-only, not a fully
known finance record. Unknown or partial returned pages, duplicate identity
rejection, stale/unavailable observations and complete-empty remain distinct.
The row key is an ephemeral display ordinal; no raw provider identity
appears in portable copy or DOM.

Appearance uses local actual FinApp tokens and the exact earlier #516
CategoryIconView, data and installed-font sanitizer sources. They are
explicit source prerequisites on this held branch, not a published
dependency or proof of package import compatibility. Normal app
CategoryIcon wrapper remains unchanged. The portable path uses only
controlled React/CSS and the actual pure model; no Meter/chart or broad
provider/theme-wrapper dependency.

Before any publication or integration, run actual pinned FinApp Vitest/TS,
existing category screen tests, real SSR/mount and matched computed theme,
accent/font, responsive and accessibility checks, then actual package pack
and clean standalone consumer using the proposed explicit exports. Compose
only exact prerequisite/manifest additions with other reviewed source
branches. No old artifact repin, broad registry/native export, public
release or deployment claim.
