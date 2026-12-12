# AGENTS.md

Instructions for developers and coding agents working in the FinApp repository.

## Prerequisites

- **Bun**: `1.3.14` (pinned in `package.json` and `.github/workflows/ci.yml`)
- Install workspace dependencies with a frozen lockfile:

```sh
bun install --frozen-lockfile
```

## Local CI Validation

Every pull request, push to `main`, production Convex deployment (`.github/workflows/convex-deploy.yml`), and GitHub release (`.github/workflows/release.yml`) runs the reusable `validate` job in `.github/workflows/ci.yml`. Reproduce all CI checks locally before opening or merging a pull request.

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

### 2. App builds

CI builds all four frontend/docs/showcase applications:

```sh
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:web
bun run build:docs
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:admin
bun run build:ui
```

### 3. Docker Compose validation

Validate `docker-compose.yml`:

```sh
docker compose config --quiet
```

### 4. Convex codegen validation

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

`bun run lint` checks `apps/*`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`; generated Convex files are ignored.
