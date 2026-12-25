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

Merge to `main`, then promote `main` to `prod` (see **Promoting `main` to `prod`** below). On
pushes to `prod`, **CI** runs first and the **Release** workflow chains after `CI` succeeds via
`workflow_run` (manual `workflow_dispatch` runs of **Release** on `prod` invoke the reusable **CI**
workflow directly). Once validation succeeds on `prod`, it tags `finapp-v…`, `web-v…`, `mobile-v…`,
`ui-v…`, `backend-v…` and publishes a GitHub release from the `CHANGELOG.md` section, attesting
build provenance before publishing the root `version.json` (as committed at the tag) and its
`version.json.sha256` checksum. Verify them locally with `sha256sum -c version.json.sha256` and
`gh attestation verify <file> --repo NeerajCodz/FinApp`.

## Promoting `main` to `prod`

Production deployments and releases run exclusively from `prod`. Keep `prod` synchronized with
`main` (including hardened CI and release workflows) by running the **Promote to Prod** workflow
(Actions → Promote to Prod → Run workflow, `.github/workflows/promote-prod.yml`). It opens or
updates a `main` → `prod` pull request without pushing directly to `prod`, so CI validates the
promotion pull request and maintainers review and approve changes before production deploys or
releases run.

## Convex production deployment

The **Deploy Convex** workflow runs on `prod` pushes by chaining after **CI** succeeds via
`workflow_run`, and on manual `workflow_dispatch` targeting `prod`, independently of release tags
and frontend or APK builds. Manual `workflow_dispatch` runs invoke the reusable **CI** (`validate`)
workflow before deploying the root Convex backend, using the pinned Bun version and frozen lockfile.
Validation runs without blocking the deploy queue, an isolated `verify` job also runs version
checks, mobile/backend typechecking, Convex tests, and dry-run codegen without the production deploy
key. The `deploy` job waits for both jobs, serializes production deployments, and skips superseded
commits.

One-time setup:

1. In the Convex dashboard, select the FinApp production deployment and generate
   a production deploy key under deployment settings.
2. In GitHub, go to Settings → Secrets and variables → Actions and add a repository
   secret named `CONVEX_DEPLOY_KEY` containing that key.
3. Promote the workflow to `prod`, or run Actions → Deploy Convex → Run workflow on `prod`.

Keep runtime environment variables in the Convex production deployment settings.
Do not use a preview key, commit the production key, or expose it to PR jobs.
For a failed deployment, promote the fix to `prod` and run the workflow against the latest `prod`.
This workflow does not execute data migrations explicitly.

## Vercel production deployments

Vercel's Git integration deploys each site as a separate Next.js project when `prod` advances.
Every project tracks `prod`, disables preview deployments, and includes shared files outside
its application root. The app-level `vercel.json` files also disable automatic builds on
all branches except `prod`. Do not add a second GitHub Actions deploy job for these projects.

| App         | Vercel project | Root directory |
| ----------- | -------------- | -------------- |
| Web         | `finapp`       | `apps/web`     |
| Admin       | `finapp-admin` | `apps/admin`   |
| Docs        | `finapp-docs`  | `apps/docs`    |
| UI showcase | `finapp-ui`    | `apps/ui`      |

Vercel builds and Convex deploys run independently. Verify the latest `prod` commit in
Vercel and the **Deploy Convex** workflow before calling a release live. For a manual
Vercel redeploy, use a clean checkout of the current `prod` commit, link the repository
root to the intended project with `vercel link --project <project> --scope gskneeraj`,
then run `vercel deploy --prod --scope gskneeraj`. Never deploy from a development checkout.

## Android APKs

Android builds ship only when approved: run the **Android APKs** workflow on the `prod` branch
(Actions → Android APKs → Run workflow → Use workflow from `prod`, optionally with a version).
Non-`prod` refs skip `build` and `publish` cleanly. On `prod`, it validates the SemVer version,
builds every EAS profile, verifies each APK's architecture and that all five APKs exist,
checks for the existing `finapp-v<version>` release, and generates `SHA256SUMS.txt`.
It attests build provenance first and attaches these files to the release only
after attestation succeeds:

- `finapp-v1_8_0.apk`: universal
- `finapp-v1_8_0-arm64-v8a.apk`, `-armeabi-v7a.apk`, `-x86_64.apk`, `-x86.apk`: one per architecture
- `SHA256SUMS.txt`

Verify the downloaded assets locally with `sha256sum -c SHA256SUMS.txt` and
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
