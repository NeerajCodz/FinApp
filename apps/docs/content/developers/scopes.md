---
title: Scopes
description: The fine-grained permissions a token or app can hold, and which endpoints need them.
order: 4
---

Scopes limit what a token can do. They are fine-grained: read or write, per resource. Pick the fewest your integration needs.

## The scopes

| Scope                | Allows                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `profile:read`       | Read your profile (name, username, default currency, timezone, default account).             |
| `accounts:read`      | List and read accounts and balances.                                                         |
| `accounts:write`     | Create, update and archive accounts.                                                         |
| `transactions:read`  | List, search and read transactions.                                                          |
| `transactions:write` | Create, update and delete transactions.                                                      |
| `receipts:read`      | Download receipt files, with the associated `transactions:read` or `splits:read` permission. |
| `categories:read`    | List and read categories.                                                                    |
| `categories:write`   | Create, update and archive categories.                                                       |
| `budgets:read`       | Read category limits (budgets) and this month's spending.                                    |
| `budgets:write`      | Set or remove category limits.                                                               |
| `goals:read`         | List goals and contributions.                                                                |
| `goals:write`        | Create, update, archive and contribute to goals.                                             |
| `groups:read`        | List your groups, their members and balances.                                                |
| `groups:write`       | Create groups.                                                                               |
| `splits:read`        | Read shared group expenses and settlements.                                                  |
| `splits:write`       | Add or delete shared expenses; record or undo settlements.                                   |
| `recurring:read`     | List recurring rules.                                                                        |
| `recurring:write`    | Create, pause, resume and delete recurring rules.                                            |
| `lists:read`         | Read visible private and shared lists and their items.                                       |
| `lists:write`        | Create private lists; add or remove items where the user's list role permits it.             |
| `people:read`        | Read friends and pending friend requests.                                                    |
| `chats:read`         | Read direct and group conversations the user can access.                                     |
| `trash:read`         | Read the user's Trash without restoring or permanently deleting anything.                    |
| `notifications:read` | List your notifications.                                                                     |
| `analytics:read`     | Read spending and income analytics.                                                          |
| `export:read`        | Export raw records you own.                                                                  |
| `webhooks:manage`    | Create, change and delete webhook endpoints and read their delivery logs.                    |

## Rules

- **Write implies read** for the same resource: a token with `transactions:write` can also call `transactions:read` endpoints. Nothing else is implied: `transactions:write` does not grant `accounts:read`.
- **Unknown scopes are rejected**, never silently dropped.
- **Scopes never widen permissions.** Even with `splits:write`, deleting a group expense still requires being its creator or a group admin, exactly as in the app.
- Account and category details return personal transaction rows only with `transactions:read`. Read group expenses on the splits endpoints instead. Creating a category with a budget requires `budgets:write`; archiving a category along with its transactions requires `transactions:write`.
- List item reads follow the list's sharing settings. No API scope exposes list access links, credentials, recovery codes, security settings, or another account's private records.
- The required scope for each endpoint is listed in the [API reference](/api-reference) and in the OpenAPI document as `x-required-scope` and under the `oauth2` security requirement.

## Scopes for OAuth apps

An app registers its **maximum scopes**. In the authorization request it can ask for any subset (or all of them by omitting `scope`). The user can then untick any of them on the consent screen. The token response's `scope` field lists what was actually granted.

A refresh can reduce permissions for that authorization by passing `scope`. The removed permissions stay disabled until the user approves a new authorization.

## Webhooks and scopes

Endpoints created directly in Settings may subscribe to any supported event. Endpoints created with an API key or OAuth access token require both `webhooks:manage` and the event’s read scope. For example, `transaction.*` needs `transactions:read` and additionally `splits:read` for group expenses, `settlement.*` needs `splits:read`, and `budget.*` needs `budgets:read`. FinApp rechecks those permissions before sending each delivery. Revoking a key or disconnecting an app stops its deliveries.
