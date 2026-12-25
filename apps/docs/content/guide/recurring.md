---
title: Recurring
description: Keep upcoming bills and subscriptions visible with recurring reminders on web and mobile.
order: 6
---

Recurring reminders keep regular payments, such as rent, subscriptions, bills and EMIs, in view so you know what's coming up. Open **Recurring** (`/recurring` on web).

:::note
Recurring reminders are **reminder only**. FinApp never creates transactions automatically in the background. When a payment or paycheck happens, use **Record payment** or **Record income** on the reminder detail page to post a linked [transaction](/guide/transactions) in one click.
:::

## Create a reminder

Choose **New recurring reminder** and fill in:

| Field          | Rules                                                                             |
| -------------- | --------------------------------------------------------------------------------- |
| Name           | Required. It's also used as the reminder's title.                                 |
| Type           | **Expense** (bills, subscriptions, rent) or **Income** (salary, freelance, etc.). |
| Amount         | Required, greater than zero.                                                      |
| Account        | An active account you own. The reminder uses the account's currency.              |
| Category       | Optional. Filtered to match the selected Type (or leave as **Unassigned**).       |
| Frequency      | Daily, weekly, monthly or yearly.                                                 |
| First due date | Required future calendar date. A live schedule preview confirms the next date.    |
| Note           | Optional note carried over when you record an occurrence.                         |

New reminders start active and repeat every 1 period by default (you can adjust the repeat interval when editing).

### How due dates advance

| Frequency | Next due date                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Daily     | The next day.                                                                                                            |
| Weekly    | Seven days later.                                                                                                        |
| Monthly   | Same day next month. If that day doesn't exist, the last day of the month (31 January is followed by 28 or 29 February). |
| Yearly    | Same date next year.                                                                                                     |

## The Recurring page

The page summarizes your reminders:

- **Total recurring**, **Monthly expenses**, **Monthly income** and **Upcoming this week**,
- a search box ("Search recurring…") and **All**, **Expenses**, **Income**, and **Active** filter tabs,
- a table with the merchant or title, resolved category, account, frequency and **next due** date.

When you're offline, the page shows reminders saved on your device.

## Reminder details, editing, and recording

Open a reminder (`/recurring/:recurringId` on web) to see:

- header actions to **Record payment** (or **Record income**), **Edit reminder**, and **Pause / Resume reminder**,
- the amount per occurrence, **next reminder** date, and **status** (with yearly estimate),
- **Recurring details**: type, category, account, frequency, next due date, behaviour ("Reminder only") and optional note,
- **Next reminders**: the upcoming dates,
- **Transaction history**: recorded transactions linked to this reminder.

### Edit a reminder

Choose **Edit reminder** to update the name, type, amount, account, category, frequency, interval, next due date, or note without deleting the rule. Changes save offline-first and sync across your devices.

### Record a payment or income

Choose **Record payment** (for expenses) or **Record income** (for income). You can keep the default amount and today's date or adjust them before confirming. Confirming posts a single linked transaction, updates the account balance, advances the reminder's next due date by one interval, and adds the entry to **Transaction history**.

## Pause and resume

Use **Pause reminder** to stop a reminder without losing it. A paused reminder shows no upcoming dates. Choose **Resume reminder** to turn it back on.

## Notifications

How you're reminded depends on the app.

### Mobile

The mobile app schedules **device notifications** for upcoming due dates within the next 30 days. When a reminder is due, you also get an in-app notification: "_Name_ is due. Review this recurring expense before recording it."

Recurring notifications follow the **Recurring payments** switch in **Settings > Notifications**. Paused reminders aren't scheduled.

### Web

The web app shows a **browser notification** ("Reminder: _Name_") when a reminder is due, but only while FinApp is open in a visible tab and you've allowed notifications for the site. Each due date is notified once.

:::tip
On web, allow notifications when your browser asks, or turn them on in your browser's site settings, to get due reminders while FinApp is open.
:::

## Delete a reminder

Deleting a reminder moves it to **Trash** and stops it from running. Deleted reminders are hidden from the Recurring page.

- **Restore** it from Trash to bring it back with the active or paused state it had before.
- **Delete for good** removes it permanently.

You can also ask FinAI, or a connected MCP client, to create, edit or delete recurring reminders.

Trash empties itself after your retention period (default 30 days), which you can change in **Settings > Trash**.
