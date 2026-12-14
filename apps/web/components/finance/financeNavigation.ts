import type { UsageMode } from '@convex/users/domain';
import { desktopSidebarNavigation } from '@finapp/ui/navigation';

/** Routes under the People hub; groups are resolved separately in shared mode. */
export const PEOPLE_SECTION = ['/network', '/people', '/messages'] as const;

const GROUP_SECTION = ['/groups', '/group'] as const;

const PROFILE_SECTION = ['/profile', '/settings'] as const;

const STANDARD_NAV_HREFS = desktopSidebarNavigation
  .map((item) => item.href)
  .filter((href) => href !== '/network');

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Resolves the single canonical navigation href that should receive `aria-current="page"`
 * for the given `pathname` and `usageMode`. Returning one href guarantees at most one
 * active link per `<nav>` landmark across desktop sidebar and mobile navigation.
 */
export function resolveActiveFinanceNavHref(pathname: string, usageMode: UsageMode): string | null {
  if (GROUP_SECTION.some((prefix) => matchesPrefix(pathname, prefix))) {
    return usageMode === 'shared' ? '/groups' : '/network';
  }
  if (PROFILE_SECTION.some((prefix) => matchesPrefix(pathname, prefix))) {
    return '/profile';
  }
  if (PEOPLE_SECTION.some((prefix) => matchesPrefix(pathname, prefix))) {
    return '/network';
  }
  for (const href of STANDARD_NAV_HREFS) {
    if (pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))) {
      return href;
    }
  }
  return null;
}
