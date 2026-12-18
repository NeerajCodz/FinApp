export type NavigationIconName =
  | 'house'
  | 'history'
  | 'list'
  | 'wallet'
  | 'target'
  | 'tags'
  | 'users'
  | 'calendarClock'
  | 'bell'
  | 'chart'
  | 'trash'
  | 'user';

export interface FinanceDestination {
  readonly id:
    | 'home'
    | 'activity'
    | 'lists'
    | 'accounts'
    | 'goals'
    | 'categories'
    | 'people'
    | 'groups'
    | 'recurring'
    | 'analytics'
    | 'trash'
    | 'notifications'
    | 'profile';
  readonly label: string;
  readonly description?: string;
  readonly href: string;
  readonly icon: NavigationIconName;
}

/**
 * Single source of truth for core budgeting labels, routes, and canonical icon keys
 * across desktop sidebar, mobile tab bar, Home headings, and Profile workspace tiles.
 */
export const financeDestinations = {
  home: {
    id: 'home',
    label: 'Home',
    href: '/dashboard',
    icon: 'house',
  },
  activity: {
    id: 'activity',
    label: 'Activity',
    href: '/activity',
    icon: 'history',
  },
  lists: {
    id: 'lists',
    label: 'Lists',
    description: 'Saved transaction lists',
    href: '/lists',
    icon: 'list',
  },
  accounts: {
    id: 'accounts',
    label: 'Accounts',
    description: 'Balances and activity',
    href: '/accounts',
    icon: 'wallet',
  },
  goals: {
    id: 'goals',
    label: 'Goals',
    description: 'Savings targets',
    href: '/goals',
    icon: 'target',
  },
  categories: {
    id: 'categories',
    label: 'Categories',
    description: 'Spending structure',
    href: '/categories',
    icon: 'tags',
  },
  people: {
    id: 'people',
    label: 'People',
    description: 'Friends, chats and requests',
    href: '/network',
    icon: 'users',
  },
  groups: {
    id: 'groups',
    label: 'Groups',
    description: 'Shared expenses and balances',
    href: '/groups',
    icon: 'users',
  },
  recurring: {
    id: 'recurring',
    label: 'Recurring',
    description: 'Scheduled bills and income',
    href: '/recurring',
    icon: 'calendarClock',
  },
  analytics: {
    id: 'analytics',
    label: 'Analytics',
    description: 'Patterns over time',
    href: '/analytics',
    icon: 'chart',
  },
  trash: {
    id: 'trash',
    label: 'Trash',
    description: 'Deleted items you can restore',
    href: '/trash',
    icon: 'trash',
  },
  notifications: {
    id: 'notifications',
    label: 'Notifications',
    href: '/notifications',
    icon: 'bell',
  },
  profile: {
    id: 'profile',
    label: 'Profile',
    href: '/profile',
    icon: 'user',
  },
} as const satisfies Record<string, FinanceDestination>;

/** Desktop sidebar routes on web. */
export const desktopSidebarNavigation = [
  financeDestinations.home,
  financeDestinations.activity,
  financeDestinations.lists,
  financeDestinations.accounts,
  financeDestinations.goals,
  financeDestinations.categories,
  financeDestinations.people,
  financeDestinations.recurring,
  financeDestinations.notifications,
] as const;

/** Phone bottom bar tabs (plus the centered Add action). */
export const mobileTabNavigation = [
  financeDestinations.home,
  financeDestinations.activity,
  financeDestinations.people,
  financeDestinations.profile,
] as const;

/** Complete Money workspace tiles exposed on both web and mobile Profile screens. */
export const profileWorkspaceItems = [
  financeDestinations.accounts,
  financeDestinations.categories,
  financeDestinations.goals,
  financeDestinations.recurring,
  financeDestinations.lists,
  financeDestinations.people,
  financeDestinations.groups,
  financeDestinations.analytics,
  financeDestinations.trash,
] as const;
