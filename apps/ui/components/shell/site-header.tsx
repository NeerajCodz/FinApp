'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, Monitor, Moon, Search, Sun } from 'lucide-react';
import { useTheme } from '@finapp/ui/web';
import { FinappLogo } from '@finapp/ui/finance';
import { NAV_LINKS, sectionForPath } from '@/lib/site';

const APPEARANCES = [
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
  { value: 'system', label: 'System theme', Icon: Monitor },
] as const;

export function SiteHeader({
  onOpenSearch,
  onOpenSidebar,
}: {
  onOpenSearch: () => void;
  onOpenSidebar: () => void;
}) {
  const pathname = usePathname();
  const section = sectionForPath(pathname);
  const { appearance, setAppearance } = useTheme();

  return (
    <header className="sc-header">
      <div className="sc-header__inner">
        <button
          type="button"
          className="sc-icon-btn sc-menu-btn"
          aria-label="Open navigation"
          onClick={onOpenSidebar}
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <Link href="/" className="sc-brand" aria-label="FinApp UI home">
          <FinappLogo size={28} decorative />
          finapp <small>ui</small>
        </Link>
        <nav className="sc-topnav" aria-label="Primary">
          {NAV_LINKS.filter((link) => link.primary).map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={link.section === section ? 'page' : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <span className="sc-header__spacer" />
        <button
          type="button"
          className="sc-search-trigger"
          onClick={onOpenSearch}
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={16} aria-hidden="true" />
          <span className="sc-search-trigger__label">
            Search…<span className="sc-visually-hidden"> the library</span>
          </span>
          <kbd aria-hidden="true">⌘K</kbd>
        </button>
        <div className="sc-theme-switch" role="group" aria-label="Appearance">
          {APPEARANCES.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              aria-label={label}
              aria-pressed={appearance === value}
              title={label}
              onClick={() => setAppearance(value)}
            >
              <Icon size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
        <Link
          href="/theme"
          className="sc-icon-btn"
          aria-label="Theme customizer"
          title="Theme customizer"
        >
          <span className="sc-accent-dot" aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
