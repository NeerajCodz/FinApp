import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SkipLink } from '@finapp/ui/web';
import { RouteStatus } from '../../apps/web/components/feedback/RouteStatus';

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
  it('exposes SkipLink and a single focusable #main target in FinanceShell', () => {
    const shell = readFileSync(
      join(repoRoot, 'apps/web/components/finance/FinanceShell.tsx'),
      'utf8',
    );
    expect(shell).toContain('<SkipLink href="#main" />');
    expect(shell).toContain('<main id="main" tabIndex={-1}>');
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
      const name = file.split('/').pop() ?? '';
      return !standalone.has(name) && /<main\b/.test(readFileSync(file, 'utf8'));
    });
    expect(offenders).toEqual([]);
  });

  it('never applies role="alert" or role="status" directly to <main>', () => {
    const files = [
      'apps/web/components/finance/AccountNotices.tsx',
      'apps/web/components/feedback/RouteStatus.tsx',
      'apps/web/app/providers.tsx',
      'apps/web/app/group/invite/page.tsx',
    ];
    for (const rel of files) {
      const source = readFileSync(join(repoRoot, rel), 'utf8');
      expect(source, rel).not.toMatch(/<main\b[^>]*\brole=["'](alert|status)["']/);
    }
  });
});
