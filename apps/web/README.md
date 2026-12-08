# Web app

The Next.js app contains the public site, account flows, signed-in finance workspace, and the FinApp MCP dashboard and OAuth routes. It uses Convex for live data and shared screens and design tokens from **@finapp/ui**.

## Run locally

Start the local Convex backend with **bun run dev:convex**, then configure the web app and run it:

```sh
# apps/web/.env.local
NEXT_PUBLIC_CONVEX_URL=http://127.0.0.1:2608

# repository root
bun run dev:web
```

The app listens on port 3000. The full Docker Compose workflow is in the [development guide](../../docs/DEVELOPMENT.md).

## Main areas

- The public landing page and welcome experience.
- Authentication, verification, password recovery, and onboarding.
- Accounts, transactions, categories, goals, groups, and collaborative Lists.
- The MCP workspace, OAuth consent, and public shared-list route.
- About and release information.

Finance records use the web offline store and sync outbox. Owner checks and other server-controlled access rules remain enforced by Convex.

## Brand assets

The primary F mark is served from **public/brand/finapp-logo-black.svg**. The transparent version is also available there. Approved source exports and the inverse admin mark are documented in the repository’s [logo guide](../../assets/logo/README.md).

## Checks

```sh
bun run typecheck:web
bun run test:web
bun run build:web
```

Run these from the repository root. Environment variables and secrets must stay in local ignored files or the deployment secret manager.
