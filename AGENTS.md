# FinApp Agent & Contributor Guide

This repository is a Bun monorepo (`bun@1.3.14`). Workspace-specific instructions live in nested `AGENTS.md` files under `apps/` when present.

## Pre-commit Hooks (Lefthook)

Local Git pre-commit hooks are managed by [Lefthook](https://lefthook.dev/) (`lefthook.yml`) and are installed automatically via the root `prepare` script when you run `bun install` in a local Git clone.

- Hook installation is automatically skipped when `CI` is set or when `.git` is absent (for example, inside Docker builds).
- On every `git commit`, Lefthook runs strict checks in parallel on staged files only:
  - **Prettier**: `bunx prettier --check {staged_files}` (honoring `.prettierrc.json` and `.prettierignore`).
  - **ESLint**: `bunx eslint --max-warnings=0 --no-warn-ignored {staged_files}` (honoring `eslint.config.mjs`).
  - **Version sync**: `bun run version:check` whenever `version.json`, any `package.json`, `apps/mobile/app.json`, `convex/shared/version.ts`, or `integrations/chatgpt/plugin.json` is staged.
- Hooks never auto-format or auto-stage files. If a check fails, fix the reported issue (or run `bun run version:sync` for version mismatches) and stage the updated files before committing again. Do not bypass hooks with `--no-verify`.

Run the pre-commit hooks manually against currently staged files at any time:

```sh
bunx lefthook run pre-commit
```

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

The pre-commit hooks cover staged files. Run the full repository checks before opening or updating a pull request:

```sh
bun run lint
bun run format:check
bun run version:check
bun run validate
```

- `bun run lint`: Runs ESLint across `apps/*`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`. Generated Convex files in `convex/_generated/**` are ignored in `eslint.config.mjs`.
- `bun run validate`: Runs `version:check`, `typecheck`, `test`, `lint`, `format:check`, and `expo:doctor` across the workspace.
