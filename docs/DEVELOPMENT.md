# Development guide

This guide covers local setup, app workflows, backend changes, and release steps for the FinApp monorepo.

## Requirements

- Bun 1.3.14, as declared by the root package manifest.
- Docker and Docker Compose for the complete local stack.
- A Convex deployment URL for standalone web or mobile development.
- Xcode or Android Studio only when building or running a native device simulator.

Install the pinned workspace dependencies from the repository root (this also installs the Lefthook Git pre-commit hooks automatically in local clones; hook installation is skipped when `CI` is set or `.git` is absent):

```sh
bun install
```

## Start the local stack

Compose starts Convex, its dashboard, the Next.js app, and Expo development server. Copy the example to Compose’s default environment file and start:

```sh
cp docker.env.example .env
bun run dev
```

Defaults are web at port 3000, Convex at 2608, the Convex dashboard at 2611, and Expo Metro at 2609. The mobile service uses Expo development-client mode. Run **bun run compose:down** to stop the stack; Compose-managed data remains in its named volume.

## Run individual apps

Start only the backend services with **bun run dev:convex**. Then use one of these commands from the repository root:

| Command                         | App                   | Default port    |
| ------------------------------- | --------------------- | --------------- |
| bun run dev:web                 | Web app               | 3000            |
| bun run dev:admin               | Admin console         | 3001            |
| bun run dev:docs                | Documentation site    | 3001            |
| bun run dev:ui                  | UI showcase           | 3100            |
| bun run --cwd apps/mobile start | Expo Metro            | 8081            |
| bun run widgets:preview         | Widget preview server | Script-selected |

Admin and docs share port 3001, so start one at a time unless you change its port.

For standalone web development, set **NEXT_PUBLIC_CONVEX_URL** in **apps/web/.env.local**. For native development, set **EXPO_PUBLIC_CONVEX_URL** and **EXPO_PUBLIC_CONVEX_SITE_URL** in the mobile app environment. The root **.env.example** documents the deployment-oriented variables; **docker.env.example** gives local Compose defaults. Keep real secrets and local environment files out of commits.

Expo Go can use a public tunnel:

```sh
cd apps/mobile
bunx expo start --go --tunnel
```

Sign in to Expo CLI and Expo Go with the same Expo account. Expo Go does not load EAS Updates or SQLCipher. Installed native builds use the encrypted SQLite database and the production EAS update channel. See [the mobile app guide](../apps/mobile/README.md).

## Workspace map

- **apps/web** owns web routes, public landing pages, and the MCP connection workspace.
- **apps/mobile** owns native routes and device integrations.
- **apps/admin** is the staff console. Its privacy boundaries are documented in **apps/admin/PRIVACY.md**.
- **apps/docs** renders the developer and API documentation.
- **apps/ui** showcases the shared UI and widget packages.
- **packages/ui** contains tokens, primitives, shared finance experiences, and platform-specific web/native exports.
- **packages/mcp** defines MCP protocol and authorization behavior. **packages/widgets** contains the interactive MCP Apps.
- **convex** contains backend schema, queries, mutations, actions, auth, migrations, and public API routes.

Prefer shared domain and presentation code in its owning package. Keep web and native implementations aligned, but use the platform-specific entrypoints exported by **@finapp/ui**.

## Lists and access rules

Lists are separate collections of existing transactions. A list owner controls visibility settings, membership, share links, and lifecycle actions. An editor can contribute or remove their own transactions; the owner can remove contributed transactions and manage list settings. View access does not grant writes. Anonymous access applies to public view links, while username-based sharing requires sign-in. List deletion moves the list to the owner’s recoverable Trash and leaves the transactions intact. Shared non-owners can archive or remove a list from their own directory.

Use the list APIs and shared permission helpers in **convex** rather than duplicating authorization checks in a UI or AI tool. MCP and FinAI actions must use the same server-side rules as app requests.

## Data and backend changes

- Schema and function source live under **convex**. Keep reads bounded and validate all mutation inputs.
- Finance records use the offline-first local store on web and mobile; server-owned sharing, membership, auth, and security operations require a live connection.
- Add migrations for stored schema changes and preserve the documented rollout order. Do not assume a backend rollback reverses a migration.
- MCP deployments use separate client and backend audiences. Follow [the MCP deployment guide](MCP_GUIDE.md) for OAuth and key setup.
- Do not commit deployment URLs that are private, tokens, API keys, or signing keys.

## Commands

```sh
bun run version:check
bun run workflows:check-timeouts
bun run docker:check
bun run convex:validate
bun run expo:doctor
bun run typecheck
bun run lint
bun run test
bun run format:check
bun run validate
```

The aggregate **bun run validate** runs the unified CI-parity validation runner (`scripts/validate.mjs`), covering version consistency, workflow timeout policy, `docker compose config --quiet`, Dockerfile workspace manifests, Convex codegen validation (`bunx convex codegen` when `CONVEX_DEPLOYMENT` is set, otherwise dry-run offline codegen), Expo Doctor, all workspace typechecks, tests, ESLint (including root `eslint.config.mjs`), and Prettier. Both **bun run validate** and **bun run expo:doctor** supply non-sensitive fallback `EXPO_PUBLIC_*` defaults when those variables are unset so they work on a clean checkout without a `.env` file while preserving caller-provided values. On local machines without Docker installed, pass `bun run validate -- --skip-docker-compose` (disallowed when `CI` is set). Focused commands are available in the root **package.json**, including **typecheck:web**, **typecheck:mobile**, **typecheck:admin**, **typecheck:ui**, **typecheck:mcp**, and **typecheck:widgets**.

### Pre-commit hooks

Running `bun install` in a local Git clone executes the root `prepare` script and installs Lefthook hooks from **lefthook.yml** (hook installation is skipped automatically when `CI` is set or `.git` is absent). On commit, Lefthook runs five strict staged-file checks in parallel:

- **Prettier**: `bunx prettier --check {staged_files}`
- **ESLint**: `bunx eslint --max-warnings=0 --no-warn-ignored {staged_files}`
- **Version sync**: `bun run version:check` when `version.json`, any `package.json`, `apps/mobile/app.json`, `convex/shared/version.ts`, or `integrations/chatgpt/plugin.json` is staged (run `bun run version:sync` if derived files are stale)
- **Workflow timeouts**: `bun run workflows:check-timeouts` when `.github/workflows/*.{yml,yaml}` is staged
- **Docker workspace manifests**: `bun run docker:check` when `infra/docker/**`, `package.json`, or `**/package.json` is staged

To run the pre-commit checks manually on staged files before committing:

```sh
bunx lefthook run pre-commit
```

For full-repository parity with CI before opening a pull request, run `bun run lint`, `bun run format:check`, `bun run version:check`, or `bun run validate`.

## Versioning and release

The product version is **version.json**. Changesets record shipped web, mobile, and UI package changes; the backend version is updated through the version script. Use:

```sh
bunx changeset
bun run version:bump backend patch
bun run version:check
```

For the full release process, build numbers, generated files, and compatibility policy, see [Versioning](versioning.md). This repository is currently at product version 1.13.4.
