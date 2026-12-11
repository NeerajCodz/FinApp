# FinApp Agent Guidelines

## Local Quality Checks

Run lint and validation checks locally before opening or updating a pull request:

```sh
bun run lint
bun run validate
```

- `bun run lint` runs ESLint across `apps/*`, `packages/*`, `convex/`, `tests/`, and `scripts/` with `--max-warnings=0`. Generated Convex files in `convex/_generated/**` are ignored in `eslint.config.mjs`.
- `bun run validate` runs the full local validation suite: `version:check`, `typecheck`, `test`, `lint`, `format:check`, and `expo:doctor`.
