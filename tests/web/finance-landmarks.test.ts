import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MainLandmark, SkipLink } from '@finapp/ui/web';
import { desktopSidebarNavigation, mobileTabNavigation } from '@finapp/ui/navigation';
import { RouteStatus } from '../../apps/web/components/feedback/RouteStatus';
import {
  PEOPLE_SECTION,
  resolveActiveFinanceNavHref,
} from '../../apps/web/components/finance/financeNavigation';

const repoRoot = resolve(process.cwd(), '../..');

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('SkipLink', () => {
  it('renders a default #main skip link with finapp-skip-link class', () => {
    const markup = renderToStaticMarkup(React.createElement(SkipLink));
    expect(markup).toContain('href="#main"');
    expect(markup).toContain('class="finapp-skip-link"');
    expect(markup).toContain('>Skip to content</a>');
  });

  it('supports custom href, label, and merged className', () => {
    const markup = renderToStaticMarkup(
      React.createElement(SkipLink, { href: '#content', className: 'extra' }, 'Jump to ledger'),
    );
    expect(markup).toContain('href="#content"');
    expect(markup).toContain('class="finapp-skip-link extra"');
    expect(markup).toContain('>Jump to ledger</a>');
  });

  it('transfers focus to the hash target element on click activation', () => {
    const focus = vi.fn();
    const setAttribute = vi.fn();
    const target = {
      hasAttribute: vi.fn().mockReturnValue(false),
      setAttribute,
      focus,
    };
    const originalDocument = globalThis.document;
    globalThis.document = {
      getElementById: vi.fn((id: string) => (id === 'content' ? target : null)),
    } as unknown as Document;

    try {
      const element = SkipLink({ href: '#content' });
      const onClick = element.props.onClick as React.MouseEventHandler<HTMLAnchorElement>;
      onClick({ defaultPrevented: false } as React.MouseEvent<HTMLAnchorElement>);
      expect(setAttribute).toHaveBeenCalledWith('tabindex', '-1');
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.document = originalDocument;
    }
  });

  it('does not overwrite an existing tabindex or focus when defaultPrevented is true', () => {
    const focus = vi.fn();
    const setAttribute = vi.fn();
    const target = {
      hasAttribute: vi.fn().mockReturnValue(true),
      setAttribute,
      focus,
    };
    const originalDocument = globalThis.document;
    globalThis.document = {
      getElementById: vi.fn(() => target),
    } as unknown as Document;

    try {
      const prevented = SkipLink({
        href: '#main',
        onClick: (event) => {
          event.defaultPrevented = true;
        },
      });
      (prevented.props.onClick as React.MouseEventHandler<HTMLAnchorElement>)({
        defaultPrevented: false,
      } as React.MouseEvent<HTMLAnchorElement>);
      expect(focus).not.toHaveBeenCalled();

      const normal = SkipLink({ href: '#main' });
      (normal.props.onClick as React.MouseEventHandler<HTMLAnchorElement>)({
        defaultPrevented: false,
      } as React.MouseEvent<HTMLAnchorElement>);
      expect(setAttribute).not.toHaveBeenCalled();
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.document = originalDocument;
    }
  });
});

describe('MainLandmark', () => {
  it('renders a focusable <main id="main" tabIndex={-1}> by default', () => {
    const markup = renderToStaticMarkup(React.createElement(MainLandmark, null, 'Hello'));
    expect(markup).toBe('<main id="main" tabindex="-1" class="finapp-main-landmark">Hello</main>');
  });

  it('supports custom id, tabIndex, and merged className', () => {
    const markup = renderToStaticMarkup(
      React.createElement(MainLandmark, { id: 'content', className: 'main' }, 'Docs'),
    );
    expect(markup).toBe(
      '<main id="content" tabindex="-1" class="finapp-main-landmark main">Docs</main>',
    );
  });
});

describe('RouteStatus landmarks', () => {
  it('renders a top-level <main> with an inner role="alert" when standalone', () => {
    const markup = renderToStaticMarkup(
      React.createElement(RouteStatus, {
        title: 'Offline',
        description: 'Reconnect to continue.',
      }),
    );
    expect(markup).toMatch(/^<main\b[^>]*>/);
    expect(markup).not.toMatch(/^<main\b[^>]*\brole=/);
    expect(markup).toContain('<div role="alert"');
  });

  it('renders a <div> container instead of <main> when contained inside FinanceShell', () => {
    const markup = renderToStaticMarkup(
      React.createElement(RouteStatus, {
        contained: true,
        title: 'Something went wrong here.',
        description: 'Your saved financial data is safe.',
      }),
    );
    expect(markup).not.toContain('<main');
    expect(markup).toContain('<div role="alert"');
  });
});

describe('finance landmark invariants', () => {
  it('adopts shared SkipLink and MainLandmark across web, docs, admin, and finance shells', () => {
    const financeShell = readFileSync(
      join(repoRoot, 'apps/web/components/finance/FinanceShell.tsx'),
      'utf8',
    );
    expect(financeShell).toContain('<SkipLink href="#main" />');
    expect(financeShell).toContain(
      '<MainLandmark>{isStartingUp ? <ShellSkeleton /> : children}</MainLandmark>',
    );

    const landingPage = readFileSync(join(repoRoot, 'apps/web/app/page.tsx'), 'utf8');
    expect(landingPage).toContain('<SkipLink href="#main" />');
    expect(landingPage).toContain('<MainLandmark>');
    expect(landingPage).not.toContain('landing-skip');

    const docsLayout = readFileSync(join(repoRoot, 'apps/docs/app/layout.tsx'), 'utf8');
    expect(docsLayout).toContain('<SkipLink href="#content" />');
    expect(docsLayout).toContain('<MainLandmark id="content" className="main">');
    expect(docsLayout).not.toContain('className="skip"');

    const adminShell = readFileSync(join(repoRoot, 'apps/admin/components/Shell.tsx'), 'utf8');
    expect(adminShell).toContain('<SkipLink href="#main" />');
    expect(adminShell).toContain('<MainLandmark className="admin-main">');
    const adminSidebarIndex = adminShell.search(/<aside\b[\s\S]*?className="admin-sidebar"/);
    expect(adminSidebarIndex).toBeGreaterThan(-1);
    expect(adminShell.indexOf('<SkipLink')).toBeLessThan(adminSidebarIndex);
  });

  it('prevents nested <main> elements in ListScreens offline, loading, and empty states', () => {
    const listScreens = readFileSync(
      join(repoRoot, 'apps/web/components/finance/lists/ListScreens.tsx'),
      'utf8',
    );
    expect(listScreens).not.toMatch(/<main\b/);
  });

  it('prevents nested <main> elements under apps/web/app/(finance)/', () => {
    const financeDir = join(repoRoot, 'apps/web/app/(finance)');
    const offenders = collectTsxFiles(financeDir).filter((file) =>
      /<main\b/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('prevents nested <main> elements in shell-hosted packages/ui/src/finance/web screens', () => {
    const standalone = new Set(['LockScreen.tsx', 'GroupInvitationJoinScreen.tsx']);
    const financeUiDir = join(repoRoot, 'packages/ui/src/finance/web');
    const offenders = collectTsxFiles(financeUiDir).filter((file) => {
      const name = basename(file);
      return !standalone.has(name) && /<main\b/.test(readFileSync(file, 'utf8'));
    });
    expect(offenders).toEqual([]);
  });

  it('never applies role="alert" or role="status" directly to <main>', () => {
    const files = [
      'apps/web/components/finance/AccountNotices.tsx',
      'apps/web/components/feedback/RouteStatus.tsx',
      'apps/web/app/providers.tsx',
      'apps/web/app/group/invite/screen.tsx',
    ];
    for (const rel of files) {
      const source = readFileSync(join(repoRoot, rel), 'utf8');
      expect(source, rel).not.toMatch(/<main\b[^>]*\brole=["'](alert|status)["']/);
    }
  });
});

describe('resolveActiveFinanceNavHref', () => {
  it('routes /groups and /group/* to /groups in shared mode and /network in personal mode', () => {
    for (const path of ['/groups', '/groups/new', '/group', '/group/demo', '/group/demo/split']) {
      expect(resolveActiveFinanceNavHref(path, 'shared'), `shared:${path}`).toBe('/groups');
      expect(resolveActiveFinanceNavHref(path, 'personal'), `personal:${path}`).toBe('/network');
    }
  });

  it('routes all PEOPLE_SECTION paths to /network in both modes', () => {
    for (const prefix of PEOPLE_SECTION) {
      for (const path of [prefix, `${prefix}/demo`]) {
        expect(resolveActiveFinanceNavHref(path, 'personal'), `personal:${path}`).toBe('/network');
        expect(resolveActiveFinanceNavHref(path, 'shared'), `shared:${path}`).toBe('/network');
      }
    }
  });

  it('routes /profile, /profile/*, and /settings/* solely to /profile in both modes', () => {
    for (const path of [
      '/profile',
      '/profile/demo',
      '/profile/edit',
      '/profile/support/ticket-1',
      '/settings',
      '/settings/security',
    ]) {
      expect(resolveActiveFinanceNavHref(path, 'personal'), `personal:${path}`).toBe('/profile');
      expect(resolveActiveFinanceNavHref(path, 'shared'), `shared:${path}`).toBe('/profile');
    }
  });

  it('matches standard navigation routes and avoids matching /dashboard subpaths', () => {
    expect(resolveActiveFinanceNavHref('/dashboard', 'personal')).toBe('/dashboard');
    expect(resolveActiveFinanceNavHref('/dashboard/sub', 'personal')).toBeNull();
    expect(resolveActiveFinanceNavHref('/activity', 'shared')).toBe('/activity');
    expect(resolveActiveFinanceNavHref('/activity/tx-1', 'personal')).toBe('/activity');
    expect(resolveActiveFinanceNavHref('/accounts/acc-1', 'shared')).toBe('/accounts');
    expect(resolveActiveFinanceNavHref('/lists/list-1', 'personal')).toBe('/lists');
    expect(resolveActiveFinanceNavHref('/goals/goal-1', 'shared')).toBe('/goals');
    expect(resolveActiveFinanceNavHref('/categories/cat-1', 'personal')).toBe('/categories');
    expect(resolveActiveFinanceNavHref('/recurring/rec-1', 'shared')).toBe('/recurring');
    expect(resolveActiveFinanceNavHref('/notifications', 'personal')).toBe('/notifications');
    expect(resolveActiveFinanceNavHref('/trash', 'personal')).toBeNull();
  });

  it('guarantees at most one active link per nav landmark across personal and shared modes', () => {
    const personalDesktopHrefs = [...desktopSidebarNavigation.map((item) => item.href), '/profile'];
    const sharedDesktopHrefs = [
      ...desktopSidebarNavigation.map((item) => item.href),
      '/groups',
      '/profile',
    ];
    const personalMobileHrefs = [
      mobileTabNavigation[0].href,
      mobileTabNavigation[1].href,
      desktopSidebarNavigation[3].href,
      mobileTabNavigation[3].href,
    ];
    const sharedMobileHrefs = [
      mobileTabNavigation[0].href,
      mobileTabNavigation[1].href,
      '/groups',
      mobileTabNavigation[3].href,
    ];

    const samplePaths = [
      '/dashboard',
      '/activity',
      '/groups',
      '/group/demo',
      '/network',
      '/people',
      '/people/alex',
      '/messages',
      '/messages/thread-1',
      '/profile',
      '/profile/demo',
      '/settings/security',
      '/lists/123',
      '/accounts/456',
    ];

    for (const path of samplePaths) {
      const personalActive = resolveActiveFinanceNavHref(path, 'personal');
      const sharedActive = resolveActiveFinanceNavHref(path, 'shared');

      expect(
        personalDesktopHrefs.filter((href) => href === personalActive).length,
        `personal desktop ${path}`,
      ).toBeLessThanOrEqual(1);
      expect(
        personalMobileHrefs.filter((href) => href === personalActive).length,
        `personal mobile ${path}`,
      ).toBeLessThanOrEqual(1);
      expect(
        sharedDesktopHrefs.filter((href) => href === sharedActive).length,
        `shared desktop ${path}`,
      ).toBeLessThanOrEqual(1);
      expect(
        sharedMobileHrefs.filter((href) => href === sharedActive).length,
        `shared mobile ${path}`,
      ).toBeLessThanOrEqual(1);
    }
  });
});
