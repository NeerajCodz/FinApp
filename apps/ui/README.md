# UI showcase

**@finapp/ui-showcase** is a documentation and playground app for the real **@finapp/ui** and **@finapp/widgets** source. It runs the shared FinApp theme and uses fictional data for demos.

## Areas

| Route                              | Contents                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------- |
| /                                  | Overview and catalog                                                                |
| /docs/getting-started              | Package setup, styles, fonts, and ThemeProvider                                     |
| /components and /components/[slug] | Searchable component catalog, live preview, props, accessibility, and native parity |
| /blocks                            | Composed finance examples                                                           |
| /charts                            | Chart and analytics components                                                      |
| /widgets                           | MCP widget previews                                                                 |
| /icons                             | FinApp icons and category emoji                                                     |
| /illustrations                     | Token-driven scenes and avatars                                                     |
| /theme                             | Theme, density, contrast, and export tools                                          |
| /native                            | Native component catalog and parity                                                 |

Use **Ctrl+K** or **/** to search; recent searches are stored in local storage.

## Develop

```sh
bun run dev:ui
bun run build:ui
bun run typecheck:ui
bun run test:ui
```

The showcase runs on port 3100. Add catalog entries in **lib/catalog.ts** and a matching demo under **demos/**. Keep props and accessibility notes accurate. Catalog tests check exported components and usage-based maturity labels.

## Vercel

Deploy the showcase separately with **apps/ui** as the project root, Next.js, **bun install**, and **bun run build**. The build reads shared workspace code outside the app root. No backend environment variable is required.
