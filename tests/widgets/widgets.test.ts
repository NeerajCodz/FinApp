import { describe, expect, it } from 'vitest';
import { arcPath, barPath, linePath, niceTicks } from '@finapp/ui/charts/core';
import { darkTokens, lightTokens } from '@finapp/ui/tokens';
import {
  WIDGET_MIME_TYPE,
  createKit,
  getWidget,
  listWidgets,
  renderWidget,
  widgetByUri,
  widgetCss,
  widgetForTool,
  widgetHtml,
  widgetIdForTool,
  widgetResourceMeta,
  widgetScript,
  widgetToolMeta,
} from '@finapp/widgets';
import { toolCatalog } from '@finapp/mcp/server';

const widgets = listWidgets();
const LEGACY_URIS: Record<string, string> = {
  overview: 'ui://finapp/overview.v1.html',
  transactions: 'ui://finapp/transactions.v1.html',
  groupBalances: 'ui://finapp/group-balances.v1.html',
  expense: 'ui://finapp/expense.v1.html',
  settleUp: 'ui://finapp/settle-up.v1.html',
};
const EXTERNAL_URL = /https?:\/\//i;

/** Evaluates the serialized kit and renders exactly as the browser does (no DOM needed). */
function clientViews(id: string) {
  const widget = getWidget(id)!;
  const script = widgetScript(widget, getWidget);
  const head = script.slice(0, script.indexOf('(function () {'));
  // A fresh function scope: the serialized code may only use globals and what it defines.
  return new Function(`${head}\nreturn { KIT: KIT, VIEWS: VIEWS, EMPTY: EMPTY };`)() as {
    KIT: ReturnType<typeof createKit>;
    VIEWS: Record<string, (data: unknown, kit: unknown) => string>;
    EMPTY: unknown;
  };
}

const NAME_KEYS = new Set([
  'name',
  'title',
  'url',
  'displayName',
  'merchant',
  'label',
  'note',
  'text',
  'body',
  'description',
  'groupName',
  'senderName',
  'fromName',
  'toName',
  'categoryName',
  'accountName',
  'subtitle',
  'summary',
  'question',
  'answer',
  'reason',
  'detail',
  'person',
  'group',
  'goal',
  'client',
  'category',
  'paidBy',
  'actor',
  'account',
  'place',
  'method',
  'employer',
  'location',
  'tag',
]);
const XSS = '<script>alert(1)</script><img src=x onerror=alert(1)>';

function poison(value: unknown, key = ''): unknown {
  if (typeof value === 'string') return NAME_KEYS.has(key) ? XSS + value : value;
  if (Array.isArray(value)) {
    // Arrays of plain strings (labels, tags, names) are user text too.
    return value.map((entry) => (typeof entry === 'string' ? XSS + entry : poison(entry)));
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, poison(v, k)]));
  return value;
}

describe('refund-aware widget summaries', () => {
  it('shows negative net category and account spending instead of omitting refunds', () => {
    const categories = [
      { name: 'Food', amountMinor: 7000 },
      { name: 'Shopping', amountMinor: -3000 },
    ];
    for (const id of ['spending.byCategory', 'spending.categoryRanking']) {
      const html = renderWidget(id, { currency: 'USD', period: 'This month', categories });
      expect(html).toContain('Food');
      expect(html).toContain('Shopping');
      expect(html).toContain('−$30.00');
      expect(html).not.toContain('class="donut"');
      const client = clientViews(id);
      expect(
        client.VIEWS[id]!({ currency: 'USD', period: 'This month', categories }, client.KIT),
      ).toBe(html);
    }
    const html = renderWidget('spending.byAccount', {
      currency: 'USD',
      period: 'This month',
      accounts: [
        { name: 'Card', type: 'card', spentMinor: 7000 },
        { name: 'Bank', type: 'bank', spentMinor: -3000 },
      ],
    });
    expect(html).toContain('Bank');
    expect(html).toContain('−$30.00');
    expect(html).not.toContain('class="donut"');
  });

  it('keeps negative spending in period totals without an invalid income split', () => {
    const html = renderWidget('cashflow.periodSummary', {
      currency: 'USD',
      incomeMinor: 5000,
      spentMinor: -3000,
      startAt: 0,
      endAt: 86400000,
    });
    expect(html).toContain('−$30.00');
    expect(html).toContain('+$80.00');
    expect(html).not.toContain('Income split');
  });

  it('keeps refunds as account inflows and expenses as gross outflows', () => {
    const html = renderWidget('accounts.activity', {
      account: { name: 'Bank', type: 'bank', currency: 'USD', balanceMinor: 0 },
      transactions: [
        {
          id: '1',
          title: 'Purchase',
          type: 'expense',
          amountMinor: 10000,
          currency: 'USD',
          occurredAt: 0,
        },
        {
          id: '2',
          title: 'Refund',
          type: 'refund',
          amountMinor: 3000,
          currency: 'USD',
          occurredAt: 0,
        },
        {
          id: '3',
          title: 'Pay',
          type: 'income',
          amountMinor: 5000,
          currency: 'USD',
          occurredAt: 0,
        },
      ],
    });
    expect(html).toContain('$80.00');
    expect(html).toContain('$100.00');
  });
});

describe('widget registry', () => {
  it('has at least 150 widgets with unique ids and URIs', () => {
    expect(widgets.length).toBeGreaterThanOrEqual(150);
    expect(new Set(widgets.map((widget) => widget.id)).size).toBe(widgets.length);
    expect(new Set(widgets.map((widget) => widget.uri)).size).toBe(widgets.length);
  });

  it('keeps the original five URIs and names everything else ui://finapp/<domain>.<name>.v<n>.html', () => {
    for (const [id, uri] of Object.entries(LEGACY_URIS)) {
      expect(getWidget(id)?.uri).toBe(uri);
      expect(widgetByUri(uri)?.id).toBe(id);
    }
    for (const widget of widgets) {
      if (LEGACY_URIS[widget.id]) continue;
      expect(widget.id.startsWith(`${widget.domain}.`)).toBe(true);
      expect(widget.uri).toBe(`ui://finapp/${widget.id}.v${widget.version}.html`);
    }
  });

  it('gives every widget a title, description and at least one example', () => {
    for (const widget of widgets) {
      expect(widget.title.length, widget.id).toBeGreaterThan(2);
      expect(widget.description.length, widget.id).toBeGreaterThan(20);
      expect(widget.examples.length, widget.id).toBeGreaterThan(0);
    }
  });

  it('resolves bundled views', () => {
    for (const widget of widgets)
      for (const view of widget.views ?? [])
        expect(getWidget(view), `${widget.id} → ${view}`).toBeDefined();
  });
});

describe.each(widgets.map((widget) => [widget.id]))('%s', (id) => {
  const widget = getWidget(id)!;

  it('renders every example and its empty state', () => {
    for (const example of widget.examples) {
      const html = renderWidget(id, example);
      expect(html.length).toBeGreaterThan(80);
      if (id === 'lists.link') {
        // The owner needs the URL as copyable text. The widget must not embed a link or resource.
        const shareText = /<dd>https:\/\/finapp\.example\/list\/shared\/[a-f0-9]{64}<\/dd>/;
        expect(html).toMatch(shareText);
        expect(html.replace(shareText, '')).not.toMatch(EXTERNAL_URL);
      } else {
        expect(html).not.toMatch(EXTERNAL_URL);
      }
      expect(html).not.toContain('undefined');
      expect(html).not.toContain('NaN');
    }
    const empty = renderWidget(id, widget.empty);
    expect(empty.length).toBeGreaterThan(40);
    expect(empty).toContain('data-empty');
    expect(renderWidget(id, null)).toBe(empty);
  });

  it('escapes user-provided strings', () => {
    const poisoned = poison(widget.examples[0]);
    const html = renderWidget(id, poisoned);
    expect(html).not.toMatch(/<script|<img/i);
    // Widgets whose sample carries free text must show it, escaped.
    if (JSON.stringify(poisoned) !== JSON.stringify(widget.examples[0]))
      expect(html).toContain('&lt;script&gt;');
  });

  it('serves a self-contained MCP App document that renders in the client exactly like the server', () => {
    const doc = widgetHtml(id);
    expect(doc).toContain(`data-widget="${id}"`);
    expect(doc).toContain('ui/initialize');
    expect(doc).not.toMatch(/<script[^>]+src=|<link[^>]+href=|https?:\/\//i);
    // The whole client script must at least parse.
    const script = widgetScript(widget, getWidget);
    expect(() => new Function(script)).not.toThrow();
    const client = clientViews(id);
    expect(client.VIEWS[id]!(widget.examples[0], client.KIT)).toBe(
      renderWidget(id, widget.examples[0]),
    );
    expect(client.VIEWS[id]!(client.EMPTY, client.KIT)).toBe(renderWidget(id, widget.empty));
  });
});

describe('tool links', () => {
  const tools = new Set(toolCatalog().map((tool) => tool.name));

  it('maps only existing tools to existing widgets', () => {
    for (const [tool, id] of Object.entries(widgetForTool)) {
      expect(tools.has(tool), tool).toBe(true);
      expect(getWidget(id), id).toBeDefined();
      expect(widgetIdForTool(tool)).toBe(id);
    }
  });

  it('builds MCP Apps and ChatGPT metadata', () => {
    const meta = widgetToolMeta('groupBalances');
    expect(meta).toMatchObject({
      ui: { resourceUri: 'ui://finapp/group-balances.v1.html' },
      'openai/outputTemplate': 'ui://finapp/group-balances.v1.html',
    });
    expect(widgetResourceMeta(getWidget('overview')!).ui.csp).toEqual({
      connectDomains: [],
      resourceDomains: [],
    });
    expect(WIDGET_MIME_TYPE).toBe('text/html;profile=mcp-app');
  });
});

describe('kit', () => {
  const k = createKit();

  it('escapes HTML in text and attributes', () => {
    expect(k.esc(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
    expect(k.row({ title: XSS, tip: '"><script>' })).not.toMatch(/<script|<img/);
  });

  it('formats minor units without float drift and honours currency digits', () => {
    expect(k.money(12345, 'INR')).toBe('₹123.45');
    expect(k.money('-500', 'USD')).toBe('−$5.00');
    expect(k.money(1500, 'JPY')).toBe('¥1,500');
    expect(k.money(1_250_000_00, 'INR', { compact: true })).toBe('₹1.3M');
    expect(
      k.amount({ amountMinor: '100', amountFormatted: '-₹1.00', currency: 'INR' }, 'amount'),
    ).toBe('−₹1.00');
  });

  it('matches the shared chart math in @finapp/ui', () => {
    expect(k.niceTicks(0, 937, 4)).toEqual(niceTicks(0, 937, 4));
    expect(k.niceTicks(-120, 480, 4)).toEqual(niceTicks(-120, 480, 4));
    expect(k.barPath(10, 20, 100, 30)).toBe(barPath(10, 20, 100, 30));
    expect(k.barPath(10, 20, 100, 160)).toBe(barPath(10, 20, 100, 160));
    expect(k.arcPath(50, 50, 50, 30, 0, 1.2)).toBe(arcPath(50, 50, 50, 30, 0, 1.2));
    const pts: Array<[number, number]> = [
      [0, 10],
      [10, 30],
      [20, 5],
      [30, 25],
    ];
    expect(k.linePath(pts)).toBe(linePath(pts.map(([x, y]) => ({ x, y }))));
  });

  it('caps bars at 24px, folds categories past eight into Other and adds hidden data tables', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ label: `C${i}`, value: 100 - i }));
    const folded = k.fold(many);
    expect(folded).toHaveLength(8);
    expect(folded[7]!.label).toBe('Other');
    const donut = k.donut({ items: many, currency: 'INR' });
    expect(donut).toContain('Other');
    expect(donut).not.toContain('var(--s9)');
    const chart = k.columns({ labels: ['A', 'B'], series: [{ name: 'x', values: [1, 2] }] });
    expect(chart).toContain('class="sr-only"');
    for (const match of chart.matchAll(
      /M([\d.]+) [\d.]+V[\d.]+Q[\d.]+ [\d.]+ [\d.]+ [\d.]+H([\d.]+)/g,
    ))
      expect(Number(match[2]) - Number(match[1])).toBeLessThanOrEqual(24);
  });
});

describe('pending account balance widget rendering', () => {
  it('labels incomplete subtotals and pending totals in overview and accounts.list with client parity', () => {
    const overviewData = {
      currency: 'INR',
      incomeMinor: 50_000,
      spentMinor: 12_000,
      netMinor: 38_000,
      totals: [
        { currency: 'INR', balanceMinor: '75000', balanceFormatted: '₹750.00' },
        { currency: 'GBP', balanceMinor: '4000', balanceFormatted: '£40.00' },
      ],
      incompleteTotals: [
        {
          currency: 'USD',
          status: 'pending_migration' as const,
          readyAccountCount: 1,
          pendingAccountCount: 1,
          knownSubtotalMinor: '10000',
          knownSubtotalFormatted: '$100.00',
        },
        {
          currency: 'EUR',
          status: 'pending_migration' as const,
          readyAccountCount: 0,
          pendingAccountCount: 2,
        },
      ],
      accounts: [
        {
          id: '1',
          name: 'USD Checking',
          type: 'bank',
          currency: 'USD',
          balanceMinor: '10000',
          balanceFormatted: '$100.00',
          balanceStatus: 'ready' as const,
          isIncludedInTotal: true,
        },
        {
          id: '2',
          name: 'USD Legacy',
          type: 'bank',
          currency: 'USD',
          balanceStatus: 'pending_migration' as const,
          isIncludedInTotal: true,
        },
        {
          id: '3',
          name: 'EUR Main',
          type: 'bank',
          currency: 'EUR',
          balanceStatus: 'pending_migration' as const,
          isIncludedInTotal: true,
        },
        {
          id: '4',
          name: 'EUR Card',
          type: 'card',
          currency: 'EUR',
          balanceStatus: 'pending_migration' as const,
          isIncludedInTotal: true,
        },
        {
          id: '5',
          name: 'INR Bank',
          type: 'bank',
          currency: 'INR',
          balanceMinor: '75000',
          balanceFormatted: '₹750.00',
          balanceStatus: 'ready' as const,
          isIncludedInTotal: true,
        },
        {
          id: '6',
          name: 'GBP Current',
          type: 'bank',
          currency: 'GBP',
          balanceMinor: '4000',
          balanceFormatted: '£40.00',
          balanceStatus: 'ready' as const,
          isIncludedInTotal: true,
        },
        {
          id: '7',
          name: 'GBP Excluded',
          type: 'bank',
          currency: 'GBP',
          balanceStatus: 'pending_migration' as const,
          isIncludedInTotal: false,
        },
        {
          id: '8',
          name: 'JPY Excluded',
          type: 'bank',
          currency: 'JPY',
          balanceStatus: 'pending_migration' as const,
          isIncludedInTotal: false,
        },
      ],
    };

    const overviewHtml = renderWidget('overview', overviewData);
    expect(overviewHtml).toContain('Balance INR');
    expect(overviewHtml).toContain('Balance GBP');
    expect(overviewHtml).toContain('Known subtotal USD');
    expect(overviewHtml).toContain('$100.00');
    expect(overviewHtml).toContain('1 account updating');
    expect(overviewHtml).not.toContain('Balance USD');
    expect(overviewHtml).toContain('Balance EUR');
    expect(overviewHtml).toContain('2 accounts updating');
    expect(overviewHtml).toContain('Updating…');
    expect(overviewHtml).not.toContain('Balance JPY');
    const overviewClient = clientViews('overview');
    expect(overviewClient.VIEWS.overview!(overviewData, overviewClient.KIT)).toBe(overviewHtml);

    const accountListData = { items: overviewData.accounts };
    const accountListHtml = renderWidget('accounts.list', accountListData);
    expect(accountListHtml).toContain('Total INR');
    expect(accountListHtml).toContain('Total GBP');
    expect(accountListHtml).toContain('Known subtotal USD');
    expect(accountListHtml).toContain('$100.00');
    expect(accountListHtml).not.toContain('Total USD');
    expect(accountListHtml).toContain('Total EUR');
    expect(accountListHtml).toContain('Updating…');
    expect(accountListHtml).not.toContain('Total JPY');
    const accountListClient = clientViews('accounts.list');
    expect(accountListClient.VIEWS['accounts.list']!(accountListData, accountListClient.KIT)).toBe(
      accountListHtml,
    );
  });
});

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  if (!match) throw new Error(`Expected 6-digit hex color, received "${hex}"`);
  return {
    r: Number.parseInt(match[1]!, 16),
    g: Number.parseInt(match[2]!, 16),
    b: Number.parseInt(match[3]!, 16),
  };
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexRgb(hex);
  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseCssVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars[match[1]!] = match[2]!.trim();
  }
  return vars;
}

describe('widget control border contrast', () => {
  it('defines --line-control from @finapp/ui/tokens and meets WCAG 2.2 SC 1.4.11 (3:1) on widget surfaces', () => {
    const lightBlock = /:root\s*\{([^}]*)\}/.exec(widgetCss)?.[1];
    const darkBlock = /:root\[data-theme='dark'\]\s*\{([^}]*)\}/.exec(widgetCss)?.[1];
    expect(lightBlock).toBeDefined();
    expect(darkBlock).toBeDefined();

    const lightVars = parseCssVars(lightBlock!);
    const darkVars = parseCssVars(darkBlock!);

    expect(lightVars['--line-control']).toBe(lightTokens.borderControl);
    expect(darkVars['--line-control']).toBe(darkTokens.borderControl);

    for (const [mode, vars] of [
      ['light', lightVars],
      ['dark', darkVars],
    ] as const) {
      const borderColor = vars['--line-control']!;
      for (const surface of ['--bg', '--panel', '--panel2'] as const) {
        const bgColor = vars[surface];
        expect(bgColor, `${mode} ${surface}`).toBeDefined();
        expect(
          contrastRatio(borderColor, bgColor!),
          `${mode} --line-control (${borderColor}) on ${surface} (${bgColor})`,
        ).toBeGreaterThanOrEqual(3);
      }
    }

    expect(widgetCss).toMatch(/\.sw\s*\{[^}]*border:\s*1px solid var\(--line-control\)/);
    expect(widgetCss).toMatch(/\.btn\s*\{[^}]*border:\s*1px solid var\(--line-control\)/);
    expect(widgetCss).toMatch(
      /\.field input,\s*\.field select\s*\{[^}]*border:\s*1px solid var\(--line-control\)/,
    );
  });
});
