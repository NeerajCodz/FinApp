'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  HandCoins,
  History,
  House,
  CircleUserRound,
  List,
  Tags,
  Target,
  UsersRound,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Avatar, Sheet, ShellSkeleton, SkipLink } from '@finapp/ui/web';
import { FinaiLauncher } from './FinaiLauncher';
import { UpdateBanner } from './UpdateBanner';
import {
  FinanceBrand,
  FinanceWorkspace,
  MobileFinanceNav,
  useChromeScrollPadding,
} from '@finapp/ui/finance';
import {
  desktopSidebarNavigation,
  mobileTabNavigation,
  type NavigationIconName,
} from '@finapp/ui/navigation';
import { quickAddActions } from '@finapp/ui/quick-add';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { useUnreadNotificationCount } from '@/lib/notifications';
import { NotificationToasts } from './NotificationToasts';
import { HeaderStatusActions } from './HeaderStatusActions';
import { useUnreadChatCount } from '@/lib/notifications';
import { useConvexAuth } from 'convex/react';
import { useSessionLabel } from '@/lib/security/useSessionLabel';
import { resolveUsageMode, type UsageMode } from '@convex/users/domain';
import type { LocalRecord } from '@/lib/offline/repository';

type NavItem = { href: string; label: string; icon: LucideIcon };
type SidebarProfile = LocalRecord & {
  displayName?: string;
  username?: string;
  avatarId?: string;
  avatarUrl?: string | null;
};
type SidebarSettings = LocalRecord & {
  usageMode?: UsageMode;
};
const navIcons: Record<NavigationIconName, LucideIcon> = {
  house: House,
  history: History,
  list: List,
  wallet: Wallet,
  target: Target,
  tags: Tags,
  users: UsersRound,
  calendarClock: CalendarClock,
  bell: Bell,
  chart: History,
  trash: History,
  user: CircleUserRound,
};
const navigation: NavItem[] = desktopSidebarNavigation.map((item) => ({
  href: item.href,
  label: item.label,
  icon: navIcons[item.icon],
}));
const mobileNavigation: NavItem[] = mobileTabNavigation.map((item) => ({
  href: item.href,
  label: item.label,
  icon: navIcons[item.icon],
}));
const groupsNavigation: NavItem = { href: '/groups', label: 'Groups', icon: UsersRound };
const personalNavigation: NavItem[] = [
  navigation[0],
  navigation[1],
  navigation[3],
  navigation[4],
  navigation[5],
  navigation[2],
  navigation[7],
  navigation[6],
  navigation[8],
];
const sharedNavigation: NavItem[] = [
  navigation[0],
  navigation[1],
  groupsNavigation,
  ...navigation.slice(2),
];
const personalMobileNavigation: NavItem[] = [
  mobileNavigation[0],
  mobileNavigation[1],
  navigation[3],
  mobileNavigation[3],
];
const sharedMobileNavigation: NavItem[] = [
  mobileNavigation[0],
  mobileNavigation[1],
  groupsNavigation,
  mobileNavigation[3],
];
/** People covers the hub and everything under it: people, groups, chats and profiles. */
const PEOPLE_SECTION = ['/network', '/people', '/groups', '/group', '/messages', '/profile/'];
const SHARED_QUICK_ADD_LABELS = new Set<QuickAddLabel>(['Split expense', 'Settlement']);
type QuickAddLabel = (typeof quickAddActions)[number]['label'];
const quickAddIcons: Record<QuickAddLabel, LucideIcon> = {
  Expense: ArrowUpRight,
  Income: ArrowDownLeft,
  Transfer: ArrowLeftRight,
  'Split expense': UsersRound,
  Settlement: HandCoins,
};
const QuickAddContext = createContext<(() => void) | null>(null);

export function useQuickAdd() {
  const openQuickAdd = useContext(QuickAddContext);
  if (!openQuickAdd) throw new Error('useQuickAdd must be used inside FinanceShell.');
  return openQuickAdd;
}

function QuickAddActions({ onClose, usageMode }: { onClose: () => void; usageMode: UsageMode }) {
  const personalActions = quickAddActions.filter(
    (action) => !SHARED_QUICK_ADD_LABELS.has(action.label),
  );
  const sharedActions = quickAddActions.filter((action) =>
    SHARED_QUICK_ADD_LABELS.has(action.label),
  );
  const renderAction = (action: (typeof quickAddActions)[number]) => {
    const Icon = quickAddIcons[action.label];
    return (
      <Link
        key={action.label}
        href={action.route}
        className="finance-quick-add-option"
        onClick={onClose}
      >
        <span className="finance-quick-add-icon">
          <Icon size={19} aria-hidden="true" />
        </span>
        <span className="finance-quick-add-copy">
          <span>{action.label}</span>
          <small>{action.description}</small>
        </span>
        <ArrowRight className="finance-quick-add-arrow" size={17} aria-hidden="true" />
      </Link>
    );
  };
  if (usageMode === 'shared') {
    const ordered = [quickAddActions[0], ...sharedActions, ...personalActions.slice(1)];
    return <div className="finance-quick-add-list">{ordered.map(renderAction)}</div>;
  }
  return (
    <div className="finance-quick-add-list">
      {personalActions.map(renderAction)}
      <div
        style={{
          marginTop: 8,
          paddingTop: 8,
          borderTop: '1px solid var(--finapp-border-subtle)',
          opacity: 0.85,
        }}
      >
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'var(--finapp-foreground-subtle)',
            padding: '0 4px 6px',
          }}
        >
          Shared
        </div>
        <div className="finance-quick-add-list">{sharedActions.map(renderAction)}</div>
      </div>
    </div>
  );
}

export function shouldRedirectToSignIn({
  identityReady,
  userId,
  authLoading,
  isAuthenticated,
}: {
  identityReady: boolean;
  userId: string | null;
  authLoading: boolean;
  isAuthenticated: boolean;
}): boolean {
  return identityReady && !userId && !authLoading && !isAuthenticated;
}

export function FinanceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { userId, identityReady } = useBrowserSync();
  const { records: profiles } = useLocalRecords<SidebarProfile>('profile');
  const { records: settingsRecords } = useLocalRecords<SidebarSettings>('settings');
  const usageMode = resolveUsageMode(settingsRecords[0]);
  const navigation = usageMode === 'shared' ? sharedNavigation : personalNavigation;
  const mobileNavigation =
    usageMode === 'shared' ? sharedMobileNavigation : personalMobileNavigation;
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const unreadNotifications = useUnreadNotificationCount();
  const unreadChats = useUnreadChatCount();
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  useSessionLabel(isAuthenticated);
  useChromeScrollPadding();
  const openQuickAdd = useCallback(() => setQuickAddOpen(true), []);
  const closeQuickAdd = useCallback(() => setQuickAddOpen(false), []);
  useEffect(() => {
    // Only a signed-out session goes to sign-in. Right after signing in (e.g. after the two-factor
    // code) the profile may still be loading; wait for it instead of bouncing back.
    if (shouldRedirectToSignIn({ identityReady, userId, authLoading, isAuthenticated }))
      router.replace('/sign-in');
  }, [authLoading, identityReady, isAuthenticated, router, userId]);
  const isStartingUp = !identityReady || !userId;
  const profile = profiles[0];
  const profileName = profile?.displayName?.trim() || profile?.username?.trim() || 'Your profile';
  const profileInitials =
    (profile?.displayName?.trim() || profile?.username?.trim() || 'U')
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .slice(0, 2)
      .join('')
      .toLocaleUpperCase() || 'U';

  const profileHref = '/profile';
  const isActive = (href: string) =>
    href === '/groups'
      ? pathname === '/groups' || pathname.startsWith('/groups/') || pathname.startsWith('/group/')
      : href === '/network'
        ? PEOPLE_SECTION.some((prefix) =>
            prefix.endsWith('/')
              ? pathname.startsWith(prefix)
              : pathname === prefix || pathname.startsWith(`${prefix}/`),
          )
        : pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
  const isProfileActive =
    pathname === '/profile' ||
    pathname.startsWith('/profile/') ||
    pathname === '/settings' ||
    pathname.startsWith('/settings/');

  return (
    <QuickAddContext.Provider value={openQuickAdd}>
      <SkipLink href="#main" />
      <FinanceWorkspace
        onAdd={openQuickAdd}
        brandLink={
          <Link href="/dashboard" aria-label="Finapp overview">
            <FinanceBrand />
          </Link>
        }
        navigation={
          <>
            {navigation.map(({ href, label, icon: Icon }) => {
              const badgeCount =
                href === '/notifications'
                  ? unreadNotifications
                  : href === '/network'
                    ? unreadChats.count
                    : 0;
              const badgeLabel =
                href === '/network' && unreadChats.capped
                  ? `${Math.min(99, badgeCount)}+`
                  : badgeCount > 99
                    ? '99+'
                    : String(badgeCount);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive(href) ? 'page' : undefined}
                  aria-label={badgeCount > 0 ? `${label}, ${badgeLabel} unread` : undefined}
                >
                  <Icon size={22} aria-hidden="true" />
                  <span>{label}</span>
                  {badgeCount > 0 ? (
                    <span className="finance-nav-badge" aria-hidden="true">
                      {badgeLabel}
                    </span>
                  ) : null}
                </Link>
              );
            })}
            <Link
              href={profileHref}
              className="finance-sidebar-profile"
              aria-current={isProfileActive ? 'page' : undefined}
            >
              <Avatar
                initials={profileInitials}
                label={profileName}
                size={40}
                imageUrl={profile?.avatarUrl}
                avatarId={profile?.avatarId}
              />
              <span className="finance-sidebar-profile-copy">
                <span className="finance-sidebar-profile-name">{profileName}</span>
                {profile?.username?.trim() && (
                  <span className="finance-sidebar-profile-label">
                    @{profile.username.trim().replace(/^@+/, '')}
                  </span>
                )}
              </span>
            </Link>
          </>
        }
        mobileHeaderAction={<HeaderStatusActions unread={unreadNotifications} />}
        mobileNavigation={
          <MobileFinanceNav
            onAdd={openQuickAdd}
            beforeAdd={
              <>
                {mobileNavigation.slice(0, 2).map(({ href, label, icon: Icon }) => {
                  const active = isActive(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-label={label}
                      aria-current={active ? 'page' : undefined}
                      className={active ? 'active' : ''}
                    >
                      <Icon size={22} aria-hidden="true" />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </>
            }
            afterAdd={
              <>
                {mobileNavigation.slice(2).map(({ href, label, icon: Icon }) => {
                  const active =
                    href === '/profile'
                      ? isProfileActive || pathname === profileHref
                      : isActive(href);
                  return (
                    <Link
                      key={href}
                      href={href === '/profile' ? profileHref : href}
                      aria-label={label}
                      aria-current={active ? 'page' : undefined}
                      className={active ? 'active' : ''}
                    >
                      <Icon size={22} aria-hidden="true" />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </>
            }
          />
        }
      >
        <main id="main" tabIndex={-1}>
          {isStartingUp ? <ShellSkeleton /> : children}
        </main>
      </FinanceWorkspace>
      {!isStartingUp ? (
        <>
          <Sheet visible={quickAddOpen} onClose={closeQuickAdd} title="Add">
            <QuickAddActions onClose={closeQuickAdd} usageMode={usageMode} />
          </Sheet>
          <FinaiLauncher />
          <UpdateBanner />
          <NotificationToasts />
        </>
      ) : null}
    </QuickAddContext.Provider>
  );
}
