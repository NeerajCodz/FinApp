---
title: Export your data
description: Download your accounts, transactions, categories, groups, settlements, budgets, goals, goal contributions and recurring rules as nine CSV files in one ZIP archive from web or mobile.
order: 15
---

You can export a copy of your Finapp data as CSV files at any time, for a backup, for a spreadsheet, or before deleting your account.

## What's included

An export contains nine CSV files packaged in a single ZIP archive:

| File                     | Contents                   |
| ------------------------ | -------------------------- |
| `accounts.csv`           | Your accounts              |
| `transactions.csv`       | Your transactions          |
| `categories.csv`         | Your categories            |
| `groups.csv`             | Groups you belong to       |
| `settlements.csv`        | Settlements in your groups |
| `budgets.csv`            | Your category budgets      |
| `goals.csv`              | Your savings goals         |
| `goal_contributions.csv` | Contributions toward goals |
| `recurring_rules.csv`    | Your recurring schedules   |

Fields that hold sign-in secrets, such as tokens and session data, are always removed before the files are written.

Notifications, chat messages, FinAI conversations and receipt attachments are not part of the export.

## Export on the web

1. Go to **Settings → Privacy**.
2. Under **Your data**, **Export your data** shows how many records will be included across all nine tables.
3. Choose **Export backup**.

Your browser downloads a single ZIP file named `finapp-backup-YYYY-MM-DD.zip` containing the nine CSV files.

## Export on mobile

1. Go to **Settings → Privacy**.
2. Under **Your data**, review the record counts across all nine tables and tap **Export backup**.

The app creates `finapp-backup-YYYY-MM-DD.zip` in local cache storage and opens your device's share sheet so you can save it to Files, iCloud Drive, or another destination.

## The export comes from your device

Exports are built from the copy of your data stored on the device you're using, so they work offline and never wait on the server. This also means an export includes only the history that has been downloaded to that device.

:::tip
For a complete export, open **Settings → Sync** and set the history window to **Everything**, let it finish syncing, then export. See [Sync and offline](/guide/sync-and-offline).
:::

## Reading the files

- Each file starts with a header row; columns are the union of every field present across rows in that table.
- Values containing commas, quotes or line breaks are quoted.
- Money amounts are stored in **minor units** (the smallest unit of the currency) as plain integers, so `12550` in a rupee account means ₹125.50.
- Dates are stored as Unix timestamps in milliseconds.
- A file with no records is empty.

## Other ways to get your data

- **AI apps through MCP:** an app you connect through [MCP](/mcp/overview) can page through your data with its read tools. There is no bulk export tool.
- **Account deletion:** if you plan to [delete your account](/guide/security#deleting-your-account), export first. Deleted data can't be recovered.
