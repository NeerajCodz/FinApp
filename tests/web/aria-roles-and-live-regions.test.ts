import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListSkeleton, Menubar, Skeleton, TabPanel, Tabs, ThemeProvider } from '@finapp/ui/web';
import { ColumnChart, DonutChart, Heatmap, LineChart } from '@finapp/ui/charts';
import { SupportHomeScreen } from '@finapp/ui/support';
import { AnalyticsFilters } from '@finapp/ui/analytics';
import { ActivityFilters } from '@finapp/ui/activity';
import {
  AccountsIndexView,
  AccountDetailView,
  InvitationNotificationActions,
} from '@finapp/ui/finance';
import { codeTabs, renderMarkdown } from '../../apps/docs/lib/markdown';

(globalThis as { React?: typeof React }).React = React;

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

describe('Tabs and TabPanel ARIA linkage', () => {
  it('links role="tab" buttons to role="tabpanel" via aria-controls and aria-labelledby', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        Tabs,
        {
          label: 'Verification method',
          idPrefix: 'mfa',
          panelId: 'mfa-panel',
          value: 'email',
          onChange: () => {},
          tabs: [
            { value: 'totp', label: 'Authenticator app', id: 'mfa-tab-totp' },
            { value: 'email', label: 'Email code', id: 'mfa-tab-email' },
          ],
        },
        React.createElement('p', null, 'Enter your email code'),
      ),
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tab"');
    expect(markup).toContain('id="mfa-tab-totp"');
    expect(markup).toContain('id="mfa-tab-email"');
    expect(markup).toContain('aria-controls="mfa-panel"');
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('id="mfa-panel"');
    expect(markup).toContain('aria-labelledby="mfa-tab-email"');
    expect(markup.match(/role="tabpanel"/g)).toHaveLength(1);
    const tabIndices = Array.from(markup.matchAll(/tabindex="(-?\d+)"/gi), (m) => m[1]);
    expect(tabIndices).toEqual(['-1', '0']);
  });

  it('mounts hidden TabPanels for inactive tabs in inline renderPanel mode so every aria-controls resolves', () => {
    const renderedValues: string[] = [];
    const markup = renderToStaticMarkup(
      React.createElement(Tabs, {
        label: 'Account sections',
        idPrefix: 'acct',
        value: 'activity',
        onChange: () => {},
        panelClassName: 'active-panel',
        panelStyle: { display: 'flex' },
        tabs: [
          { value: 'overview', label: 'Overview' },
          { value: 'activity', label: 'Activity' },
          { value: 'settings', label: 'Settings' },
        ],
        renderPanel: (activeValue) => {
          renderedValues.push(activeValue);
          return React.createElement('p', null, `Panel for ${activeValue}`);
        },
      }),
    );

    expect(renderedValues).toEqual(['activity']);

    const controls = Array.from(markup.matchAll(/aria-controls="([^"]+)"/g), (m) => m[1]);
    expect(controls).toEqual(['acct-panel-0', 'acct-panel-1', 'acct-panel-2']);

    const panelTags = Array.from(markup.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g), (m) => m[0]);
    expect(panelTags).toHaveLength(3);

    const panelIds = panelTags.map((tag) => tag.match(/id="([^"]+)"/)?.[1]);
    expect(panelIds).toEqual(controls);

    expect(panelTags[0]).toContain('aria-labelledby="acct-tab-0"');
    expect(panelTags[0]).toContain('hidden=""');
    expect(panelTags[0]).not.toContain('active-panel');
    expect(panelTags[0]).not.toContain('display:flex');

    expect(panelTags[1]).toContain('aria-labelledby="acct-tab-1"');
    expect(panelTags[1]).not.toContain('hidden');
    expect(panelTags[1]).toContain('class="active-panel"');

    expect(panelTags[2]).toContain('aria-labelledby="acct-tab-2"');
    expect(panelTags[2]).toContain('hidden=""');

    expect(markup).toContain('Panel for activity');
    expect(markup).not.toContain('Panel for overview');
    expect(markup).not.toContain('Panel for settings');
  });

  it('mounts per-tab panelId panels in inline children mode and skips panels when tabs is empty', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        Tabs,
        {
          label: 'Custom panels',
          idPrefix: 'cust',
          value: 'first',
          onChange: () => {},
          tabs: [
            { value: 'first', label: 'First', id: 'tab-first', panelId: 'panel-first' },
            { value: 'second', label: 'Second', id: 'tab-second', panelId: 'panel-second' },
          ],
        },
        React.createElement('span', null, 'First body'),
      ),
    );

    const panelTags = Array.from(markup.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g), (m) => m[0]);
    expect(panelTags).toHaveLength(2);
    expect(panelTags[0]).toContain('id="panel-first"');
    expect(panelTags[0]).toContain('aria-labelledby="tab-first"');
    expect(panelTags[0]).not.toContain('hidden');
    expect(panelTags[1]).toContain('id="panel-second"');
    expect(panelTags[1]).toContain('aria-labelledby="tab-second"');
    expect(panelTags[1]).toContain('hidden=""');
    expect(markup).toContain('First body');

    const emptyMarkup = renderToStaticMarkup(
      React.createElement(Tabs, {
        label: 'Empty',
        idPrefix: 'empty',
        value: '',
        onChange: () => {},
        tabs: [],
        renderPanel: () => React.createElement('p', null, 'Should not render'),
      }),
    );
    expect(emptyMarkup).not.toContain('role="tabpanel"');
  });

  it('selects and renders the first inline tab if the controlled value is unavailable', () => {
    const rendered: string[] = [];
    const markup = renderToStaticMarkup(
      React.createElement(Tabs, {
        idPrefix: 'missing',
        value: 'removed',
        onChange: () => {},
        tabs: [
          { value: 'one', label: 'One' },
          { value: 'two', label: 'Two' },
        ],
        renderPanel: (value) => {
          rendered.push(value);
          return React.createElement('p', null, value);
        },
      }),
    );

    expect(markup).toContain('aria-selected="true" aria-controls="missing-panel-0" tabindex="0"');
    expect(markup).toContain(
      'id="missing-panel-0" role="tabpanel" aria-labelledby="missing-tab-0"><p>one</p>',
    );
    expect(markup).toContain(
      'id="missing-panel-1" role="tabpanel" aria-labelledby="missing-tab-1" hidden=""',
    );
    expect(rendered).toEqual(['one']);
  });

  it('supports standalone TabPanel paired with Tabs', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Tabs, {
          label: 'Sections',
          idPrefix: 'sec',
          panelId: 'sec-panel',
          value: 'a',
          onChange: () => {},
          tabs: [
            { value: 'a', label: 'Overview', id: 'sec-tab-a' },
            { value: 'b', label: 'Details', id: 'sec-tab-b' },
          ],
        }),
        React.createElement(TabPanel, {
          id: 'sec-panel',
          labelledBy: 'sec-tab-a',
          children: React.createElement('span', null, 'Overview content'),
        }),
      ),
    );

    expect(markup).toContain('aria-controls="sec-panel"');
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain('aria-labelledby="sec-tab-a"');
  });

  it('renders variant="segmented" as role="group" with aria-pressed and no tab roles', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Tabs, {
        variant: 'segmented',
        label: 'Status filter',
        value: 'open',
        onChange: () => {},
        tabs: [
          { value: 'open', label: 'Open' },
          { value: 'closed', label: 'Closed' },
        ],
      }),
    );

    expect(markup).toContain('role="group"');
    expect(markup).toContain('aria-label="Status filter"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-pressed="false"');
    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain('role="tab"');
    expect(markup).not.toContain('aria-selected=');
  });
});

describe('Menubar ARIA semantics', () => {
  it('renders role="menubar" and role="menuitemradio" with aria-checked and roving tabIndex', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Menubar, {
        ariaLabel: 'View menu',
        value: 'month',
        items: [
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' },
          { value: 'year', label: 'Year', disabled: true },
        ],
      }),
    );

    expect(markup).toContain('role="menubar"');
    expect(markup).toContain('role="menuitemradio"');
    expect(markup).toContain('aria-checked="true"');
    expect(markup).toContain('aria-checked="false"');
    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain('role="tab"');
    expect(markup).not.toContain('aria-selected=');
    const tabIndices = Array.from(markup.matchAll(/tabindex="(-?\d+)"/gi), (m) => m[1]);
    expect(tabIndices).toEqual(['-1', '0', '-1']);
  });
});

describe('Skeleton and ListSkeleton live regions', () => {
  it('keeps Skeleton decorative by default and supports optional announce prop', () => {
    const decorative = renderToStaticMarkup(React.createElement(Skeleton, { width: '50%' }));
    expect(decorative).toContain('aria-hidden="true"');
    expect(decorative).not.toContain('role="status"');
    expect(decorative).not.toContain('aria-label=');

    const announced = renderToStaticMarkup(
      React.createElement(Skeleton, { width: '50%', announce: true, label: 'Loading balance' }),
    );
    expect(announced).toContain('role="status"');
    expect(announced).toContain('aria-label="Loading balance"');
    expect(announced).not.toContain('aria-hidden="true"');
  });

  it('renders ListSkeleton with exactly one role="status" and zero nested status or progressbar roles', () => {
    const markup = renderToStaticMarkup(React.createElement(ListSkeleton, { rows: 4 }));
    const statusMatches = markup.match(/role="status"/g) ?? [];
    expect(statusMatches).toHaveLength(1);
    expect(markup).toContain('aria-busy="true"');
    expect(markup).not.toContain('role="progressbar"');
    expect(markup).toContain('Loading');
  });
});

describe('SupportHomeScreen semantic list and unread label', () => {
  it('renders tickets inside ul/li wrapping native buttons with accessible unread text', () => {
    const now = Date.now();
    const markup = renderWithTheme(
      React.createElement(SupportHomeScreen, {
        tickets: [
          {
            id: 't1',
            number: 101,
            subject: 'Sync issue',
            categoryLabel: 'Bug',
            status: 'open',
            unread: true,
            createdAt: now,
            lastMessageAt: now,
          },
        ],
        onNewTicket: () => {},
        onOpenTicket: () => {},
        onReport: () => {},
      }),
    );

    expect(markup).toContain('<ul');
    expect(markup).toContain('<li><button type="button"');
    expect(markup).not.toContain('role="listitem"');
    expect(markup).not.toContain('aria-label="New reply"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('New reply');
  });
});

describe('Interactive chart roles and persistent live regions', () => {
  it('renders role="group", aria-roledescription, and persistent role="status" on interactive charts', () => {
    const lineHtml = renderWithTheme(
      React.createElement(LineChart, {
        caption: 'Net worth',
        labels: ['Jan', 'Feb'],
        series: [{ id: 's1', label: 'Balance', values: [100, 200] }],
      }),
    );
    expect(lineHtml).toContain('role="group"');
    expect(lineHtml).toContain('aria-roledescription="interactive chart"');
    expect(lineHtml).toContain('role="status"');
    expect(lineHtml).toContain('aria-live="polite"');
    expect(lineHtml).toContain('aria-atomic="true"');

    const columnHtml = renderWithTheme(
      React.createElement(ColumnChart, {
        caption: 'Cash flow',
        labels: ['Jan', 'Feb'],
        series: [{ id: 'in', label: 'Income', values: [500, 600] }],
      }),
    );
    expect(columnHtml).toContain('role="group"');
    expect(columnHtml).toContain('aria-roledescription="interactive chart"');
    expect(columnHtml).toContain('role="status"');
    expect(columnHtml).toContain('aria-live="polite"');
    expect(columnHtml).toContain('aria-atomic="true"');

    const interactiveDonut = renderWithTheme(
      React.createElement(DonutChart, {
        caption: 'Spending',
        legend: false,
        onSelect: () => {},
        items: [{ id: '1', label: 'Food', value: 100, display: '$100' }],
      }),
    );
    expect(interactiveDonut).toContain('role="group"');
    expect(interactiveDonut).toContain('aria-roledescription="interactive chart"');
    expect(interactiveDonut).toContain('role="status"');
    expect(interactiveDonut).toContain('aria-live="polite"');
    expect(interactiveDonut).toContain('aria-atomic="true"');

    const staticDonut = renderWithTheme(
      React.createElement(DonutChart, {
        caption: 'Spending breakdown',
        legend: true,
        items: [{ id: '1', label: 'Food', value: 100, display: '$100' }],
      }),
    );
    expect(staticDonut).toContain('role="img"');
    expect(staticDonut).toContain('role="status"');
    expect(staticDonut).toContain('aria-live="polite"');
    expect(staticDonut).toContain('aria-atomic="true"');

    const heatmapHtml = renderWithTheme(
      React.createElement(Heatmap, {
        caption: 'Daily spend',
        columns: ['Mon', 'Tue'],
        rows: [{ label: 'W1', values: [10, 20] }],
      }),
    );
    expect(heatmapHtml).toContain('role="group"');
    expect(heatmapHtml).toContain('aria-roledescription="interactive chart"');
    expect(heatmapHtml).toContain('role="status"');
    expect(heatmapHtml).toContain('aria-live="polite"');
    expect(heatmapHtml).toContain('aria-atomic="true"');
  });
});

describe('Labeled filter and finance containers expose semantic roles', () => {
  it('adds role="group" to AnalyticsFilters period and navigation groups', () => {
    const markup = renderWithTheme(
      React.createElement(AnalyticsFilters, {
        periods: [{ value: 'month', label: 'Month' }],
        period: 'month',
        rangeLabel: 'Dec 2026',
        rangeStartDate: '2026-12-01',
        rangeEndDate: '2026-12-31',
        onPeriodChange: () => {},
        onRangeApply: () => {},
        onPrevious: () => {},
        onNext: () => {},
        onToday: () => {},
        canNavigate: true,
        currency: 'USD',
        currencies: ['USD'],
        onCurrencyChange: () => {},
        account: 'all',
        accounts: [],
        onAccountChange: () => {},
        category: 'all',
        categories: [],
        onCategoryChange: () => {},
        type: 'all',
        onTypeChange: () => {},
      }),
    );

    expect(markup).toContain('role="group" aria-label="Preset period"');
    expect(markup).toContain('role="group" aria-label="Navigate periods"');
    expect(markup).toContain('role="group" aria-label="Filter transactions"');
  });

  it('adds role="region" and role="group" to ActivityFilters', () => {
    const markup = renderWithTheme(
      React.createElement(ActivityFilters, {
        rangeLabel: 'Dec 2026',
        rangeStartDate: '2026-12-01',
        rangeEndDate: '2026-12-31',
        presets: [{ value: 'period:month', label: 'Month' }],
        period: 'period:month',
        onPresetSelect: () => {},
        onRangeApply: () => {},
        filters: [{ value: 'all', label: 'All' }],
        filter: 'all',
        onFilterChange: () => {},
        accounts: [],
        account: 'all',
        onAccountChange: () => {},
        categories: [],
        category: 'all',
        onCategoryChange: () => {},
      }),
    );

    expect(markup).toContain('role="region" aria-label="Activity filters"');
    expect(markup).toContain('role="group" aria-label="Period"');
    expect(markup).toContain('role="group" aria-label="Transaction type"');
  });

  it('adds role="group" to InvitationNotificationActions', () => {
    const markup = renderWithTheme(
      React.createElement(InvitationNotificationActions, {
        invitation: {
          id: 'inv-1',
          groupId: 'grp-1',
          groupName: 'Trip',
          currency: 'USD',
          inviter: { displayName: 'Alex' },
          createdAt: Date.now(),
        },
        onRespond: async () => {},
      }),
    );

    expect(markup).toContain('role="group" aria-label="Invitation actions for Trip"');
  });

  it('adds role="status" to AccountsIndexView loading grid and role="region" to AccountDetailView cash flow', () => {
    const loadingMarkup = renderWithTheme(
      React.createElement(AccountsIndexView, {
        accounts: [],
        totals: [],
        loading: true,
        onRetry: () => {},
        onAddAccount: () => {},
        onOpenAccount: () => {},
      }),
    );
    expect(loadingMarkup).toContain('role="status" aria-label="Loading accounts" aria-busy="true"');

    const detailMarkup = renderWithTheme(
      React.createElement(AccountDetailView, {
        account: {
          id: 'acc-1',
          name: 'Checking',
          type: 'bank',
          currency: 'USD',
          balanceMinor: 120000n,
          isIncludedInTotal: true,
        },
        activity: [],
        flowActivity: [],
        isBusy: false,
        onEdit: () => {},
        onRename: async () => true,
        onArchive: async () => true,
        onSetIcon: () => {},
        onSetColor: () => {},
        onAddTransaction: () => {},
        onOpenTransaction: () => {},
      }),
    );
    expect(detailMarkup).toContain(
      'role="region" aria-label="Account cash flow for the last 30 days"',
    );
  });
});

describe('Docs markdown static code tabs', () => {
  it('emits panel ids, aria-controls, and roving tabindex in codeTabs and renderMarkdown', async () => {
    const plain = codeTabs([
      { label: 'curl', lang: 'bash', code: 'curl https://example.com' },
      { label: 'TypeScript', lang: 'ts', code: 'fetch("https://example.com")' },
    ]);
    expect(plain).toMatch(
      /role="tab"[^>]*aria-selected="true"[^>]*aria-controls="tabs-\d+-panel-0"[^>]*tabindex="0"/,
    );
    expect(plain).toMatch(
      /role="tab"[^>]*aria-selected="false"[^>]*aria-controls="tabs-\d+-panel-1"[^>]*tabindex="-1"/,
    );
    expect(plain).toMatch(/role="tabpanel"[^>]*id="tabs-\d+-panel-0"/);
    expect(plain).toMatch(/role="tabpanel"[^>]*id="tabs-\d+-panel-1"/);

    const rendered = await renderMarkdown(
      [
        ':::tabs',
        '```bash title="curl"',
        'curl https://example.com',
        '```',
        '```ts title="TypeScript"',
        'fetch("https://example.com")',
        '```',
        ':::',
      ].join('\n'),
    );
    expect(rendered.html).toMatch(
      /role="tab"[^>]*aria-selected="true"[^>]*aria-controls="tabs-\d+-panel-0"[^>]*tabindex="0"/,
    );
    expect(rendered.html).toMatch(
      /role="tab"[^>]*aria-selected="false"[^>]*aria-controls="tabs-\d+-panel-1"[^>]*tabindex="-1"/,
    );
    expect(rendered.html).toMatch(/role="tabpanel"[^>]*id="tabs-\d+-panel-0"/);
    expect(rendered.html).toMatch(/role="tabpanel"[^>]*id="tabs-\d+-panel-1"/);
  });
});
