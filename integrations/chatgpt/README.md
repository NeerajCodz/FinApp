# Finapp for ChatGPT

This folder contains the ChatGPT connector package for the Finapp MCP server at **https://fin.neeraj.fyi/mcp**. Upload a ZIP containing **plugin.json**, **mcp.json**, and **assets/**.

## Configure the connector

In ChatGPT, create a custom connector in Developer Mode and use the MCP endpoint above with OAuth. Finapp supports:

- Client ID Metadata Documents (the default setting in **mcp.json**).
- Dynamic Client Registration at **/oauth/register**.
- Credentials created in the Finapp MCP dashboard under **OAuth setup**.

The authorization server publishes OAuth discovery at **/.well-known/oauth-authorization-server**. The flow uses PKCE S256 and the **https://fin.neeraj.fyi/mcp** resource. Access tokens last one hour; this connector does not issue refresh tokens, so the client can start a new OAuth authorization when access expires. See [the MCP guide](../../docs/MCP_GUIDE.md) for current scope and deployment details.

Read access is required. Optional write scopes cover finance, social, groups, and personal data; users approve the requested permissions during consent.

## Package icons

**assets/logo.png** and **assets/composer-icon.png** use the approved black and volt F mark. Keep them square and within the connector’s 48–4096 pixel icon limit. The original vector and raster files are in [assets/logo](../../assets/logo/README.md).

## Verify the package

Before uploading, confirm the manifest files and both PNGs are at the archive root in the expected structure:

```sh
cd integrations/chatgpt
zip -r finapp-chatgpt.zip plugin.json mcp.json assets
unzip -l finapp-chatgpt.zip
```

Do not include environment files, OAuth secrets, Convex deployment keys, or private signing keys in the connector archive.
