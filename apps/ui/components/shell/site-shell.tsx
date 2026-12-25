'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SkipLink, ThemeProvider } from '@finapp/ui/web';
import { CATALOG } from '@/lib/catalog';
import type { SearchSources } from '@/lib/search';
import { NAV_LINKS } from '@/lib/site';
import { DocsSidebar } from './docs-sidebar';
import { OnPageToc } from './on-page-toc';
import { PrefsProvider, usePrefs } from './prefs';
import { SearchDialog } from './search-dialog';
import { SiteHeader } from './site-header';

function Shell({
  children,
  searchSources,
}: {
  children: React.ReactNode;
  searchSources: SearchSources;
}) {
  const pathname = usePathname();
  const { searchOpen, setSearchOpen } = usePrefs();
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
      } else if (
        event.key === '/' &&
        !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select'))
      ) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSearchOpen]);

  // Close the mobile drawer whenever the route changes.
  React.useEffect(() => setSidebarOpen(false), [pathname]);

  return (
    <>
      <SkipLink href="#main" />
      <SiteHeader
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSidebar={() => setSidebarOpen(true)}
      />
      <div className="sc-layout">
        <DocsSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
        <div className="sc-content">
          <main id="main" className="sc-main" tabIndex={-1}>
            {children}
          </main>
          <footer className="sc-footer">
            <span>
              FinApp UI · {CATALOG.length} documented exports · build{' '}
              {process.env.NEXT_PUBLIC_GIT_SHA ?? 'local'}
            </span>
            <nav aria-label="Footer" className="sc-row">
              {NAV_LINKS.filter((link) => !link.primary).map((link) => (
                <Link key={link.href} href={link.href}>
                  {link.label}
                </Link>
              ))}
            </nav>
          </footer>
        </div>
        <OnPageToc onOpenSearch={() => setSearchOpen(true)} />
      </div>
      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} sources={searchSources} />
    </>
  );
}

export function SiteShell({
  children,
  searchSources,
}: {
  children: React.ReactNode;
  searchSources: SearchSources;
}) {
  return (
    <ThemeProvider>
      <PrefsProvider>
        <Shell searchSources={searchSources}>{children}</Shell>
      </PrefsProvider>
    </ThemeProvider>
  );
}
