# Agent Guidelines

## Local Verification Commands

Run these commands from the repository root with Bun (`bun@1.3.14`) to match `.github/workflows/convex-deploy.yml` and `.github/workflows/ci.yml`:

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

### Full Repository Validation (`CI`)

Run the full validation suite matching `.github/workflows/ci.yml`:

```sh
bun run validate
```

`bun run validate` runs `version:check`, `typecheck`, `test`, `lint`, `format:check`, and `expo:doctor`.
