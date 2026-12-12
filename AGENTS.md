# Repository Guidelines for Agents and Contributors

This repository is a Bun monorepo (`bun@1.3.14`) with workspaces under `apps/` and `packages/`, plus a Convex backend under `convex/`.

## Setup

Install dependencies using the frozen lockfile:

```sh
bun install --frozen-lockfile
```

## Local Validation Commands

These commands match `.github/workflows/ci.yml` and `package.json`.

### Backend Pre-Deploy Verification (`Deploy Convex`)

Run the same checks executed by the isolated `verify` job in `.github/workflows/convex-deploy.yml` before pushing or merging Convex backend changes:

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

### Full validation suite

Run lint and full validation checks matching `.github/workflows/ci.yml` before opening or updating a pull request:

```sh
bun run lint
bun run validate
```

- `bun run lint`: Runs ESLint across `apps/*`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`. Generated Convex files in `convex/_generated/**` are ignored in `eslint.config.mjs`.
- `bun run validate`: Runs the full local validation suite: `version:check`, `typecheck`, `test`, `lint`, `format:check`, and `expo:doctor`.

### Individual CI check jobs

- **Version consistency** (`checks` job):

  ```sh
  bun run version:check
  ```

- **Formatting** (`checks` job):

  ```sh
  bun run format:check
  ```

- **Docker Compose config** (`checks` job):

  ```sh
  docker compose config --quiet
  ```

- **Expo doctor** (`checks` job):

  ```sh
  EXPO_PUBLIC_CONVEX_URL=https://keen-corgi-894.convex.cloud \
  EXPO_PUBLIC_CONVEX_SITE_URL=https://keen-corgi-894.convex.site \
  EXPO_PUBLIC_APP_ENV=production \
  bun run expo:doctor
  ```

- **Convex codegen** (`checks` job):

  When `CONVEX_DEPLOYMENT` is configured:

  ```sh
  bunx convex codegen
  ```

  When `CONVEX_DEPLOYMENT` is unset (local dry-run):

  ```sh
  bunx convex codegen --system-udfs --dry-run --typecheck disable
  ```

- **Typecheck** (`typecheck` job — all 7 workspaces):

  ```sh
  bun run typecheck
  ```

  Per-workspace scripts: `bun run typecheck:mobile`, `bun run typecheck:web`, `bun run typecheck:admin`, `bun run typecheck:widgets`, `bun run typecheck:mcp`, `bun run typecheck:ui`, `bun run typecheck:docs`.

- **Lint** (`lint` job — all 8 workspaces):

  ```sh
  bun run lint
  ```

- **Tests** (`test` matrix job):

  ```sh
  bun run test
  ```

  Individual test suites:

  ```sh
  bun run --cwd apps/mobile test
  bun run test:web
  bun run test:ui
  ```

### Next.js app builds (`build` matrix job)

Run all four Next.js production builds (`web` and `admin` require `NEXT_PUBLIC_CONVEX_URL`):

```sh
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:web
bun run build:docs
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608 bun run build:admin
bun run build:ui
```
