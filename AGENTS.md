# AGENTS.md

Instructions for developers and coding agents working in the FinApp repository.

## Prerequisites

- **Bun**: `1.3.14` (pinned in `package.json` and `.github/workflows/ci.yml`)
- Install workspace dependencies with a frozen lockfile:

```sh
bun install --frozen-lockfile
```

## Local CI Validation

Every pull request, push to `main`, production Convex deployment (`.github/workflows/convex-deploy.yml`), and GitHub release (`.github/workflows/release.yml`) runs the reusable `.github/workflows/ci.yml` workflow (`checks`, `typecheck`, `lint`, `test`, and `build` in parallel, aggregated by the `validate` job). Reproduce all CI checks locally before opening or merging a pull request.

### 1. Core validation suite

Run all core checks together:

```sh
bun run validate
```

`bun run validate` executes the following individual checks (which can also be run separately):

```sh
bun run version:check
bun run typecheck
bun run test
bun run lint
bun run format:check
EXPO_PUBLIC_CONVEX_URL=https://keen-corgi-894.convex.cloud \
  EXPO_PUBLIC_CONVEX_SITE_URL=https://keen-corgi-894.convex.site \
  EXPO_PUBLIC_APP_ENV=production \
  bun run expo:doctor
```

- **Typecheck** (`typecheck` job — all 7 workspaces): `bun run typecheck` (or per-workspace: `typecheck:mobile`, `typecheck:web`, `typecheck:admin`, `typecheck:widgets`, `typecheck:mcp`, `typecheck:ui`, `typecheck:docs`).
- **Lint** (`lint` job — all 8 workspaces): `bun run lint` checks `apps/*`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`; generated Convex files in `convex/_generated/**` are ignored in `eslint.config.mjs`.
- **Tests** (`test` matrix job): `bun run test`, or run individual suites with `bun run --cwd apps/mobile test`, `bun run test:web`, and `bun run test:ui`.

### 2. App builds (`build` matrix job)

CI builds all four frontend/docs/showcase applications (`web` and `admin` require `NEXT_PUBLIC_CONVEX_URL`):

```sh
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:web
bun run build:docs
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:admin
bun run build:ui
```

### 3. Docker Compose validation (`checks` job)

Validate `docker-compose.yml`:

```sh
docker compose config --quiet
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

### Backend pre-deploy checks

Before pushing or merging Convex backend changes, also run:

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
