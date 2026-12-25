# FinApp

![Finapp — Money, without the mental load](assets/banner/github-readme-hero-1600x800.png)

FinApp is a personal finance app for the web and mobile. It brings accounts, transactions, category limits, goals, shared group expenses, and collaborative transaction Lists into one workspace.

## What it includes

- Accounts, categories, recurring transactions, savings goals, and analytics.
- Groups for shared expenses, balances, settlements, chat, and invitations.
- Lists for collecting transactions, with owner-managed sharing, viewer and editor permissions, expiring links, archive, and recoverable Trash.
- Offline-first finance records on web and mobile, with durable sync when a connection returns.
- FinAI and a remote MCP server for AI clients. Access follows the signed-in user’s permissions and the scopes they approve.
- A shared design system and finance screens for web and React Native.

## Repository map

| Path                 | Purpose                                                                |
| -------------------- | ---------------------------------------------------------------------- |
| apps/web             | Next.js web app, public site, signed-in finance app, and MCP dashboard |
| apps/mobile          | Expo and React Native app                                              |
| apps/admin           | Staff console                                                          |
| apps/docs            | Public developer and API documentation                                 |
| apps/ui              | Interactive component and widget showcase                              |
| packages/ui          | Shared theme, components, and finance screens                          |
| packages/mcp         | MCP server contracts and tool registry                                 |
| packages/widgets     | MCP App widgets                                                        |
| convex               | Backend schema, functions, auth, and public API                        |
| integrations/chatgpt | ChatGPT connector package files                                        |
| assets/logo          | Approved brand assets and exported logo variants                       |
| assets/banner        | Web banners, README artwork, and social preview exports                |
| assets/poster        | Product posters and campaign artwork                                   |
| assets/marketing     | Social, mobile-promo, and marketing exports                            |
| assets/manifest.json | Export catalog for the 75 source artboards                             |
| docs                 | Development, MCP, and release guides                                   |
| apps/web/public/og   | Web Open Graph preview image                                           |

## Quick start

Requirements: Bun 1.3.14, Docker, and Docker Compose. Install dependencies and start the full local stack:

```sh
bun install
cp docker.env.example .env
bun run dev
```

The default local services are:

- Web app: http://localhost:3000
- Convex backend: http://localhost:2608
- Convex dashboard: http://localhost:2611
- Mobile Metro server: http://localhost:2609

The first start downloads the Convex and app images. Keep the Compose terminal open while developing. Stop the stack with:

```sh
bun run compose:down
```

The Compose setup is a local development environment. Do not put production credentials in the root .env file.

## Run one app

Start local Convex and its dashboard first with **bun run dev:convex**, then start the app you need:

| Command                         | App                             |
| ------------------------------- | ------------------------------- |
| bun run dev:web                 | Web app                         |
| bun run dev:admin               | Admin console on port 3001      |
| bun run dev:docs                | Documentation site on port 3001 |
| bun run dev:ui                  | UI showcase on port 3100        |
| bun run --cwd apps/mobile start | Expo development server         |
| bun run widgets:preview         | MCP widget preview              |

Admin and docs both use port 3001 by default; run them separately or configure a different port.

The web app needs **NEXT_PUBLIC_CONVEX_URL**. The native app needs **EXPO_PUBLIC_CONVEX_URL** and **EXPO_PUBLIC_CONVEX_SITE_URL**. Add local values to the app’s ignored environment file. The checked-in examples are **.env.example** and **docker.env.example**. See [Development](docs/DEVELOPMENT.md) for full setup and individual app instructions.

To use Expo Go over a tunnel, run this from the mobile app:

```sh
cd apps/mobile
bunx expo start --go --tunnel
```

Expo Go uses a compatibility storage path; installed EAS builds use SQLCipher. See [the mobile guide](apps/mobile/README.md).

## Documentation

- [Development setup and workflows](docs/DEVELOPMENT.md)
- [Web app](apps/web/README.md)
- [Mobile app](apps/mobile/README.md)
- [Admin console](apps/admin/README.md)
- [Developer docs site](apps/docs/README.md)
- [UI showcase](apps/ui/README.md)
- [Shared UI package](packages/ui/README.md)
- [MCP server and AI tools](docs/MCP_GUIDE.md)
- [MCP package](packages/mcp/README.md)
- [MCP widgets](packages/widgets/README.md)
- [ChatGPT connector package](integrations/chatgpt/README.md)
- [Versioning and releases](docs/versioning.md)
- [Logo assets and usage](assets/logo/README.md)

## Quality checks

Run the full CI-parity validation suite on any clean checkout (no manual `.env` required):

```sh
bun run validate
```

Or run individual checks for the part you changed:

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
```

`bun run validate` runs all of these checks plus `docker compose config --quiet` (pass `bun run validate -- --skip-docker-compose` on local machines without Docker). Both `bun run validate` and `bun run expo:doctor` supply non-sensitive fallback `EXPO_PUBLIC_*` defaults when those variables are unset while preserving caller-provided values. Tests are also available per app with **bun run test:web**, **bun run test:ui**, and **bun run --cwd apps/mobile test**. Local commits are guarded by five Lefthook pre-commit checks (`prettier`, `eslint`, `version-check`, `workflow-timeouts`, and `docker-check`; see [Development](docs/DEVELOPMENT.md#pre-commit-hooks)).

## Brand and product artwork

The F-only Finapp mark and its app variants are in [assets/logo](assets/logo/README.md). The primary mark is volt **#B7FF4A** on black. The admin mark reverses those colors: black F on a volt background.

### Product poster

<p align="center">
  <img src="assets/poster/github-readme-product-poster-1000x1400.png" alt="Finapp product poster showing web and mobile finance screens" width="380" />
</p>

The approved banner, poster, and marketing exports are organized under [assets/banner](assets/banner/README.md), [assets/poster](assets/poster/README.md), and [assets/marketing](assets/marketing/README.md). PNGs are ready to use; SVGs retain scalable vector artwork. The source folders intentionally keep individual exports rather than bundling the same artwork into ZIP files.

The web app uses the 1200 × 630 Open Graph image from `apps/web/public/og/finapp-open-graph.png`. Open Graph and Twitter large-image metadata are defined in `apps/web/app/layout.tsx`.
