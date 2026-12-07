# MCP App widgets

**@finapp/widgets** contains the interactive widgets exposed to MCP clients. Widget definitions are registered with the MCP server and run in the client’s sandbox. Keep their data bounded, encode values safely, and use the shared widget contracts.

## Preview and checks

The root preview command serves the package’s local widget gallery:

```sh
bun run widgets:preview
bun run typecheck:widgets
```

Widget examples should use fictional data. Do not add credentials or live user information to previews. See [the MCP guide](../../docs/MCP_GUIDE.md) for client behavior and deployment verification.
