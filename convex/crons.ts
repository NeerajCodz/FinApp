import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

// Deletes Trash items older than each user's retention (Settings → Trash).
crons.daily('purge expired trash', { hourUTC: 3, minuteUTC: 15 }, internal.trash.purgeExpired, {});

// Deletes FinAI attachment files past their retention (Settings → FinAI, default 24 hours).
crons.hourly(
  'purge expired FinAI attachments',
  { minuteUTC: 7 },
  internal.ai.attachments.purgeExpired,
  {},
);

// Remove unreferenced storage files only after issued upload URLs have expired.
crons.daily(
  'purge unreferenced storage',
  { hourUTC: 4, minuteUTC: 15 },
  internal.ai.receipts.purgeOrphanedStorage,
  {},
);

// Public API housekeeping: idempotency keys, OAuth codes, rate buckets, audit and webhook logs.
crons.hourly('public API cleanup', { minuteUTC: 23 }, internal.publicApi.maintenance.cleanup, {});

// MCP OAuth housekeeping: prunes stale unused dynamic client registrations in bounded batches.
crons.hourly(
  'prune stale MCP DCR clients',
  { minuteUTC: 37 },
  internal.mcpOAuth.pruneStaleDcrClients,
  {},
);

// Admin console: prunes usage counters past retention and snapshots storage and user totals.
crons.daily(
  'admin usage rollup',
  { hourUTC: 2, minuteUTC: 40 },
  internal.admin.usage.dailyRollup,
  {},
);

// Sends weekly or monthly savings reminders for active goals.
crons.daily(
  'send goal reminders',
  { hourUTC: 9, minuteUTC: 0 },
  internal.goals.mutations.sendReminders,
  {},
);

export default crons;
