'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useResponsiveDrawer } from '@finapp/ui/web';

type Nav = { id: string; title: string; pages: { title: string; href: string }[] }[];

type DocsNavContextValue = {
  open: boolean;
  sidebarId: string;
  toggle: () => void;
  close: () => void;
};

const DocsNavContext = createContext<DocsNavContextValue | null>(null);

function useDocsNav() {
  const ctx = useContext(DocsNavContext);
  if (!ctx) {
    throw new Error('useDocsNav must be used within DocsNavProvider');
  }
  return ctx;
}

export function DocsNavProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const sidebarId = useId();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  const toggle = useCallback(() => setOpen((value) => !value), []);
  const close = useCallback(() => setOpen(false), []);

  const value = useMemo(
    () => ({ open, sidebarId, toggle, close }),
    [open, sidebarId, toggle, close],
  );

  return <DocsNavContext.Provider value={value}>{children}</DocsNavContext.Provider>;
}

export function MenuButton() {
  const { open, sidebarId, toggle } = useDocsNav();
  return (
    <button
      type="button"
      className="icon-button menu-button"
      aria-label={open ? 'Close navigation' : 'Open navigation'}
      aria-expanded={open}
      aria-controls={sidebarId}
      onClick={toggle}
    >
      <span aria-hidden="true">☰</span>
    </button>
  );
}

export function Sidebar({ nav }: { nav: Nav }) {
  const pathname = usePathname();
  const { open, sidebarId, close } = useDocsNav();
  const drawerRef = useRef<HTMLElement>(null);
  const { isDrawerOpen } = useResponsiveDrawer({
    open,
    onClose: close,
    drawerRef,
    mediaQuery: '(max-width: 860px)',
  });

  return (
    <aside
      id={sidebarId}
      ref={drawerRef}
      className="sidebar"
      data-open={open}
      aria-label="Documentation"
      role={isDrawerOpen ? 'dialog' : undefined}
      aria-modal={isDrawerOpen ? true : undefined}
      tabIndex={isDrawerOpen ? -1 : undefined}
    >
      <nav>
        {nav.map((section) => (
          <div key={section.id} className="sidebar-section">
            <p className="sidebar-title">{section.title}</p>
            <ul>
              {section.pages.map((page) => (
                <li key={page.href}>
                  <Link href={page.href} aria-current={pathname === page.href ? 'page' : undefined}>
                    {page.title}
                  </Link>
                </li>
              ))}
              {section.id === 'developers' ? (
                <li>
                  <Link
                    href="/api-reference"
                    aria-current={pathname === '/api-reference' ? 'page' : undefined}
                  >
                    API reference
                  </Link>
                </li>
              ) : null}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
