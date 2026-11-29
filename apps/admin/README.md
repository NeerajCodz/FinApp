# Finapp admin console

Staff console for Finapp: usage analytics, users and groups (metadata only), bans, security,
Discord-style roles, support tickets with AI triage, reports, announcements and the audit log.
It uses the same Convex deployment and Convex Auth as `apps/web`; staff sign in with their Finapp
account. See [PRIVACY.md](./PRIVACY.md) for exactly what staff can and can't see.

## Run locally

```sh
bun install
NEXT_PUBLIC_CONVEX_URL=https://<deployment>.convex.cloud bun run dev:admin   # http://localhost:3001
```

## Convex environment

| Variable          | Required    | Purpose                                                                                                                       |
| ----------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_DATA_KEY`  | Recommended | 32 random bytes, base64. Encrypts tickets, reports, notes and ban reasons. Falls back to a key derived from `AI_KEYS_SECRET`. |
| `ADMIN_HASH_SALT` | Optional    | Salt for hashing failed sign-in identifiers. Defaults to the data key.                                                        |
| `GEMINI_API_KEY`  | Optional    | Already used by FinAI; enables ticket triage, summaries and suggested replies.                                                |

```sh
bunx convex env set ADMIN_DATA_KEY "$(openssl rand -base64 32)"
```

## Make the first owner

Roles are granted to existing Finapp usernames. Bootstrap the first owner from a terminal (this
also creates the default Admin, Moderator and Support roles):

```sh
bunx convex run admin/roles:bootstrapOwner '{"username":"your_username"}'
```

Everyone else gets roles from the console's Roles page.

## Deploy (Vercel)

Create a separate Vercel project with root directory `apps/admin`, framework Next.js, install
command `bun install` and build command `bun run build`. Set `NEXT_PUBLIC_CONVEX_URL` to the same
deployment as the web app. Vercel Analytics and Speed Insights are included.
