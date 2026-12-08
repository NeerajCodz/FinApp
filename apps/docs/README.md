# Developer documentation site

The public documentation app renders the Markdown guides in **content/** and the generated API reference. It is a separate Next.js app from the finance product.

## Write documentation

Add or update a Markdown file under **content/<section>/<slug>.md** with **title**, **description**, and **order** frontmatter. Do not add a top-level H1; use H2 and H3 headings to generate the table of contents.

Supported content extensions:

- **:::note**, **:::tip**, and **:::warning** callouts closed with **:::**.
- **:::tabs** blocks containing titled fenced code blocks.
- API reference generated from **convex/publicApi/routes.ts**, which is also the registry used by **/api/v1/openapi.json**. Do not manually duplicate endpoint definitions.

## Develop and publish

```sh
bun run dev:docs
bun run build:docs
bun run typecheck:docs
```

The local dev server uses port 3001, which is also the default for the admin console. Deploy this app as its own Vercel project with **apps/docs** as the root directory.
