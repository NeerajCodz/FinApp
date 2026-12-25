import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@finapp/ui/web';
import {
  AccessibleChart,
  SERIES_DASHES,
  SERIES_MARKERS,
  SERIES_PATTERNS,
  Sparkline,
  SplitChart,
  TimeChart,
} from '../../apps/admin/components/charts';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);

function readRepoFile(relativePath: string): string {
  return readFileSync(`${REPO_ROOT}${relativePath}`, 'utf8');
}

function renderWithTheme(element: React.ReactNode): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Admin charts accessibility (WCAG 2.2 SC 1.1.1 & SC 1.4.1)', () => {
  it('renders AccessibleChart with role="img", aria-hidden visual, semantic table, and toggle button', () => {
    const html = renderWithTheme(
      React.createElement(AccessibleChart, {
        caption: 'Daily active users over 7 days',
        rowHeader: 'Date',
        columns: ['Active users'],
        rows: [
          { id: 'r1', label: 'Jan 1', cells: ['120'] },
          { id: 'r2', label: 'Jan 2', cells: ['145'] },
        ],
        children: React.createElement(
          'svg',
          null,
          React.createElement('rect', { width: 10, height: 10 }),
        ),
      }),
    );

    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Daily active users over 7 days"');
    expect(html).toContain('class="admin-chart__visual" aria-hidden="true"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Show data table');
    expect(html).toContain('<caption>Daily active users over 7 days</caption>');
    expect(html).toContain('<th scope="col">Date</th>');
    expect(html).toContain('<th scope="col">Active users</th>');
    expect(html).toContain('<th scope="row">Jan 1</th>');
    expect(html).toContain('<td>120</td>');
  });

  it('toggles the semantic data table visibly with keyboard-accessible button state', async () => {
    const domino = require('domino') as {
      createWindow: (html: string) => Window & typeof globalThis;
    };
    const win = domino.createWindow(
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevHTMLElement = globalThis.HTMLElement;
    const prevAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;

    Object.assign(globalThis, {
      window: win,
      document: win.document,
      HTMLElement: win.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });

    const container = win.document.getElementById('root')!;
    const root = createRoot(container);
    try {
      await React.act(async () => {
        root.render(
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(AccessibleChart, {
              caption: 'Sign-in outcomes',
              rowHeader: 'Date',
              columns: ['Succeeded', 'Failed'],
              rows: [{ id: 'd1', label: 'Jan 1', cells: ['42', '3'] }],
              children: React.createElement('div', null, 'chart'),
            }),
          ),
        );
      });

      const button = container.querySelector('button.admin-chart-toggle') as HTMLButtonElement;
      expect(button).toBeTruthy();
      expect(button.getAttribute('aria-expanded')).toBe('false');
      const tableId = button.getAttribute('aria-controls');
      expect(tableId).toBeTruthy();

      const tableWrap = win.document.getElementById(tableId!);
      expect(tableWrap).toBeTruthy();
      expect(tableWrap!.className).toBe('admin-sr-only');

      await React.act(async () => {
        button.click();
      });

      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(button.textContent).toBe('Hide data table');
      expect(tableWrap!.className).toContain('admin-chart-table-wrap');
      expect(tableWrap!.className).not.toContain('admin-sr-only');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      Object.assign(globalThis, {
        window: prevWindow,
        document: prevDocument,
        HTMLElement: prevHTMLElement,
        IS_REACT_ACT_ENVIRONMENT: prevAct,
      });
    }
  });

  it('renders TimeChart multi-series line with dash/marker legend swatches and formatted table rows', () => {
    const day1 = Date.UTC(2026, 0, 1);
    const day2 = Date.UTC(2026, 0, 2);
    const html = renderWithTheme(
      React.createElement(TimeChart, {
        caption: 'Daily activity over the last 30 days',
        kind: 'line',
        data: [
          { day: day1, signins: 100, tx: 45, group: 12, dm: 8 },
          { day: day2, signins: 120, tx: 52, group: 15, dm: 11 },
        ],
        series: [
          { key: 'signins', label: 'Sign-ins' },
          { key: 'tx', label: 'Transactions' },
          { key: 'group', label: 'Group messages' },
          { key: 'dm', label: 'Direct messages' },
        ],
      }),
    );

    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Daily activity over the last 30 days"');
    expect(html).toContain('aria-label="Chart series"');
    expect(html).toContain(`stroke-dasharray="${SERIES_DASHES[1]}"`);
    expect(html).toContain(`stroke-dasharray="${SERIES_DASHES[2]}"`);
    expect(html).toContain(`stroke-dasharray="${SERIES_DASHES[3]}"`);
    expect(html).toContain('<th scope="col">Sign-ins</th>');
    expect(html).toContain('<th scope="col">Direct messages</th>');
    expect(html).toContain('<th scope="row">Jan 1</th>');
    expect(html).toContain('<td>100</td>');
    expect(html).toContain('<td>11</td>');
    expect(SERIES_MARKERS.length).toBeGreaterThanOrEqual(4);
  });

  it('renders TimeChart stacked bar with unique SVG pattern swatches and SplitChart with values and shares', () => {
    const day1 = Date.UTC(2026, 0, 1);
    const html = renderWithTheme(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(TimeChart, {
          caption: 'Sign-in outcomes over 14 days',
          kind: 'bar',
          data: [{ day: day1, success: 80, failed: 15, blocked: 5 }],
          series: [
            { key: 'success', label: 'Succeeded' },
            { key: 'failed', label: 'Failed' },
            { key: 'blocked', label: 'Blocked' },
          ],
        }),
        React.createElement(SplitChart, {
          caption: 'Active users by platform over 30 days',
          data: [
            { label: 'iOS', value: 60 },
            { label: 'Android', value: 30 },
            { label: 'Web', value: 10 },
          ],
        }),
      ),
    );

    expect(SERIES_PATTERNS).toContain('solid');
    expect(SERIES_PATTERNS).toContain('diagonal');
    expect(SERIES_PATTERNS).toContain('crosshatch');
    expect(SERIES_PATTERNS).toContain('horizontal');

    // Pattern IDs rendered in legend swatches are unique across charts.
    const patternIds = [...html.matchAll(/<pattern id="([^"]+)"/g)].map((m) => m[1]);
    expect(patternIds.length).toBeGreaterThanOrEqual(4);
    expect(new Set(patternIds).size).toBe(patternIds.length);

    // SplitChart structured legend displays label, formatted value, and percentage share.
    expect(html).toContain('aria-label="Active users by platform over 30 days"');
    expect(html).toContain('60 (60%)');
    expect(html).toContain('30 (30%)');
    expect(html).toContain('10 (10%)');
    expect(html).toContain('<th scope="col">Category</th>');
    expect(html).toContain('<th scope="col">Value</th>');
    expect(html).toContain('<th scope="col">Share</th>');
    expect(html).toContain('<th scope="row">iOS</th>');
  });

  it('renders Sparkline with role="img", aria-label, and aria-hidden inner bars', () => {
    const html = renderToStaticMarkup(
      React.createElement(Sparkline, { values: [0, 2, 1, 5, 0, 3, 4] }),
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Last 7 days: 0, 2, 1, 5, 0, 3, 4"');
    const hiddenBars = html.match(/aria-hidden="true"/g) ?? [];
    expect(hiddenBars).toHaveLength(7);
  });

  it('passes descriptive caption props at all 14 TimeChart and SplitChart call sites and removes local Sparkline', () => {
    const pagePaths = [
      'apps/admin/app/(console)/client.tsx',
      'apps/admin/app/(console)/analytics/page.tsx',
      'apps/admin/app/(console)/crashes/client.tsx',
      'apps/admin/app/(console)/crashes/[groupId]/page.tsx',
      'apps/admin/app/(console)/groups/[groupId]/page.tsx',
      'apps/admin/app/(console)/security/page.tsx',
    ];

    let totalChartCalls = 0;
    for (const filePath of pagePaths) {
      const source = readRepoFile(filePath);
      const tags = source.match(/<(TimeChart|SplitChart)\b[\s\S]*?\/>/g) ?? [];
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag).toMatch(/\bcaption=/);
        totalChartCalls += 1;
      }
    }
    expect(totalChartCalls).toBe(14);

    const crashesSource = readRepoFile('apps/admin/app/(console)/crashes/client.tsx');
    expect(crashesSource).not.toContain('function Sparkline(');
    expect(crashesSource).toContain(
      "import { Sparkline, SplitChart, TimeChart } from '@/components/charts'",
    );
  });
});
