# Versioning

FinApp has four independently versioned components plus a product version that names a set of
components that shipped together.

| Component | Version lives in                | Released by                  |
| --------- | ------------------------------- | ---------------------------- |
| Product   | `version.json` → `version`      | a release (tags `finapp-vX`) |
| Web       | `components.web`                | Vercel production deploy     |
| Mobile    | `components.mobile` + `build.*` | EAS build / store submission |
| UI        | `components.ui`                 | used by web and mobile       |
| Backend   | `components.backend`            | Deploy Convex workflow       |

`version.json` is the **only** file edited by hand (or by the scripts). Everything else is
generated and checked in CI (`bun run version:check`):

- root, admin, docs, MCP, and widgets package versions and the ChatGPT plugin version use the
  product version; web, mobile, UI, and UI showcase package versions use their respective
  component versions
- `apps/mobile/app.json` version, `android.versionCode`, `ios.buildNumber` (and `app.config.js`
  reads `version.json` directly at build time)
- `convex/shared/version.ts` — `PRODUCT_VERSION`, `COMPONENT_VERSIONS`, `BUILD_NUMBERS`,
  `BACKEND_INFO`

## Day to day

```sh
bunx changeset                       # in a PR: which packages changed, patch/minor/major
bun run version:bump backend minor   # backend changes (not a workspace package)
```

## Cutting a release

```sh
bun run version:release              # apply changesets → adopt into version.json → regenerate
bun run version:bump product minor   # name the product release
bun run version:build android        # only when shipping a new store build without a version bump
```

Merge to `main`. The **Release** workflow tags `finapp-v…`, `web-v…`, `mobile-v…`, `ui-v…`,
`backend-v…` and publishes a GitHub release from the `CHANGELOG.md` section, attaching the root
`version.json` (as committed at the tag), its `version.json.sha256` checksum, and GitHub build
provenance attestations for both files. Verify them locally with `sha256sum -c version.json.sha256`
and `gh attestation verify <file> --repo NeerajCodz/FinApp`.

## Convex production deployment

The **Deploy Convex** workflow deploys the root Convex backend on every push to
`main` (including merged pull requests) and on manual `workflow_dispatch` runs
against `main`, independently of release tags and frontend or APK builds. It uses
the pinned Bun version and frozen lockfile.

Before deploying, an isolated `verify` job runs without production deploy
credentials and validates `bun run version:check`, `bun run typecheck:mobile`
(covering `convex/**/*.ts`), `bun run test:convex`, and dry-run Convex codegen
(`bunx convex codegen --system-udfs --dry-run --typecheck disable`). Only when
`verify` succeeds does the `deploy` job run with `CONVEX_DEPLOY_KEY`. Production
deployments are serialized, and superseded commits are skipped.

One-time setup:

1. In the Convex dashboard, select the FinApp production deployment and generate
   a production deploy key under deployment settings.
2. In GitHub, go to Settings → Secrets and variables → Actions and add a repository
   secret named `CONVEX_DEPLOY_KEY` containing that key.
3. Merge the workflow, or run Actions → Deploy Convex → Run workflow on `main`.

Keep runtime environment variables in the Convex production deployment settings.
Do not use a preview key, commit the production key, or expose it to PR jobs.
For a failed deployment, run the workflow against the latest `main` after fixing
the error. This workflow does not execute data migrations explicitly.

## Android APKs

Android builds ship only when approved: run the **Android APKs** workflow (Actions → Android APKs
→ Run workflow, optionally with a version). It builds every EAS profile and attaches these files to
the `finapp-v<version>` release:

- `finapp-v1_8_0.apk`: universal
- `finapp-v1_8_0-arm64-v8a.apk`, `-armeabi-v7a.apk`, `-x86_64.apk`, `-x86.apk`: one per architecture
- `SHA256SUMS.txt`

It also publishes GitHub build provenance attestations for the five APKs and `SHA256SUMS.txt`,
verifiable with `sha256sum -c SHA256SUMS.txt` and
`gh attestation verify <file> --repo NeerajCodz/FinApp`.

It needs the `EXPO_TOKEN` repository secret.

## Release history

Shipped manifests aren't kept in the repo. Every product release carries its `version.json`:

```
https://github.com/NeerajCodz/FinApp/releases/download/finapp-v<product>/version.json
```

List them all with `gh release list` or the releases API, then fetch
`finapp-v*/version.json`.

## SemVer rules

| Change                                    | Bump  |
| ----------------------------------------- | ----- |
| Bug fix, copy or style fix                | patch |
| New feature, new backward-compatible API  | minor |
| Removed/renamed API, breaking data change | major |

## Backend compatibility

`api.system.info` (and `GET /version` on the Convex site) returns `BACKEND_INFO`:
backend `version`, `apiVersion`, `schemaVersion`, `minimumMobileVersion`, `minimumWebVersion`.

- Mobile builds older than `minimumMobileVersion` show an **Update** notice.
- Web tabs older than `minimumWebVersion` show a **Reload** banner.
- Raise `apiVersion` for breaking client/server contract changes and `schemaVersion` for
  database shape changes; prefer backward-compatible, staged migrations (a backend rollback
  does not undo a migration).

The About screens (web `/about`, mobile About) list every version, the build, commit and
environment, with a diagnostics copy/share action for support.
