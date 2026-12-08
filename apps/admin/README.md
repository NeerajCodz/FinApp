# Admin console

The admin app is a separate Next.js staff console for analytics, user and group metadata, security, staff roles, support tickets, reports, announcements, and audit events. It uses the same Convex deployment and account authentication as the web app. Read [PRIVACY.md](./PRIVACY.md) for staff data boundaries.

The admin logo uses the inverse Finapp mark: a black F on the volt **#B7FF4A** background. Its source is in [`assets/logo/finapp-logo-admin.svg`](../../assets/logo/finapp-logo-admin.svg).

## Run locally

Start Convex and the dashboard, set **NEXT_PUBLIC_CONVEX_URL** in the app’s local environment, and run:

```sh
bun run dev:admin
```

The console listens on port 3001. It shares the default port with the docs site.

## Convex environment

| Variable        | Use                                                                                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADMIN_DATA_KEY  | Recommended 32 random bytes, base64; encrypts tickets, reports, notes, and ban reasons. If omitted, the server derives a key from **AI_KEYS_SECRET**. |
| ADMIN_HASH_SALT | Optional salt for hashing failed sign-in identifiers; defaults to the data key.                                                                       |
| GEMINI_API_KEY  | Optional; enables FinAI-assisted ticket triage, summaries, and suggested replies.                                                                     |

Set secrets on the Convex deployment rather than committing them:

```sh
bunx convex env set ADMIN_DATA_KEY "$(openssl rand -base64 32)"
```

## First staff owner

Bootstrap an existing username. This also creates the default Admin, Moderator, and Support roles:

```sh
bunx convex run admin/roles:bootstrapOwner '{"username":"your_username"}'
```

Other staff roles are managed in the console. Protect accounts with two-factor sign-in.

## Checks and deployment

```sh
bun run typecheck:admin
bun run --cwd apps/admin lint
bun run build:admin
```

Deploy as a separate Vercel project with **apps/admin** as its root, **bun install** as the install command, and **bun run build** as the build command. Configure **NEXT_PUBLIC_CONVEX_URL** to target the same deployment as the web app.
