# FinApp UI showcase (`@finapp/ui-showcase`)

A documentation and playground site for the FinApp component library. Everything on it is the
real `@finapp/ui` and `@finapp/widgets` source, rendered live on the FinApp theme tokens.

## What's in it

| Route                   | Content                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `/`                     | Overview, live sample, counts, maturity summary, catalog                           |
| `/docs/getting-started` | Linking the workspace package, Next config, styles, fonts and ThemeProvider        |
| `/components`           | Explorer with search and category and maturity filters                             |
| `/components/[slug]`    | Live preview (light, dark, phone width), props playground, API table, a11y, native |
| `/blocks`               | Composed finance blocks with mock data (dashboard, transactions, budgets, splits…) |
| `/charts`               | Chart palette and every `@finapp/ui/charts` and `@finapp/ui/analytics` chart       |
| `/widgets`              | Every MCP App widget in a sandboxed iframe, sample or empty, light or dark         |
| `/icons`                | FinApp icon set with weights, web icons in use, category emoji                     |
| `/illustrations`        | Token-driven scenes, colour roles, the WebGL coin and the avatar set               |
| `/theme`                | Theme customizer: accent, mode and density preview, contrast, CSS/JSON export      |
| `/native`               | React Native hub: parity table with props, native-only exports, feature modules    |

Press `⌘K` / `Ctrl K` (or `/`) anywhere to search; recent searches are kept in `localStorage`.

## Develop

```bash
bun run dev:ui        # http://localhost:3100
bun run build:ui
bun run test:ui       # vitest: catalog coverage, playground, maturity, search, theme, toc…
bun run typecheck:ui
```

## Adding to the catalog

1. Add an entry to `lib/catalog.ts` (slug, exports, category, props, a11y notes).
2. Add a demo in `demos/` under the same slug with `code`, `Preview` and, if the props
   playground derives controls for it, a `Playground`.
3. `lib/catalog.test.ts` fails when an export of `@finapp/ui/web` or `@finapp/ui/charts` is
   undocumented, and `lib/playground.test.ts` fails when a derived playground has no demo.

Maturity badges are derived, not hand-written: an export used by a product screen is **stable**,
one with web and native builds but no screen yet is **beta**, and a web-only unused one is
**alpha**. `lib/maturity.test.ts` rescans `apps/web` and the shared screens to keep the list
honest.

## Deploying (Vercel)

This app is its own Vercel project, separate from `apps/web`:

- **Root directory:** `apps/ui`
- **Framework preset:** Next.js
- **Install command:** `bun install` (run from the repo root by Vercel's monorepo support)
- **Build command:** `bun run build`
- **Include files outside the root directory:** enabled (the app imports `packages/*`,
  `convex/` domain helpers and the web app's shared stylesheets).

Vercel Web Analytics and Speed Insights are wired in `app/layout.tsx`; enable both in the
project settings. No environment variables are required: the site talks to no backend.
