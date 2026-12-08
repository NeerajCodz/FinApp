# Shared UI package

**@finapp/ui** contains FinApp’s theme tokens, accessible primitives, finance screens, charts, illustrations, chat surfaces, and platform-specific components. Web and native builds share domain presentation while using separate React DOM and React Native implementations.

## Entry points

The package export map in **package.json** selects the React Native implementation for native bundles and the web implementation for browser bundles. Common entry points include:

- **@finapp/ui/web** and **@finapp/ui/native** for platform primitives and providers.
- **@finapp/ui/finance** for shared finance screens and brand components.
- **@finapp/ui/home**, **activity**, **analytics**, **charts**, **chat**, and **support** for their corresponding areas.
- **@finapp/ui/ai** and **@finapp/ui/illustrations** for assistant and visual components.
- **@finapp/ui/mcp** for the MCP dashboard experience.

Design tokens and CSS variables are defined under **src/tokens.ts** and **src/web/styles.css**. Use the shared theme provider and tokens instead of app-specific color or spacing values.

## Brand component

**FinappLogo** has platform-specific renderers and supports the primary, transparent, and admin variants. The primary mark is black with a volt F; admin uses a volt square with a black F. Source assets are tracked in the root **assets/logo/** directory.

## Development

Change the shared component in its owning web or native folder, export it from the matching platform entry point, and keep both implementations aligned when the component is used on both platforms. The **apps/ui** showcase documents components, APIs, themes, and native parity.

```sh
bun run typecheck:ui
bun run dev:ui
```

Run the showcase tests with **bun run test:ui**. Shared package unit and presentation coverage is maintained with the showcase app.
