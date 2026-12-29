# Normal finance widgets

Normal widgets are controlled React views of already-authorized FinApp data, not conversational tools.
The explicit web export is `@finapp/ui/widgets/web`. The pure catalogue and transaction model are
available at `@finapp/ui/widgets/catalog` and `@finapp/ui/widgets/transactions/model`.

| Entry | Status | Purpose |
| --- | --- | --- |
| transaction-list | Implemented web widget | The actual FinApp Activity/Home transaction row, category tile and money display, with selected account/period, per-row currency, freshness and honest pagination. |

The independently developed account-overview module is not counted as a second normal widget until
its artifact and consumer work are verified. Future transaction detail, category spending, recurring,
goals, groups, lists and analytics each need their own controlled model, real presenter and tests;
variants and placeholders do not count as implemented entries.

Existing `@finapp/widgets` belongs to the separate MCP App/tool-result registry. Keep its IDs,
protocol behavior and existing consumers unchanged. Do not wrap MCP HTML in a new iframe or import
AI runtimes into these widgets.

## Transaction data

The caller owns authorization and scope. Pass a separate, trusted current `displayContext` with
a literal selected-account (explicit account ID and single currency) or all-accounts (single or
mixed currency) scope, a stable opaque `scopeKey` for the profile/connection/project/filter
identity, and a unique `generation` assigned at each new selection or refresh. Capture this
`displayStamp` before the authorized fetch and attach it to the returned snapshot and every row;
reuse it for pages of that request. Never restamp old rows at render time. Returning from account
A to B to A creates distinct generations even though the final account/range labels match.
The model rejects mismatched or malformed scope/stamp before reading row labels or formatting,
and rejects missing or foreign selected-account row IDs, wrong currency, and stale row stamps.
It omits raw account IDs and stamps from the displayed scope. This is defense against stale and
mixed display data, not authentication or authorization. The caller must enforce real account
grants and invalidate its request generation when authorized context changes.
Use ordinary same-realm data records (or null-prototype records) and dense arrays, not accessors,
custom iterators or proxies. The model checks own data properties and limits a displayed window
to 1000 rows; invalid or oversized arrays are unavailable, not silently truncated. This is not a
sandbox for hostile JavaScript objects. A caller needing more rows should page the visible range.

Data from FinApp's personal transaction read route
(/transactions, transactions:read) may include decimal-string minor units, currency, account ID,
category ID, merchant, timestamp and status. The caller resolves authorized display labels and
date formatting, passes the actual period and account scope, handles cursor pagination and passes
`hasMore` truthfully. A filtered page can be empty while more results are available. A requested
transaction detail uses its own authorized read; receipts and attachments require their separate
permission and must not be embedded from stale records or private URLs.

Pass the canonical FinApp exact minor-unit formatter. The model applies the same expense sign
convention as the existing FinApp row, accepts exact signed-64-bit storage inputs only, never casts
money to Number, never sums unlike currencies (including exact display negation of a stored
INT64_MIN expense), and marks missing
or invalid amounts unavailable, and discards prior data from revoked/disconnected/non-display
snapshots. The view has only caller callbacks for refresh, paging, reconnect and opening a row.

Appearance accepts the normal FinApp mode/accent values and bounded installed body/brand font
family names, optionally followed by safe generic fallbacks. The widget reconstructs font CSS
from names; arbitrary CSS, remote font URLs, and malformed settings fall back to FinApp defaults.
The existing enabled Refresh or Connect FinApp header action uses FinApp's primary/contrast pair.
Load more is secondary when a header action is present and primary only when it is the sole action.
The neutral control border and visible neutral focus outline are retained for arbitrary valid accent
colors. Disabled loading actions and read-only/no-action data remain neutral; transaction amount,
category and status colors are not replaced by the customization accent. All theme tokens are scoped
to the individual widget section, not the host root or storage.

## Staging and QA

Build and locally test the exact FinApp source, including the existing Activity/Home screens and
money tests, before release. Stage a private immutable web leaf artifact containing the registry,
model, shared row/category/money presentation, tokens, CSS and exact formatter. Its runtime
dependency closure is React, lucide-react, and CSS, not Expo, MCP, Convex or AI. Do not publish
publicly, copy views into Tony, or force Tony mobile onto FinApp's incompatible RN version.

Render with synthetic fixtures in a fresh browser consumer at 280, 320, 390, 768, 1440 pixel widths,
including constrained widget cells; light/dark/custom accents and fonts, long localized values,
partial/empty-filtered/revoked states, keyboard focus, and real screenshot comparisons with
FinApp's Activity/Home. Existing native transaction row is unchanged; a native normal widget is
a separate compatibility milestone.
