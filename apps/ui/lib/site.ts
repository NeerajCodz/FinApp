export type SiteSection =
  | 'overview'
  | 'getting-started'
  | 'components'
  | 'blocks'
  | 'charts'
  | 'widgets'
  | 'icons'
  | 'illustrations'
  | 'theme'
  | 'native';

export interface NavLink {
  section: SiteSection;
  href: string;
  label: string;
  /** Shown in the top bar (the rest live in the sidebar and search). */
  primary?: boolean;
}

export const NAV_LINKS: readonly NavLink[] = [
  { section: 'overview', href: '/', label: 'Overview', primary: true },
  { section: 'getting-started', href: '/docs/getting-started', label: 'Getting started' },
  { section: 'components', href: '/components', label: 'Components', primary: true },
  { section: 'blocks', href: '/blocks', label: 'Blocks', primary: true },
  { section: 'charts', href: '/charts', label: 'Charts', primary: true },
  { section: 'widgets', href: '/widgets', label: 'Widgets', primary: true },
  { section: 'icons', href: '/icons', label: 'Icons', primary: true },
  { section: 'illustrations', href: '/illustrations', label: 'Illustrations' },
  { section: 'theme', href: '/theme', label: 'Theme', primary: true },
  { section: 'native', href: '/native', label: 'Native', primary: true },
];

/** Which section a pathname belongs to (for active states). */
export function sectionForPath(pathname: string): SiteSection {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return 'overview';
  const match = NAV_LINKS.find((link) => link.href !== '/' && path.startsWith(link.href));
  return match?.section ?? 'overview';
}

export function componentHref(slug: string): string {
  return `/components/${slug}`;
}
