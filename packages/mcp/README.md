# MCP package

**@finapp/mcp** implements the FinApp Model Context Protocol contracts used by the Next.js web app. It contains tool definitions and discovery, authorization helpers, request validation, and domain handlers. The public server is mounted at **/mcp**; this package is not a separately deployed server.

The server calls Convex with the authenticated account’s permissions. Read access is explicit; writes require the approved finance, social, groups, or personal scopes. Every tool must use the same server-side domain checks as the web and mobile apps. List operations follow list ownership, membership, link permissions, and transaction-contributor rules.

## Local development

Use the web app and local Convex backend to exercise the server. Follow the full setup and deployment instructions in [the MCP guide](../../docs/MCP_GUIDE.md).

```sh
bun run typecheck:mcp
bun run dev:web
```

Do not place signing keys, access tokens, deployment keys, or user data in examples or committed files.
