export const notificationTypes = [
  'transaction',
  'budget',
  'goal',
  'recurring',
  'group',
  'split',
  'settlement',
  'security',
  'sync',
  'social',
  'list',
] as const;
export type NotificationType = (typeof notificationTypes)[number];
export type NotificationPreferences = Record<NotificationType, boolean>;

export const defaultNotificationPreferences: NotificationPreferences = {
  transaction: false,
  budget: true,
  goal: true,
  recurring: true,
  group: true,
  split: true,
  settlement: true,
  security: true,
  sync: true,
  social: true,
  list: true,
};

/**
 * Types introduced after preferences were first stored. When a saved preference object has no
 * value for one of them, the value of the type that used to carry those events is reused, so an
 * existing opt-out keeps working (shared-expense events were delivered as 'group' before).
 */
const inheritedPreference: Partial<Record<NotificationType, NotificationType>> = {
  split: 'group',
};

export function normalizeNotificationPreferences(value: unknown): NotificationPreferences {
  const saved =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    notificationTypes.map((type) => {
      if (typeof saved[type] === 'boolean') return [type, saved[type]];
      const parent = inheritedPreference[type];
      if (parent && typeof saved[parent] === 'boolean') return [type, saved[parent]];
      return [type, defaultNotificationPreferences[type]];
    }),
  ) as NotificationPreferences;
}

export function isNotificationType(value: unknown): value is NotificationType {
  return typeof value === 'string' && (notificationTypes as readonly string[]).includes(value);
}

export const notificationTypeLabels: Record<NotificationType, string> = {
  transaction: 'Transactions',
  // Spending alerts from category limits (the type keeps its stored `budget` value).
  budget: 'Category limits',
  goal: 'Goals',
  recurring: 'Recurring',
  group: 'Group membership',
  split: 'Shared expenses',
  settlement: 'Settlements & reminders',
  security: 'Security',
  sync: 'Sync problems',
  social: 'Friends & people',
  list: 'List sharing',
};

export const notificationEntityTypes = [
  'groupInvitation',
  'friendRequest',
  'person',
  'mcpConnection',
  'transactionList',
  'recurring',
  'sync',
  'supportTicket',
  'security',
  'account',
  'session',
  'accountDeletion',
  'developerApp',
  'transaction',
  'budget',
  'category',
  'group',
  'goal',
  'settlement',
  'paymentReminder',
  'crashGroup',
] as const;
export type NotificationEntityType = (typeof notificationEntityTypes)[number];

export function isNotificationEntityType(value: unknown): value is NotificationEntityType {
  return (
    typeof value === 'string' && (notificationEntityTypes as readonly string[]).includes(value)
  );
}

export type NotificationRoute = { type: string; entityType?: string; entityId?: string };

export type NotificationRouteMobileRewrite = {
  fromPrefix: string;
  toPrefix: string;
};

export type NotificationRouteSpec = {
  /** Canonical in-app (web) path for a notification of this entity type. */
  webPath: (notification: NotificationRoute) => string;
  /** Optional prefix rewrite when mobile Expo Router mounts the screen at a different path. */
  mobileRewrite?: NotificationRouteMobileRewrite;
  /** Representative payload used by cross-platform route verification tests. */
  sample: { type: NotificationType; entityId?: string };
};

/** Entity id of a payment reminder: the group and the creditor who sent it. */
export function paymentReminderEntityId(groupId: string, creditorId: string): string {
  return `${groupId}:${creditorId}`;
}

function encodeEntityId(entityId: string | undefined): string | null {
  return entityId ? encodeURIComponent(entityId) : null;
}

/**
 * Single declarative contract mapping every notification entity type to its canonical web route
 * and any mobile Expo Router prefix rewrite.
 */
export const notificationRouteContract: Record<NotificationEntityType, NotificationRouteSpec> = {
  groupInvitation: {
    webPath: () => '/groups?invitations=1',
    mobileRewrite: {
      fromPrefix: '/groups?invitations=1',
      toPrefix: '/(tabs)/groups?invitations=1',
    },
    sample: { type: 'group', entityId: 'invite-1' },
  },
  friendRequest: {
    webPath: () => '/people',
    sample: { type: 'social', entityId: 'request-1' },
  },
  person: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/network/person/${id}` : '/notifications';
    },
    sample: { type: 'social', entityId: 'user-1' },
  },
  mcpConnection: {
    webPath: () => '/settings/ai/mcp',
    sample: { type: 'security', entityId: 'grant-1' },
  },
  transactionList: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/lists/${id}` : '/notifications';
    },
    sample: { type: 'list', entityId: 'list-1' },
  },
  recurring: {
    webPath: () => '/recurring',
    sample: { type: 'recurring' },
  },
  sync: {
    webPath: () => '/settings/sync',
    sample: { type: 'sync' },
  },
  supportTicket: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/profile/support/${id}` : '/notifications';
    },
    mobileRewrite: {
      fromPrefix: '/profile/support/',
      toPrefix: '/support/',
    },
    sample: { type: 'security', entityId: 'ticket-1' },
  },
  security: {
    webPath: () => '/settings/security',
    sample: { type: 'security', entityId: 'challenge-1' },
  },
  account: {
    webPath: (notification) =>
      notification.type === 'security' ? '/settings/security' : '/notifications',
    sample: { type: 'security', entityId: 'user-1' },
  },
  session: {
    webPath: (notification) =>
      notification.type === 'security' ? '/settings/security' : '/notifications',
    sample: { type: 'security', entityId: 'session-1' },
  },
  accountDeletion: {
    webPath: () => '/settings/privacy',
    sample: { type: 'security', entityId: 'user-1' },
  },
  developerApp: {
    webPath: () => '/settings/developer',
    sample: { type: 'security', entityId: 'grant-1' },
  },
  transaction: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/transaction/${id}` : '/notifications';
    },
    sample: { type: 'transaction', entityId: 'tx-1' },
  },
  // Budgets became category limits: old budget alerts open Categories.
  budget: {
    webPath: (notification) => (notification.entityId ? '/categories' : '/notifications'),
    sample: { type: 'budget', entityId: 'budget-1' },
  },
  category: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/category/${id}` : '/notifications';
    },
    sample: { type: 'budget', entityId: 'category-1' },
  },
  group: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/group/${id}` : '/notifications';
    },
    sample: { type: 'group', entityId: 'group-1' },
  },
  goal: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/goals/${id}` : '/notifications';
    },
    sample: { type: 'goal', entityId: 'goal-1' },
  },
  // Settlement events carry the group id: open that group's balances to review or settle up.
  settlement: {
    webPath: (notification) => {
      const id = encodeEntityId(notification.entityId);
      return id ? `/group/${id}/balances` : '/notifications';
    },
    sample: { type: 'settlement', entityId: 'group-1' },
  },
  // Payment reminders open the settle-up form for the group with the creditor preselected.
  paymentReminder: {
    webPath: (notification) => {
      if (!notification.entityId) return '/notifications';
      const [groupId, creditorId] = notification.entityId.split(':');
      if (!groupId) return '/notifications';
      const query = new URLSearchParams({ groupId });
      if (creditorId) query.set('member', creditorId);
      return `/settle/new?${query.toString()}`;
    },
    sample: { type: 'settlement', entityId: paymentReminderEntityId('group-1', 'user-2') },
  },
  // Admin crash alerts direct operators to the separate admin console rather than a user screen.
  crashGroup: {
    webPath: () => '/notifications',
    sample: { type: 'security', entityId: 'crash-1' },
  },
};

export function notificationRoute(notification: NotificationRoute): string {
  if (!isNotificationEntityType(notification.entityType)) return '/notifications';
  return notificationRouteContract[notification.entityType].webPath(notification);
}

/**
 * Adapts a canonical notification URL to its mobile Expo Router path using the shared contract.
 * Returns null for unsafe URLs.
 */
export function mobileNotificationPath(url: unknown): string | null {
  if (!isSafeNotificationUrl(url)) return null;
  if (url === '/notifications') return '/notifications';
  for (const entityType of notificationEntityTypes) {
    const rewrite = notificationRouteContract[entityType].mobileRewrite;
    if (rewrite && url.startsWith(rewrite.fromPrefix))
      return `${rewrite.toPrefix}${url.slice(rewrite.fromPrefix.length)}`;
  }
  return url;
}

/** Only in-app paths are routable: rejects absolute and protocol-relative URLs. */
export function isSafeNotificationUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/\\')
  );
}

/** Client-facing copy for the result of `notifications.mutations.nudge`. */
export type NudgeOutcome =
  | { status: 'sent' }
  | { status: 'alreadySent' }
  /** The member turned off settlement reminders: nothing was delivered. */
  | { status: 'muted' }
  | { status: 'error'; code: string };

export function nudgeErrorCode(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const known = [
    'NOTHING_OWED',
    'INVALID_NUDGE_TARGET',
    'INSUFFICIENT_PERMISSION',
    'GROUP_NOT_FOUND',
    'AUTH_REQUIRED',
  ];
  return known.find((code) => message.includes(code)) ?? 'UNKNOWN';
}

export function nudgeMessage(outcome: NudgeOutcome, name?: string): string {
  if (outcome.status === 'sent') return name ? `Reminder sent to ${name}.` : 'Reminder sent.';
  if (outcome.status === 'alreadySent')
    return name ? `${name} was already reminded today.` : 'Already reminded today.';
  if (outcome.status === 'muted')
    return name ? `${name} has turned off payment reminders.` : 'They’ve turned off reminders.';
  if (outcome.code === 'NOTHING_OWED')
    return name
      ? `${name} doesn’t owe you anything in this group.`
      : 'Nothing is owed to you here.';
  if (outcome.code === 'AUTH_REQUIRED') return 'Sign in again to send reminders.';
  return 'Could not send the reminder. Try again.';
}
