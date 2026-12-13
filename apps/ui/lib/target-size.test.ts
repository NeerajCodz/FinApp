import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HoverCard, SearchField, ThemeProvider, Tooltip } from '@finapp/ui/web';

const stylesCss = readFileSync(
  fileURLToPath(new URL('../../../packages/ui/src/web/styles.css', import.meta.url)),
  'utf8',
);

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

describe('WCAG 2.2 SC 2.5.8 target size floor for search and overlay triggers', () => {
  it('applies shared trigger and .finapp-target classes to Tooltip fallback buttons wrapping small icons', () => {
    const html = renderWithTheme(
      React.createElement(Tooltip, {
        label: 'Synced 2 minutes ago',
        triggerLabel: 'Sync status',
        children: React.createElement('svg', { width: 12, height: 12, 'aria-hidden': 'true' }),
      }),
    );

    expect(html).toContain('class="finapp-tooltip__trigger finapp-target"');
    expect(html).toContain('aria-label="Sync status"');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('role="tooltip"');
  });

  it('uses shared CSS classes without inline padding:0 on HoverCard fallback buttons wrapping small icons', () => {
    const html = renderWithTheme(
      React.createElement(HoverCard, {
        label: 'Account details',
        triggerLabel: 'Show account details',
        content: React.createElement('span', null, 'Details'),
        children: React.createElement('svg', { width: 16, height: 16, 'aria-hidden': 'true' }),
      }),
    );

    expect(html).toContain('class="finapp-hover-card__trigger finapp-target"');
    expect(html).toContain('aria-label="Show account details"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('padding:0');
  });

  it('renders SearchField input inside its 44px container with search semantics', () => {
    const html = renderWithTheme(
      React.createElement(SearchField, {
        placeholder: 'Search transactions',
        'aria-label': 'Search transactions',
      }),
    );

    expect(html).toContain('class="finapp-search-field"');
    expect(html).toContain('type="search"');
    expect(html).toContain('class="finapp-search-field__input"');
    expect(html).toContain('aria-label="Search transactions"');
  });

  it('enforces stretch and --finapp-target-min CSS rules on search inputs and overlay triggers', () => {
    const searchInputRule = stylesCss.match(/\.finapp-search-field__input\s*\{([^}]*)\}/)?.[1];
    expect(searchInputRule).toBeDefined();
    expect(searchInputRule).toContain('align-self: stretch;');
    expect(searchInputRule).toContain('min-height: var(--finapp-target-min, 24px);');

    const searchFieldRule = stylesCss.match(/\.finapp-search-field\s*\{([^}]*)\}/)?.[1];
    expect(searchFieldRule).toBeDefined();
    expect(searchFieldRule).toContain('min-height: 44px;');

    const overlayTriggerRule = stylesCss.match(
      /\.finapp-tooltip__trigger,\s*\.finapp-hover-card__trigger\s*\{([^}]*)\}/,
    )?.[1];
    expect(overlayTriggerRule).toBeDefined();
    expect(overlayTriggerRule).toContain('justify-content: center;');
    expect(overlayTriggerRule).toContain('min-width: var(--finapp-target-min, 24px);');
    expect(overlayTriggerRule).toContain('min-height: var(--finapp-target-min, 24px);');
  });
});
