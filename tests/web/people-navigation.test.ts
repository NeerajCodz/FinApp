import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  desktopSidebarNavigation,
  mobileTabNavigation,
  profileWorkspaceItems,
} from '@finapp/ui/navigation';
import { isFinanceNavItemActive } from '../../apps/web/components/finance/FinanceShell';

const repoRoot = resolve(process.cwd(), '../..');
const readFromRoot = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

describe('desktop sidebar active-state scoping', () => {
  const sharedSidebarHrefs = [
    '/dashboard',
    '/activity',
    '/groups',
    ...desktopSidebarNavigation.slice(2).map((item) => item.href),
  ];
  const personalSidebarHrefs = desktopSidebarNavigation.map((item) => item.href);

  it('marks only Groups active for /groups and /group/[id] in shared mode', () => {
    for (const pathname of ['/groups', '/groups/new', '/group/abc123', '/group/abc123/analytics']) {
      expect(isFinanceNavItemActive('/groups', pathname, 'shared')).toBe(true);
      expect(isFinanceNavItemActive('/network', pathname, 'shared')).toBe(false);
      const activeLinks = sharedSidebarHrefs.filter((href) =>
        isFinanceNavItemActive(href, pathname, 'shared'),
      );
      expect(activeLinks).toEqual(['/groups']);
    }
  });

  it('marks only People active for /network and /people in shared mode', () => {
    for (const pathname of ['/network', '/network/analytics', '/people']) {
      expect(isFinanceNavItemActive('/network', pathname, 'shared')).toBe(true);
      expect(isFinanceNavItemActive('/groups', pathname, 'shared')).toBe(false);
      const activeLinks = sharedSidebarHrefs.filter((href) =>
        isFinanceNavItemActive(href, pathname, 'shared'),
      );
      expect(activeLinks).toEqual(['/network']);
    }
  });

  it('marks People active for /groups and /group/[id] in personal mode', () => {
    for (const pathname of ['/groups', '/group/abc123', '/network', '/people']) {
      expect(isFinanceNavItemActive('/network', pathname, 'personal')).toBe(true);
      const activeLinks = personalSidebarHrefs.filter((href) =>
        isFinanceNavItemActive(href, pathname, 'personal'),
      );
      expect(activeLinks).toEqual(['/network']);
    }
  });
});

describe('mobile bottom bar and Profile workspace parity', () => {
  it('routes slot three to People (/network) in shared mode and keeps Accounts in personal mode', () => {
    const mobileShell = readFromRoot('apps/mobile/components/AppShell.tsx');
    const webShell = readFromRoot('apps/web/components/finance/FinanceShell.tsx');

    expect(mobileTabNavigation[2]).toMatchObject({
      id: 'people',
      label: 'People',
      href: '/network',
      icon: 'users',
    });

    expect(mobileShell).toMatch(
      /sharedNavItems[\s\S]*?label:\s*mobileTabNavigation\[2\]\.label,\s*route:\s*'\/\(tabs\)\/network'/,
    );
    expect(mobileShell).toMatch(
      /personalNavItems[\s\S]*?label:\s*'Accounts',\s*route:\s*'\/accounts'/,
    );

    expect(webShell).toMatch(
      /sharedMobileNavigation[\s\S]*?mobileNavigation\[0\],\s*mobileNavigation\[1\],\s*mobileNavigation\[2\],\s*mobileNavigation\[3\]/,
    );
    expect(webShell).toMatch(
      /personalMobileNavigation[\s\S]*?mobileNavigation\[0\],\s*mobileNavigation\[1\],\s*navigation\[3\],\s*mobileNavigation\[3\]/,
    );
  });

  it('exposes People and Groups tiles with mapped users icons on web and mobile Profile', () => {
    const peopleTile = profileWorkspaceItems.find((item) => item.id === 'people');
    const groupsTile = profileWorkspaceItems.find((item) => item.id === 'groups');

    expect(peopleTile).toMatchObject({
      label: 'People',
      href: '/network',
      icon: 'users',
    });
    expect(groupsTile).toMatchObject({
      label: 'Groups',
      href: '/groups',
      icon: 'users',
    });
    expect(peopleTile?.description).toBeTruthy();
    expect(groupsTile?.description).toBeTruthy();

    expect(readFromRoot('apps/web/app/(finance)/profile/page.tsx')).toContain('users: UsersRound');
    expect(readFromRoot('apps/mobile/app/(tabs)/profile.tsx')).toContain('users: UsersRound');
  });

  it('renders friend requests and group invitations inline on web /people when Requests filter is active', () => {
    const peoplePage = readFromRoot('apps/web/app/(finance)/people/page.tsx');

    expect(peoplePage).toContain("filter === 'requests' ? renderRequestsSections() : null");
    expect(peoplePage).toContain('title="Friend requests"');
    expect(peoplePage).toContain('title="Group invitations"');
    expect(peoplePage).toContain('onRetry={retryNow}');
  });
});
