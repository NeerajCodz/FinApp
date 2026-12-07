# FinApp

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
| docs                 | Development, MCP, and release guides                                   |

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

Run the checks needed for the part you changed:

```sh
bun run typecheck
bun run lint
bun run test
bun run format:check
bun run expo:doctor
```

The aggregate **bun run validate** runs all of these checks plus the version consistency check. Tests are also available per app with **bun run test:web**, **bun run test:ui**, and **bun run --cwd apps/mobile test**.

## Brand assets

Use the F-only Finapp mark from **assets/logo**. The primary mark is volt **#B7FF4A** on black. The admin mark reverses those colors: black F on a volt background. Web and mobile use shared mark variants; native app icons also include Android adaptive and monochrome assets. The editable source is linked from [assets/logo/README.md](assets/logo/README.md).
