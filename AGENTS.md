# AGENTS.md

Instructions for developers and coding agents working in the FinApp repository. Workspace-specific instructions live in nested `AGENTS.md` files under `apps/` when present.

## Prerequisites

- **Bun**: `1.3.14` (pinned in `package.json` and `.github/workflows/ci.yml`)
- Install workspace dependencies with a frozen lockfile:

```sh
bun install --frozen-lockfile
```

## Pre-commit Hooks (Lefthook)

Local Git pre-commit hooks are managed by [Lefthook](https://lefthook.dev/) (`lefthook.yml`) and are installed automatically via the root `prepare` script when you run `bun install` in a local Git clone.

- Hook installation is automatically skipped when `CI` is set or when `.git` is absent (for example, inside Docker builds).
- On every `git commit`, Lefthook runs strict checks in parallel on staged files only:
  - **Prettier**: `bunx prettier --check {staged_files}` (honoring `.prettierrc.json` and `.prettierignore`).
  - **ESLint**: `bunx eslint --max-warnings=0 --no-warn-ignored {staged_files}` (honoring `eslint.config.mjs`).
  - **Version sync**: `bun run version:check` whenever `version.json`, any `package.json`, `apps/mobile/app.json`, `convex/shared/version.ts`, or `integrations/chatgpt/plugin.json` is staged.
  - **Workflow timeouts**: `bun run workflows:check-timeouts` whenever `.github/workflows/*.{yml,yaml}` is staged.
  - **Docker workspace manifests**: `bun run docker:check` whenever `infra/docker/**`, `package.json`, or `**/package.json` is staged.
- Hooks never auto-format or auto-stage files. If a check fails, fix the reported issue (or run `bun run version:sync` for version mismatches) and stage the updated files before committing again. Do not bypass hooks with `--no-verify`.

Run the pre-commit hooks manually against currently staged files at any time:

```sh
bunx lefthook run pre-commit
```

## Local CI Validation

Every pull request and push to `main` or `prod` runs `.github/workflows/ci.yml` once (`checks`, `typecheck`, `lint`, `test`, `build`, and `docker` in parallel, aggregated by the `validate` job). On `prod` pushes, production Convex deployment (`.github/workflows/convex-deploy.yml`) and GitHub release tagging/publishing (`.github/workflows/release.yml`) chain after `CI` succeeds via `workflow_run` instead of re-running `ci.yml`; manual `workflow_dispatch` runs of either workflow still invoke `./.github/workflows/ci.yml` via their `validate` job and require `refs/heads/prod`. Manual Android APK builds (`.github/workflows/android-release.yml`) also require `refs/heads/prod` on both `build` and `publish` and attest build provenance before uploading release assets. Use the manual `.github/workflows/promote-prod.yml` workflow to open or update a `main` → `prod` promotion pull request. Reproduce all CI checks locally before opening or merging a pull request.

### 1. Core validation suite

Run all core checks together on any clean checkout (no manual `.env` required):

```sh
bun run validate
```

`bun run validate` invokes `scripts/validate.mjs` and executes the following CI-parity checks in sequence (which can also be run individually, or filtered with `bun run validate -- --only <step>`):

```sh
bun run version:check
bun run workflows:check-timeouts
bun run workflows:check-routing
docker compose config --quiet
bun run docker:check
bun run convex:validate
bun run expo:doctor
bun run typecheck
bun run test
bun run lint
bun run format:check
```

- **Expo doctor fallback defaults**: Both `bun run validate` and standalone `bun run expo:doctor` automatically supply non-sensitive fallback values (`EXPO_PUBLIC_CONVEX_URL=https://keen-corgi-894.convex.cloud`, `EXPO_PUBLIC_CONVEX_SITE_URL=https://keen-corgi-894.convex.site`, `EXPO_PUBLIC_APP_ENV=production`) whenever those variables are unset, while preserving caller-provided values. `apps/mobile/app.config.js` still strictly requires `EXPO_PUBLIC_CONVEX_URL` for real mobile app builds.
- **Docker Compose check**: `docker compose config --quiet` runs by default and is required in CI. On local machines without Docker installed, pass `bun run validate -- --skip-docker-compose` to explicitly skip Compose validation (this flag is rejected when `CI` is set).
- **Convex codegen validation**: `bun run convex:validate` runs `bunx convex codegen` when `CONVEX_DEPLOYMENT` is set, and falls back to `bunx convex codegen --system-udfs --dry-run --typecheck disable` when `CONVEX_DEPLOYMENT` is unset.
- **Typecheck** (`typecheck` matrix job — all 8 workspaces plus `tests/` and `scripts/`): `bun run typecheck` runs every target locally (or per-target: `typecheck:mobile`, `typecheck:web`, `typecheck:admin`, `typecheck:docs`, `typecheck:ui`, `typecheck:packages-ui`, `typecheck:widgets`, `typecheck:mcp`, `typecheck:tests`, `typecheck:scripts`). The four Next.js app targets (`typecheck:web`, `typecheck:admin`, `typecheck:docs`, `typecheck:ui`) run `next typegen` automatically before `tsc --noEmit` so generated `.next/types` route types are checked on clean checkouts.
- **Lint** (`lint` job — all 8 workspaces): `bun run lint` checks `apps/*`, root `eslint.config.mjs`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`, matching the file scope of Lefthook's ESLint hook; generated Convex files in `convex/_generated/**` are ignored in `eslint.config.mjs`. The custom `finapp/no-raw-error-message` rule is enforced at `error` severity across `apps/web/**/*.{ts,tsx}`, `apps/mobile/**/*.{ts,tsx}`, `apps/admin/**/*.{ts,tsx}`, and `packages/ui/src/**/*.{ts,tsx}` (in both `bun run lint` and `bunx lefthook run pre-commit`), requiring UI error translation via `describeSyncError` (or `errorText` in `apps/admin`).
- **Tests** (`test` matrix job): `bun run test`, or run individual suites with `bun run --cwd apps/mobile test`, `bun run test:web`, and `bun run test:ui`.

### 2. App builds (`build` matrix job)

CI builds all four frontend/docs/showcase applications (`web` and `admin` require `NEXT_PUBLIC_CONVEX_URL`):

```sh
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:web
bun run build:docs
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:admin
bun run build:ui
```

### 3. Docker validation (`checks` and `docker` jobs)

Validate `docker-compose.yml`, Dockerfile workspace manifest parity, and build all target stages in `infra/docker/Dockerfile`:

```sh
docker compose config --quiet
bun run docker:check
docker build --target web -f infra/docker/Dockerfile .
docker build --target mobileexpo -f infra/docker/Dockerfile .
docker build --target convex -f infra/docker/Dockerfile .
```

### 4. Convex codegen validation (`checks` job)

Run local dry-run codegen when `CONVEX_DEPLOYMENT` is unset:

```sh
bunx convex codegen --system-udfs --dry-run --typecheck disable
```

When `CONVEX_DEPLOYMENT` is configured in the environment, run full codegen:

```sh
bunx convex codegen
```

### 5. Workflow policy checks (`checks` job)

Verify that every GitHub Actions runner job (`runs-on`) under `.github/workflows/` defines a positive integer `timeout-minutes` value (while reusable workflow caller jobs using `uses` without `runs-on` omit `timeout-minutes`), and verify `main`/`prod` branch routing, `refs/heads/prod` release/deploy guards, read-only top-level permissions, and pre-publish build provenance attestation ordering:

```sh
bun run workflows:check-timeouts
bun run workflows:check-routing
```

### Backend pre-deploy checks

Before pushing or merging Convex backend changes, also run these backend pre-deploy checks locally (all four run in `.github/workflows/ci.yml` as well as in the independent `verify` job that gates production deployment in `.github/workflows/convex-deploy.yml`):

```sh
bun run version:check
bun run typecheck:mobile
bun run test:convex
bunx convex codegen --system-udfs --dry-run --typecheck disable
```

- `bun run version:check`: Verifies all workspace and generated version files match `version.json`.
- `bun run typecheck:mobile`: Typechecks `apps/mobile` and `convex/**/*.ts` (via `apps/mobile/tsconfig.json`).
- `bun run test:convex`: Runs all Convex backend test suites in `tests/convex/` through `apps/mobile/vitest.config.ts`.
- `bunx convex codegen --system-udfs --dry-run --typecheck disable`: Validates Convex function and schema codegen without requiring production deploy credentials.
