# Normal recurring schedule metadata

This is a read-only controlled FinApp view, grounded in the exact #526
`GET /recurring` projection. The proposed narrow exports are
`@finapp/ui/widgets/recurring/model` and `@finapp/ui/widgets/recurring/web`.
The presenter shares the real existing FinApp recurring identity tile, text
layout and cadence helper, rather than wrapping the native operational screen.

Only the current independently verified all-accounts context and observation
from the #526 model can expose rows. The host must enforce the actual grant,
selection generation and freshness on every read. Selected-account REST
projection is unavailable; there is no positive Tony routing, provider
adapter, credential, network, mutation, money or automatic execution here.
The widget has no action callbacks. It emits ephemeral display ordinals as
local React keys, never raw record IDs, rendered attributes or labels.

A date is the exact reported next/end timestamp in explicit UTC. Zero is
displayed as a reported zero, not converted into January 1970; omitted and
invalid are distinct. No dates are generated or rolled forward. Frequency
and interval use the existing FinApp label only when both are known (custom
means days in the normal recurrence domain). Enabled and auto-create are
provider flag values only. Lifecycle, template, amounts/currency, account,
category, charges, posting, subscription classification, cost and commitment
are unavailable; no active/paused lifecycle inference. Empty complete pages
and partial/unknown coverage are different observations.

Appearance is locally scoped with actual FinApp tokens and the exact #516
installed-font sanitizer/data helpers; the host document/theme/storage is
not changed. On the original operational screen only identity/cadence
markup and pure format helper move; action wrapper, date calculation,
template fields, text, CSS and callbacks stay unchanged.

Authored source fixtures and test declarations are not a claim of actual render or consumer
integration. Before release, run real FinApp pinned TypeScript/Vitest, web
SSR/mount and existing recurring screen tests, scoped CSS/light/dark/custom
font/accent browser checks, and pack/clean consumer with actual new export
closure plus exact shared #516 prerequisites. Compose the narrow manifest
additions with other independently reviewed leaves; no old artifact repin,
broad widget registry, native export, package publication or deployment.
