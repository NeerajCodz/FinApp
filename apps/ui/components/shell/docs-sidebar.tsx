'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Monitor, Moon, Sun, X } from 'lucide-react';
import { useTheme } from '@finapp/ui/web';
import { CATALOG_CATEGORIES, entriesByCategory, searchCatalog } from '@/lib/catalog';
import { resolveMaturity } from '@/lib/maturity';
import { NAV_LINKS, componentHref } from '@/lib/site';

const GUIDE = ['overview', 'getting-started', 'theme', 'native'];
const EXPLORE = ['components', 'blocks', 'charts', 'widgets', 'icons', 'illustrations'];

function NavLinkItem({ href, label, badge }: { href: string; label: string; badge?: string }) {
  const pathname = usePathname();
  const active = href === '/' ? pathname === '/' : pathname === href;
  return (
    <li>
      <Link className="sc-nav-link" href={href} aria-current={active ? 'page' : undefined}>
        <span>{label}</span>
        {badge ? <small className="sc-subtle">{badge}</small> : null}
      </Link>
    </li>
  );
}

export function DocsSidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [filter, setFilter] = React.useState('');
  const { appearance, setAppearance } = useTheme();
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const matches = filter.trim() ? new Set(searchCatalog(filter).map((e) => e.slug)) : null;
  const links = (sections: string[]) => NAV_LINKS.filter((link) => sections.includes(link.section));

  return (
    <>
      {open ? <div className="sc-sidebar__backdrop" onClick={onClose} aria-hidden="true" /> : null}
      <aside className="sc-sidebar" data-open={open} aria-label="Documentation">
        <div className="sc-sidebar__close">
          <div className="sc-theme-switch" role="group" aria-label="Appearance">
            {(
              [
                ['light', 'Light theme', Sun],
                ['dark', 'Dark theme', Moon],
                ['system', 'System theme', Monitor],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-label={label}
                aria-pressed={appearance === value}
                onClick={() => setAppearance(value)}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
          <span className="sc-header__spacer" />
          <button
            ref={closeRef}
            type="button"
            className="sc-icon-btn"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="Library">
          <div className="sc-nav-group">
            <h2>Guide</h2>
            <ul>
              {links(GUIDE).map((link) => (
                <NavLinkItem key={link.href} href={link.href} label={link.label} />
              ))}
            </ul>
          </div>
          <div className="sc-nav-group">
            <h2>Explore</h2>
            <ul>
              {links(EXPLORE).map((link) => (
                <NavLinkItem key={link.href} href={link.href} label={link.label} />
              ))}
            </ul>
          </div>
          <label className="sc-visually-hidden" htmlFor="sidebar-filter">
            Filter components
          </label>
          <input
            id="sidebar-filter"
            className="sc-sidebar__filter"
            placeholder="Filter components"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {CATALOG_CATEGORIES.map((category) => {
            const entries = entriesByCategory(category).filter(
              (entry) => !matches || matches.has(entry.slug),
            );
            if (entries.length === 0) return null;
            return (
              <div className="sc-nav-group" key={category}>
                <h2>{category}</h2>
                <ul>
                  {entries.map((entry) => {
                    const maturity = resolveMaturity(entry);
                    return (
                      <NavLinkItem
                        key={entry.slug}
                        href={componentHref(entry.slug)}
                        label={entry.title}
                        badge={maturity.level === 'stable' ? undefined : maturity.label}
                      />
                    );
                  })}
                </ul>
              </div>
            );
          })}
          {matches && matches.size === 0 ? (
            <p className="sc-subtle" style={{ padding: '0 10px' }}>
              No components match “{filter}”.
            </p>
          ) : null}
        </nav>
      </aside>
    </>
  );
}
