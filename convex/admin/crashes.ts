/**
 * Crash reporting backend.
 *
 * `report` (public, works signed in or out): the apps send scrubbed diagnostics; the server
 * scrubs again, hashes the install id, rate-limits per install, groups by fingerprint, tracks
 * versions/platforms/users and status (new → investigating → resolved, reopened as
 * `regressed` when it happens again in a version at or after the fix), detects client/backend
 * version skew and alerts staff with VIEW_CRASHES (notifications + console banner) on new
 * groups, spikes, regressions and skew. Stack, component stack, breadcrumbs and message are
 * encrypted at rest. Admin queries below are permission-checked; nothing here reads finance data.
 */
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { generateStructured, isGeminiConfigured } from '../ai/gemini';
import type { GeminiSchema } from '../ai/gemini';
import { createNotification } from '../notifications/mutations';
import { getIdentityUser } from '../shared/auth';
import { BACKEND_INFO, compareVersions } from '../shared/version';
import {
  cleanBreadcrumbs,
  cleanLabel,
  CRASH_LIMITS,
  detectSkew,
  fingerprint,
  normalizeMessage,
  parseStack,
  scrubStack,
  scrubText,
  stripRoute,
  topFrames,
} from './crashDomain';
import { cryptoContext, decryptOrPlaceholder, encryptText, hashIdentifier } from './crypto';
import { adminError, logAdminAction, requireAdminPermission, rolesOf, userCard } from './guard';
import { effectivePermissions } from './permissions';
import { trackAmount } from './usage';
import { dayStart, DAY_MS } from './usageMetrics';

export const CRASH_POLICY = {
  /** Reports accepted per install per hour (on top of the client's own limit). */
  perInstallPerHour: 60,
  /** Reports accepted per authenticated user per hour across all installs. */
  perUserPerHour: 60,
  /** Reports accepted across all callers per hour. */
  globalPerHour: 500,
  /** Reports accepted from unauthenticated callers per hour (strictly below globalPerHour). */
  unauthenticatedPerHour: 30,
  /** New crash groups unauthenticated callers may create per hour. */
  unauthenticatedNewGroupsPerHour: 10,
  /** Crash alerts (and staff notification fan-outs) created per hour. */
  alertsPerHour: 20,
  /** Maximum crash groups scanned by the admin overview query. */
  overviewMaxGroups: 1000,
  /** Occurrences in one hour that make a spike. */
  spikeThreshold: 20,
  spikeCooldownMs: 6 * 60 * 60 * 1000,
  maxAffectedUsers: 500,
  maxVersions: 40,
  reportRetentionDays: 30,
  alertRetentionDays: 90,
  resolvedGroupRetentionDays: 180,
} as const;

const HOUR = 60 * 60 * 1000;

const reportArgs = {
  clientId: v.string(),
  installId: v.string(),
  kind: v.string(),
  name: v.string(),
  message: v.string(),
  stack: v.optional(v.string()),
  componentStack: v.optional(v.string()),
  route: v.optional(v.string()),
  convexCode: v.optional(v.string()),
  platform: v.string(),
  appVersion: v.string(),
  components: v.optional(v.record(v.string(), v.string())),
  clientBackendVersion: v.optional(v.string()),
  clientApiVersion: v.optional(v.number()),
  channel: v.optional(v.string()),
  osVersion: v.optional(v.string()),
  deviceModel: v.optional(v.string()),
  jsEngine: v.optional(v.string()),
  online: v.boolean(),
  occurredAt: v.number(),
  breadcrumbs: v.array(v.string()),
};

const PLATFORMS = new Set(['web', 'ios', 'android', 'admin']);
const KINDS = new Set(['render', 'global', 'promise', 'convex', 'manual']);

function bump<K extends 'version' | 'platform'>(
  rows: Array<Record<K, string> & { count: number }>,
  key: K,
  value: string,
  max: number,
): Array<Record<K, string> & { count: number }> {
  const list = rows.map((row) => ({ ...row }));
  const existing = list.find((row) => row[key] === value);
  if (existing) existing.count += 1;
  else list.push({ [key]: value, count: 1 } as Record<K, string> & { count: number });
  return list.sort((a, b) => b.count - a.count).slice(0, max);
}

/** Staff who should hear about crashes (VIEW_CRASHES, including ADMINISTRATOR and owners). */
async function crashWatchers(ctx: MutationCtx): Promise<Id<'users'>[]> {
  const members = await ctx.db.query('adminMembers').collect();
  const watchers: Id<'users'>[] = [];
  for (const member of members) {
    const roles = await rolesOf(ctx, member);
    if (effectivePermissions(roles).has('VIEW_CRASHES')) watchers.push(member.userId);
  }
  return watchers;
}

/** Creates an alert once per key and notifies crash watchers. */
export async function raiseCrashAlert(
  ctx: MutationCtx,
  alert: {
    kind: Doc<'crashAlerts'>['kind'];
    key: string;
    groupId?: Id<'crashGroups'>;
    detail: string;
    title: string;
  },
) {
  const existing = await ctx.db
    .query('crashAlerts')
    .withIndex('by_key', (q) => q.eq('key', alert.key))
    .first();
  if (existing) return null;
  const now = Date.now();
  const recentAlerts = await ctx.db
    .query('crashAlerts')
    .withIndex('by_createdAt', (q) => q.gte('createdAt', now - HOUR))
    .take(CRASH_POLICY.alertsPerHour);
  if (recentAlerts.length >= CRASH_POLICY.alertsPerHour) return null;
  const id = await ctx.db.insert('crashAlerts', {
    kind: alert.kind,
    key: alert.key,
    ...(alert.groupId ? { groupId: alert.groupId } : {}),
    detail: alert.detail.slice(0, 300),
    createdAt: now,
  });
  for (const userId of await crashWatchers(ctx))
    await createNotification(
      ctx,
      userId,
      `crash:${alert.key}`,
      'security',
      'crashGroup',
      alert.groupId ? String(alert.groupId) : undefined,
      alert.title,
      `${alert.detail.slice(0, 200)} Open the admin console → Crashes.`,
    );
  return id;
}

/** Ingests one crash report. Never throws for content reasons; rejects malformed input. */
export const report = mutation({
  args: reportArgs,
  handler: async (ctx, args) => {
    if (
      !/^[0-9a-f]{16,64}$/.test(args.clientId) ||
      !/^[0-9a-f]{16,64}$/.test(args.installId) ||
      !PLATFORMS.has(args.platform) ||
      !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(args.appVersion) ||
      args.breadcrumbs.length > 50
    )
      throw new Error('CRASH_REJECTED');
    const existing = await ctx.db
      .query('crashReports')
      .withIndex('by_clientId', (q) => q.eq('clientId', args.clientId))
      .first();
    if (existing) return { accepted: true, duplicate: true };
    const now = Date.now();
    const user = await getIdentityUser(ctx);
    const installHash = await hashIdentifier(`install:${args.installId}`);
    const recentFromInstall = await ctx.db
      .query('crashReports')
      .withIndex('by_install_receivedAt', (q) =>
        q.eq('installHash', installHash).gte('receivedAt', now - HOUR),
      )
      .take(CRASH_POLICY.perInstallPerHour);
    if (recentFromInstall.length >= CRASH_POLICY.perInstallPerHour)
      return { accepted: false, duplicate: false };

    const recentReports = await ctx.db
      .query('crashReports')
      .withIndex('by_receivedAt', (q) => q.gte('receivedAt', now - HOUR))
      .take(CRASH_POLICY.globalPerHour);
    if (recentReports.length >= CRASH_POLICY.globalPerHour)
      return { accepted: false, duplicate: false };

    let recentUnauthenticated: Doc<'crashReports'>[] = [];
    if (user) {
      let recentForUser = 0;
      for (const row of recentReports) {
        if (row.userId === user._id) recentForUser += 1;
      }
      if (recentForUser >= CRASH_POLICY.perUserPerHour)
        return { accepted: false, duplicate: false };
    } else {
      recentUnauthenticated = recentReports.filter((row) => !row.userId);
      if (recentUnauthenticated.length >= CRASH_POLICY.unauthenticatedPerHour)
        return { accepted: false, duplicate: false };
    }

    // Scrub again: the server never trusts the client's scrubbing.
    const name = scrubText(args.name, CRASH_LIMITS.name) || 'Error';
    const message = scrubText(args.message);
    const stack = args.stack ? scrubStack(args.stack) : '';
    const componentStack = args.componentStack
      ? scrubStack(args.componentStack, CRASH_LIMITS.componentStack)
      : '';
    const breadcrumbs = cleanBreadcrumbs(args.breadcrumbs);
    const print = fingerprint({ name, message, stack });
    const skew = detectSkew({
      platform: args.platform,
      clientVersion: args.appVersion,
      backend: BACKEND_INFO,
      clientApiVersion: args.clientApiVersion,
      message: `${message} ${args.convexCode ?? ''}`,
    });

    let group = await ctx.db
      .query('crashGroups')
      .withIndex('by_fingerprint', (q) => q.eq('fingerprint', print))
      .unique();
    let isNew = false;
    let regressed = false;
    if (!group) {
      if (!user) {
        const recentUnauthGroupIds = [...new Set(recentUnauthenticated.map((row) => row.groupId))];
        if (recentUnauthGroupIds.length >= CRASH_POLICY.unauthenticatedNewGroupsPerHour) {
          const recentUnauthGroups = await Promise.all(
            recentUnauthGroupIds.map((groupId) => ctx.db.get(groupId)),
          );
          const createdThisHour = recentUnauthGroups.filter(
            (existingGroup) => existingGroup && existingGroup.firstSeen >= now - HOUR,
          ).length;
          if (createdThisHour >= CRASH_POLICY.unauthenticatedNewGroupsPerHour)
            return { accepted: false, duplicate: false };
        }
      }
      isNew = true;
      const top = topFrames(stack, 1)[0];
      const id = await ctx.db.insert('crashGroups', {
        fingerprint: print,
        name,
        title: normalizeMessage(message) || name,
        ...(top ? { topFrame: `${top.fn} (${top.file})` } : {}),
        status: 'new',
        count: 0,
        userCount: 0,
        affectedUserIds: [],
        versions: [],
        platforms: [],
        lastVersion: args.appVersion,
        skewCount: 0,
        firstSeen: now,
        lastSeen: now,
      });
      group = (await ctx.db.get(id))!;
    }
    const patch: Partial<Doc<'crashGroups'>> = {
      count: group.count + 1,
      lastSeen: now,
      versions: bump(group.versions, 'version', args.appVersion, CRASH_POLICY.maxVersions),
      platforms: bump(group.platforms, 'platform', args.platform, 10),
      skewCount: group.skewCount + (skew.skew ? 1 : 0),
    };
    if (compareVersions(args.appVersion, group.lastVersion) >= 0)
      patch.lastVersion = args.appVersion;
    if (user && !group.affectedUserIds.includes(user._id)) {
      patch.userCount = group.userCount + 1;
      if (group.affectedUserIds.length < CRASH_POLICY.maxAffectedUsers)
        patch.affectedUserIds = [...group.affectedUserIds, user._id];
    }
    if (
      user &&
      group.status === 'resolved' &&
      (!group.resolvedInVersion || compareVersions(args.appVersion, group.resolvedInVersion) >= 0)
    ) {
      patch.status = 'regressed';
      regressed = true;
    }
    await ctx.db.patch(group._id, patch);

    const reportId = await ctx.db.insert('crashReports', {
      groupId: group._id,
      clientId: args.clientId,
      ...(user ? { userId: user._id } : {}),
      installHash,
      kind: KINDS.has(args.kind) ? args.kind : 'manual',
      platform: args.platform,
      appVersion: args.appVersion,
      backendVersion: BACKEND_INFO.version,
      ...(args.clientBackendVersion
        ? { clientBackendVersion: cleanLabel(args.clientBackendVersion, 40) }
        : {}),
      ...(args.channel ? { channel: cleanLabel(args.channel, 40) } : {}),
      ...(args.osVersion ? { osVersion: cleanLabel(args.osVersion) } : {}),
      ...(args.deviceModel ? { deviceModel: cleanLabel(args.deviceModel) } : {}),
      ...(args.jsEngine ? { jsEngine: cleanLabel(args.jsEngine, 40) } : {}),
      ...(args.route ? { route: stripRoute(args.route) } : {}),
      ...(args.convexCode
        ? { convexCode: args.convexCode.replace(/[^A-Z0-9_]/gi, '').slice(0, 60) }
        : {}),
      online: args.online,
      ...(skew.skew ? { skew: `${skew.kind}: ${skew.detail}`.slice(0, 200) } : {}),
      details: await encryptText(
        JSON.stringify({ message, stack, componentStack, breadcrumbs }),
        cryptoContext.crash(String(group._id)),
      ),
      occurredAt: Math.min(args.occurredAt, now),
      receivedAt: now,
    });
    await trackAmount(ctx, 'crash.reports', 1, args.installId);

    // Link a support ticket opened from this crash before the report arrived.
    const tickets = await ctx.db
      .query('supportTickets')
      .withIndex('by_crashClientId', (q) => q.eq('crashClientId', args.clientId))
      .collect();
    for (const ticket of tickets) await ctx.db.patch(ticket._id, { crashGroupId: group._id });

    const label = `${name}: ${(normalizeMessage(message) || name).slice(0, 80)}`;
    if (isNew)
      await raiseCrashAlert(ctx, {
        kind: 'new',
        key: `new:${group._id}`,
        groupId: group._id,
        title: 'New crash',
        detail: `${label} (${args.platform} ${args.appVersion}).`,
      });
    if (regressed)
      await raiseCrashAlert(ctx, {
        kind: 'regression',
        key: `regression:${group._id}:${args.appVersion}`,
        groupId: group._id,
        title: 'Crash regressed',
        detail: `${label} came back in ${args.platform} ${args.appVersion}${
          group.resolvedInVersion ? ` (fixed in ${group.resolvedInVersion})` : ''
        }.`,
      });
    if (
      !isNew &&
      (!group.lastSpikeAlertAt || now - group.lastSpikeAlertAt > CRASH_POLICY.spikeCooldownMs)
    ) {
      const lastHour = await ctx.db
        .query('crashReports')
        .withIndex('by_group_receivedAt', (q) =>
          q.eq('groupId', group._id).gte('receivedAt', now - HOUR),
        )
        .take(CRASH_POLICY.spikeThreshold);
      if (lastHour.length >= CRASH_POLICY.spikeThreshold) {
        await ctx.db.patch(group._id, { lastSpikeAlertAt: now });
        await raiseCrashAlert(ctx, {
          kind: 'spike',
          key: `spike:${group._id}:${Math.floor(now / CRASH_POLICY.spikeCooldownMs)}`,
          groupId: group._id,
          title: 'Crash spike',
          detail: `${label}: ${CRASH_POLICY.spikeThreshold}+ crashes in the last hour.`,
        });
      }
    }
    if (skew.skew)
      await raiseCrashAlert(ctx, {
        kind: 'skew',
        key: `skew:${args.platform}:${args.appVersion}>${BACKEND_INFO.version}:${skew.kind}:${dayStart(now)}`,
        groupId: group._id,
        title: 'Client/backend version skew',
        detail: skew.detail,
      });
    return { accepted: true, duplicate: false, reportId };
  },
});

// ---------- Admin: lists and detail ----------

async function dailyCounts(ctx: QueryCtx, groupId: Id<'crashGroups'>, days: number) {
  const start = dayStart(Date.now()) - (days - 1) * DAY_MS;
  const rows = await ctx.db
    .query('crashReports')
    .withIndex('by_group_receivedAt', (q) => q.eq('groupId', groupId).gte('receivedAt', start))
    .take(2000);
  const counts = Array.from({ length: days }, (_, index) => ({
    day: start + index * DAY_MS,
    count: 0,
  }));
  for (const row of rows) {
    const bucket = counts[Math.floor((row.receivedAt - start) / DAY_MS)];
    if (bucket) bucket.count += 1;
  }
  return counts;
}

function groupSummary(group: Doc<'crashGroups'>) {
  return {
    id: group._id,
    name: group.name,
    title: group.title,
    topFrame: group.topFrame ?? null,
    status: group.status,
    resolvedInVersion: group.resolvedInVersion ?? null,
    count: group.count,
    userCount: group.userCount,
    lastVersion: group.lastVersion,
    platforms: group.platforms,
    versions: group.versions,
    skewCount: group.skewCount,
    firstSeen: group.firstSeen,
    lastSeen: group.lastSeen,
  };
}

export const listGroups = query({
  args: {
    status: v.optional(
      v.union(
        v.literal('new'),
        v.literal('investigating'),
        v.literal('resolved'),
        v.literal('regressed'),
      ),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, paginationOpts }) => {
    await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const page = status
      ? await ctx.db
          .query('crashGroups')
          .withIndex('by_status_lastSeen', (q) => q.eq('status', status))
          .order('desc')
          .paginate(paginationOpts)
      : await ctx.db
          .query('crashGroups')
          .withIndex('by_lastSeen')
          .order('desc')
          .paginate(paginationOpts);
    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (group) => ({
          ...groupSummary(group),
          trend: (await dailyCounts(ctx, group._id, 7)).map((point) => point.count),
        })),
      ),
    };
  },
});

/** Totals, a daily trend and the version-skew picture for the Crashes overview. */
export const overview = query({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const days = Math.min(30, Math.max(1, Math.round(args.days ?? 14)));
    const now = Date.now();
    const start = dayStart(now) - (days - 1) * DAY_MS;
    const reports = await ctx.db
      .query('crashReports')
      .withIndex('by_receivedAt', (q) => q.gte('receivedAt', start))
      .take(5000);
    const series = Array.from({ length: days }, (_, index) => ({
      day: start + index * DAY_MS,
      crashes: 0,
      skew: 0,
    }));
    const users = new Set<string>();
    const installs = new Set<string>();
    const skewPairs = new Map<
      string,
      {
        platform: string;
        appVersion: string;
        backendVersion: string;
        kind: string;
        count: number;
        lastSeen: number;
      }
    >();
    const platforms: Record<string, number> = {};
    for (const row of reports) {
      const bucket = series[Math.floor((row.receivedAt - start) / DAY_MS)];
      if (bucket) {
        bucket.crashes += 1;
        if (row.skew) bucket.skew += 1;
      }
      if (row.userId) users.add(String(row.userId));
      installs.add(row.installHash);
      platforms[row.platform] = (platforms[row.platform] ?? 0) + 1;
      if (row.skew) {
        const kind = row.skew.split(':', 1)[0] ?? 'skew';
        const key = `${row.platform}|${row.appVersion}|${row.backendVersion}|${kind}`;
        const entry = skewPairs.get(key) ?? {
          platform: row.platform,
          appVersion: row.appVersion,
          backendVersion: row.backendVersion,
          kind,
          count: 0,
          lastSeen: 0,
        };
        entry.count += 1;
        entry.lastSeen = Math.max(entry.lastSeen, row.receivedAt);
        skewPairs.set(key, entry);
      }
    }
    const groups = await ctx.db
      .query('crashGroups')
      .withIndex('by_lastSeen')
      .order('desc')
      .take(CRASH_POLICY.overviewMaxGroups);
    const byStatus = { new: 0, investigating: 0, resolved: 0, regressed: 0 };
    for (const group of groups) byStatus[group.status] += 1;
    return {
      series,
      totals: {
        crashes: reports.length,
        affectedUsers: users.size,
        affectedInstalls: installs.size,
        groups: groups.length,
        ...byStatus,
      },
      platforms: Object.entries(platforms).map(([platform, count]) => ({ platform, count })),
      skew: {
        backendVersion: BACKEND_INFO.version,
        apiVersion: BACKEND_INFO.apiVersion,
        minimumMobileVersion: BACKEND_INFO.minimumMobileVersion,
        minimumWebVersion: BACKEND_INFO.minimumWebVersion,
        pairs: [...skewPairs.values()].sort((a, b) => b.lastSeen - a.lastSeen).slice(0, 20),
      },
    };
  },
});

type CrashDetails = {
  message: string;
  stack: string;
  componentStack: string;
  breadcrumbs: string[];
};

async function readDetails(report: Doc<'crashReports'>): Promise<CrashDetails> {
  const raw = await decryptOrPlaceholder(
    report.details,
    cryptoContext.crash(String(report.groupId)),
  );
  try {
    const parsed = JSON.parse(raw) as Partial<CrashDetails>;
    return {
      message: parsed.message ?? '',
      stack: parsed.stack ?? '',
      componentStack: parsed.componentStack ?? '',
      breadcrumbs: Array.isArray(parsed.breadcrumbs) ? parsed.breadcrumbs : [],
    };
  } catch {
    return { message: raw, stack: '', componentStack: '', breadcrumbs: [] };
  }
}

async function occurrenceRow(ctx: QueryCtx, report: Doc<'crashReports'>) {
  return {
    id: report._id,
    kind: report.kind,
    platform: report.platform,
    appVersion: report.appVersion,
    backendVersion: report.backendVersion,
    clientBackendVersion: report.clientBackendVersion ?? null,
    channel: report.channel ?? null,
    osVersion: report.osVersion ?? null,
    deviceModel: report.deviceModel ?? null,
    jsEngine: report.jsEngine ?? null,
    route: report.route ?? null,
    convexCode: report.convexCode ?? null,
    online: report.online,
    skew: report.skew ?? null,
    occurredAt: report.occurredAt,
    receivedAt: report.receivedAt,
    user: report.userId ? await userCard(ctx, report.userId) : null,
  };
}

export const groupDetail = query({
  args: { groupId: v.id('crashGroups') },
  handler: async (ctx, { groupId }) => {
    const admin = await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const group = await ctx.db.get(groupId);
    if (!group) return null;
    const recent = await ctx.db
      .query('crashReports')
      .withIndex('by_group_receivedAt', (q) => q.eq('groupId', groupId))
      .order('desc')
      .take(50);
    const latest = recent[0];
    const sample = latest ? await readDetails(latest) : null;
    const tickets = await ctx.db
      .query('supportTickets')
      .withIndex('by_crashGroup', (q) => q.eq('crashGroupId', groupId))
      .take(20);
    const os: Record<string, number> = {};
    const devices: Record<string, number> = {};
    for (const row of recent) {
      if (row.osVersion) os[row.osVersion] = (os[row.osVersion] ?? 0) + 1;
      if (row.deviceModel) devices[row.deviceModel] = (devices[row.deviceModel] ?? 0) + 1;
    }
    let diagnosis: unknown = null;
    if (group.aiDiagnosis) {
      try {
        diagnosis = JSON.parse(
          await decryptOrPlaceholder(group.aiDiagnosis, cryptoContext.crash(String(groupId))),
        );
      } catch {
        diagnosis = null;
      }
    }
    return {
      ...groupSummary(group),
      series: await dailyCounts(ctx, groupId, 30),
      occurrences: await Promise.all(recent.slice(0, 25).map((row) => occurrenceRow(ctx, row))),
      os: Object.entries(os).map(([label, count]) => ({ label, count })),
      devices: Object.entries(devices).map(([label, count]) => ({ label, count })),
      sample: sample
        ? { reportId: latest!._id, ...sample, frames: parseStack(sample.stack) }
        : null,
      tickets: tickets.map((ticket) => ({
        id: ticket._id,
        number: ticket.number,
        status: ticket.status,
        createdAt: ticket.createdAt,
      })),
      diagnosis: diagnosis as {
        likelyCause: string;
        suspectedFiles: string[];
        suggestedFix: string;
        confidence: string;
      } | null,
      diagnosedAt: group.aiDiagnosedAt ?? null,
      canManage: admin.permissions.has('MANAGE_CRASHES'),
    };
  },
});

/** One occurrence's decrypted diagnostics (stack, component stack, breadcrumbs). */
export const occurrence = query({
  args: { reportId: v.id('crashReports') },
  handler: async (ctx, { reportId }) => {
    await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const report = await ctx.db.get(reportId);
    if (!report) return null;
    const details = await readDetails(report);
    return { ...(await occurrenceRow(ctx, report)), ...details, frames: parseStack(details.stack) };
  },
});

export const updateGroup = mutation({
  args: {
    groupId: v.id('crashGroups'),
    status: v.union(
      v.literal('new'),
      v.literal('investigating'),
      v.literal('resolved'),
      v.literal('regressed'),
    ),
    resolvedInVersion: v.optional(v.string()),
  },
  handler: async (ctx, { groupId, status, resolvedInVersion }) => {
    const admin = await requireAdminPermission(ctx, 'MANAGE_CRASHES');
    const group = await ctx.db.get(groupId);
    if (!group) throw adminError('ADMIN_NOT_FOUND');
    const version = resolvedInVersion?.trim();
    if (version && !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version))
      throw adminError('CRASH_VERSION_INVALID');
    await ctx.db.patch(groupId, {
      status,
      resolvedInVersion: status === 'resolved' ? version || undefined : undefined,
    });
    await logAdminAction(
      ctx,
      admin.user._id,
      'crash.update',
      'crashGroup',
      String(groupId),
      `${status}${status === 'resolved' && version ? ` in ${version}` : ''}`,
    );
    return null;
  },
});

// ---------- Alerts ----------

export const alerts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const rows = await ctx.db
      .query('crashAlerts')
      .withIndex('by_acknowledgedAt', (q) => q.eq('acknowledgedAt', undefined))
      .order('desc')
      .take(20);
    return rows.map((row) => ({
      id: row._id,
      kind: row.kind,
      groupId: row.groupId ?? null,
      detail: row.detail,
      createdAt: row.createdAt,
    }));
  },
});

export const acknowledgeAlerts = mutation({
  args: { alertIds: v.array(v.id('crashAlerts')) },
  handler: async (ctx, { alertIds }) => {
    const admin = await requireAdminPermission(ctx, 'MANAGE_CRASHES');
    const now = Date.now();
    for (const id of alertIds.slice(0, 100)) {
      const alert = await ctx.db.get(id);
      if (alert && alert.acknowledgedAt === undefined)
        await ctx.db.patch(id, { acknowledgedAt: now, acknowledgedBy: admin.user._id });
    }
    await logAdminAction(
      ctx,
      admin.user._id,
      'crash.alerts.ack',
      'crashAlert',
      undefined,
      `${alertIds.length}`,
    );
    return null;
  },
});

// ---------- AI diagnosis ----------

export const diagnosisInput = internalQuery({
  args: { groupId: v.id('crashGroups') },
  handler: async (ctx, { groupId }) => {
    await requireAdminPermission(ctx, 'VIEW_CRASHES');
    const group = await ctx.db.get(groupId);
    if (!group) return null;
    const recent = await ctx.db
      .query('crashReports')
      .withIndex('by_group_receivedAt', (q) => q.eq('groupId', groupId))
      .order('desc')
      .take(10);
    const latest = recent[0];
    const details = latest ? await readDetails(latest) : null;
    return {
      name: group.name,
      title: group.title,
      count: group.count,
      status: group.status,
      versions: group.versions.slice(0, 10),
      platforms: group.platforms,
      backendVersion: BACKEND_INFO.version,
      skew: recent
        .map((row) => row.skew)
        .filter(Boolean)
        .slice(0, 3),
      convexCodes: [...new Set(recent.map((row) => row.convexCode).filter(Boolean))],
      routes: [...new Set(recent.map((row) => row.route).filter(Boolean))].slice(0, 5),
      engines: [...new Set(recent.map((row) => row.jsEngine).filter(Boolean))],
      stack: details?.stack.slice(0, 5000) ?? '',
      componentStack: details?.componentStack.slice(0, 1500) ?? '',
      breadcrumbs: details?.breadcrumbs ?? [],
    };
  },
});

export const saveDiagnosis = internalMutation({
  args: { groupId: v.id('crashGroups'), diagnosis: v.string() },
  handler: async (ctx, { groupId, diagnosis }) => {
    const group = await ctx.db.get(groupId);
    if (!group) return null;
    await ctx.db.patch(groupId, {
      aiDiagnosis: await encryptText(diagnosis, cryptoContext.crash(String(groupId))),
      aiDiagnosedAt: Date.now(),
    });
    return null;
  },
});

const diagnosisSchema: GeminiSchema = {
  type: 'OBJECT',
  properties: {
    likelyCause: { type: 'STRING' },
    suspectedFiles: { type: 'ARRAY', items: { type: 'STRING' } },
    suggestedFix: { type: 'STRING' },
    confidence: { type: 'STRING', enum: ['low', 'medium', 'high'] },
  },
  required: ['likelyCause', 'suspectedFiles', 'suggestedFix', 'confidence'],
};

/** AI diagnosis over the stack, breadcrumbs and version info (never user data). */
export const diagnose = action({
  args: { groupId: v.id('crashGroups') },
  handler: async (
    ctx,
    { groupId },
  ): Promise<{
    likelyCause: string;
    suspectedFiles: string[];
    suggestedFix: string;
    confidence: string;
  }> => {
    const input = await ctx.runQuery(internal.admin.crashes.diagnosisInput, { groupId });
    if (!input) throw new Error('ADMIN_NOT_FOUND');
    if (!isGeminiConfigured()) throw new Error('AI_NOT_CONFIGURED');
    const result = await generateStructured<{
      likelyCause: string;
      suspectedFiles: string[];
      suggestedFix: string;
      confidence: string;
    }>({
      role: 'utility',
      maxOutputTokens: 1200,
      systemInstruction: `You are a senior engineer diagnosing crashes in Finapp: a monorepo with a
Next.js web app (apps/web), an Expo React Native app (apps/mobile), shared UI (packages/ui) and a
Convex backend (convex/). Work only from the diagnostics given. Be concrete and brief. When the
error is "Could not find public function" or an ArgumentValidationError, or the versions show
skew, say so: the client and backend are on different versions.`,
      responseSchema: diagnosisSchema,
      parts: [
        {
          text: `Error: ${input.name}: ${input.title}
Occurrences: ${input.count} (status ${input.status})
App versions: ${input.versions.map((row) => `${row.version}×${row.count}`).join(', ')}
Platforms: ${input.platforms.map((row) => `${row.platform}×${row.count}`).join(', ')}
Backend version: ${input.backendVersion}
Version skew: ${input.skew.join('; ') || 'none detected'}
Convex error codes: ${input.convexCodes.join(', ') || 'none'}
Routes: ${input.routes.join(', ') || 'unknown'}
JS engines: ${input.engines.join(', ') || 'unknown'}
Breadcrumbs (oldest first): ${input.breadcrumbs.join(' → ') || 'none'}

Stack:
${input.stack || '(none)'}

Component stack:
${input.componentStack || '(none)'}

Return the likely cause, suspected source files (repo paths), a suggested fix and your confidence.`,
        },
      ],
    });
    const diagnosis = {
      likelyCause: String(result.data.likelyCause ?? '').slice(0, 2000),
      suspectedFiles: (Array.isArray(result.data.suspectedFiles) ? result.data.suspectedFiles : [])
        .map((file) => String(file).slice(0, 200))
        .slice(0, 10),
      suggestedFix: String(result.data.suggestedFix ?? '').slice(0, 3000),
      confidence: ['low', 'medium', 'high'].includes(result.data.confidence)
        ? result.data.confidence
        : 'low',
    };
    await ctx.runMutation(internal.admin.crashes.saveDiagnosis, {
      groupId,
      diagnosis: JSON.stringify(diagnosis),
    });
    return diagnosis;
  },
});

// ---------- Retention ----------

/** Deletes old reports and alerts, and resolved groups nobody has hit in months. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const BATCH = 300;
    let more = false;
    const reports = await ctx.db
      .query('crashReports')
      .withIndex('by_receivedAt', (q) =>
        q.lt('receivedAt', now - CRASH_POLICY.reportRetentionDays * DAY_MS),
      )
      .take(BATCH);
    for (const row of reports) await ctx.db.delete(row._id);
    if (reports.length === BATCH) more = true;
    const alerts = await ctx.db
      .query('crashAlerts')
      .withIndex('by_createdAt', (q) =>
        q.lt('createdAt', now - CRASH_POLICY.alertRetentionDays * DAY_MS),
      )
      .take(BATCH);
    for (const row of alerts) await ctx.db.delete(row._id);
    if (alerts.length === BATCH) more = true;
    const stale = await ctx.db
      .query('crashGroups')
      .withIndex('by_status_lastSeen', (q) =>
        q
          .eq('status', 'resolved')
          .lt('lastSeen', now - CRASH_POLICY.resolvedGroupRetentionDays * DAY_MS),
      )
      .take(BATCH);
    for (const group of stale) await ctx.db.delete(group._id);
    if (more) await ctx.scheduler.runAfter(0, internal.admin.crashes.prune, {});
    return null;
  },
});
