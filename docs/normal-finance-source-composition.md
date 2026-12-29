# Normal transaction and group expense source composition

Tracking #538, #515, #516, #529 and #537; Tony #425/#427. This is a
normal read-only UI source composition, not a provider integration,
installed package, build, grant, native release, or runtime result.

The actual corrected transaction source is
`b08737e2ac95cdcd04783f343478ce82b6ba0d0c` (#529), including #516
`dec90f3d95af65e091edb003cecd0dd4ec7c085b` and canonical #518
`20ca196bbf1bafe034534e191a07e30e02bd2a36`. The actual corrected group
source is `4bcedc27304475d62c37402932b8a794ceb04f81` (#537), including
#536 `d67540478727674b8ca5c90346bd7add9c5f2964` and #524
`8ef7836f2f89d1310759edbca349183c663b2c22`. Do not substitute the
older #524 model or historical transaction bytes. The new manifest
consists only of additive direct group model and expense web exports
and local component CSS side-effect entries on top of #529. The actual
two shared helper files are byte-identical. No registry expansion,
broad operational barrel, dependency/version/lock change or hidden
override of existing app row behavior. Exact original transaction and
group wrapper tests must run independently as well as the composition.

## Source and installed consumer boundaries

Existing direct paths remain `@finapp/ui/widgets/catalog`,
`@finapp/ui/widgets/web`, `@finapp/ui/widgets/transactions/model`,
and `@finapp/ui/finance/money`. The direct additions are
`@finapp/ui/widgets/groups/model` and
`@finapp/ui/widgets/groups/expenses/web`. The catalog remains the
previous transaction-only registry. The group view does not import the
operational GroupSettleParts JS, only the actual shared row content and
its CSS. The group has no action callback; an optional existing
transaction callback can be a local synthetic test double. All fixture
data is synthetic, and neither view grants or shares authority.

The public money wrapper uses the actual repository's #518 exact
canonical `convex/shared/money.ts` through the existing #516
`@convex/shared/money` source resolver. For the real source compiler
and web Vitest, use the checked-in FinApp package/config resolution,
not a new alias or replacement. A sterile installed package will
require separately reviewed exact canonical source relocation and
new provenance/target coverage; the workspace alias is not installed
package proof. No external provider/auth, account data, MCP, AI,
finance actions, payment, ledger mutation or positive Tony route.

The historic #515 transaction-only stager is deliberately pinned to
old #516 source and manifest. Its previous local archive SHA256
`c94883a9463eceb0b3a998ab9574a5d3e9ac3ea4ca08fc35043baba6c30fb936`
must stay byte-for-byte unchanged; the newer manifest and #529 widget
bytes are expected to fail those old pins. Do not repin, bypass the
check, package this workspace alias as-is, or label source tests
as installed-consumer success.

## Verification gates (pending until genuinely executed)

1. Exact source trees, nonconflicting copied blobs, additive manifest
   and CSS closure; pure independent model/presenter, canonical money,
   token and original regression tests using actual pinned FinApp
   Bun 1.3.14 and Vitest. Scratch tests using another runner are
   diagnostic only. Retain both raw model authority boundaries and
   separate positive/negative amount presentation, real current
   membership/roster, selection/window/generation and no group IDs.
2. Actual frozen dependency install, package TypeScript and test
   typecheck, existing original transaction/group real SSR/mount tests
   and new simultaneous public source export React tests. Source
   fixtures use existing workspace resolution, not mocked module
   paths. A missing compiler/dependency/runtime is an explicit
   blocker; no fixture passes may be relabeled as a build.
3. Only after genuine source package validation, review a distinct new
   narrow portable archive/export/CSS/peer closure with independent
   provenance and exact installed/extracted bytes checks. Reuse the
   established verification method without altering the old archive.
   No package publication, repin or registry upload here.
4. Use an isolated real Next web consumer with actual Tony-style host
   dependencies, no dotenv, real data, provider traffic, same-origin
   API or service workers; actual React/DOM singleton, actual
   source transpilation, SSR, production build and browser. Verify
   default light and dark alongside scoped independent accents,
   fonts, actual CTA/pending state, neutral semantic colors,
   no group actions/IDs, host styling unchanged, 360/390/430 and
   wider layouts, actual matched screenshots only. Desktop renderer
   is a separate web-build gate. Current Tony mobile
   Expo52/React18/RN0.76 does not satisfy FinApp's React19/RN0.86
   peer constraints; do not force native compatibility or render
   web DOM as native UI. No positive group broker route is implied.

This source composition intentionally excludes every unrelated held
presenter and the historic artifact stager. If these material gates
cannot run, preserve the exact source and report the blocker rather
than emitting an unverified artifact or expanding the registry.
