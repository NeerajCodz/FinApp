import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Combobox, ThemeProvider, ToggleGroup } from '@finapp/ui/web';
import { SettingsChoice } from '@finapp/ui/finance';
import { ChatThread } from '@finapp/ui/chat';
import {
  findBoundaryEnabledIndex,
  findNextEnabledIndex,
} from '../../packages/ui/src/web/useRovingFocus';
import {
  chunkGridRows,
  computeGridColumns,
  computeNextGridIndex,
} from '../../packages/ui/src/web/useGridNavigation';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

vi.mock('convex/react', () => ({
  useQuery: () => ({ retentionDays: 30, items: [] }),
  useMutation: () => vi.fn(),
}));

vi.mock('@/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync: () => ({ userId: 'user-1', isConnected: true }),
}));

import TrashPage from '../../apps/web/app/(finance)/trash/page';

describe('useRovingFocus helpers', () => {
  it('wraps forward and backward while skipping disabled items', () => {
    const disabled = (index: number) => index === 1 || index === 3;
    expect(findNextEnabledIndex(4, 0, 1, disabled)).toBe(2);
    expect(findNextEnabledIndex(4, 2, 1, disabled)).toBe(0);
    expect(findNextEnabledIndex(4, 0, -1, disabled)).toBe(2);
    expect(findNextEnabledIndex(4, 2, -1, disabled)).toBe(0);
  });

  it('finds first and last enabled indices for Home and End', () => {
    const disabled = (index: number) => index === 0 || index === 3;
    expect(findBoundaryEnabledIndex(4, 'first', disabled)).toBe(1);
    expect(findBoundaryEnabledIndex(4, 'last', disabled)).toBe(2);
    expect(findBoundaryEnabledIndex(2, 'first', () => true)).toBe(-1);
  });
});

describe('useGridNavigation helpers', () => {
  it('chunks items into rows matching the column count', () => {
    const rows = chunkGridRows(['a', 'b', 'c', 'd', 'e'], 2);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.cells.map((cell) => [cell.item, cell.index, cell.columnIndex])).toEqual([
      ['a', 0, 0],
      ['b', 1, 1],
    ]);
    expect(rows[2]?.cells.map((cell) => [cell.item, cell.index, cell.columnIndex])).toEqual([
      ['e', 4, 0],
    ]);
  });

  it('computes responsive column counts from container width', () => {
    expect(computeGridColumns(282, 42, 6, 6)).toBe(6);
    expect(computeGridColumns(186, 42, 6, 6)).toBe(4);
    expect(computeGridColumns(0, 42, 6, 6)).toBe(6);
  });

  it('navigates 2D grid indices for arrows, Home, End, Ctrl+Home, and Ctrl+End', () => {
    // 10 items in 4-column grid:
    // row 0: 0 1 2 3
    // row 1: 4 5 6 7
    // row 2: 8 9
    expect(computeNextGridIndex(0, 10, 4, 'ArrowRight')).toBe(1);
    expect(computeNextGridIndex(0, 10, 4, 'ArrowLeft')).toBe(0);
    expect(computeNextGridIndex(1, 10, 4, 'ArrowDown')).toBe(5);
    expect(computeNextGridIndex(7, 10, 4, 'ArrowDown')).toBe(9);
    expect(computeNextGridIndex(9, 10, 4, 'ArrowDown')).toBe(9);
    expect(computeNextGridIndex(5, 10, 4, 'ArrowUp')).toBe(1);
    expect(computeNextGridIndex(6, 10, 4, 'Home')).toBe(4);
    expect(computeNextGridIndex(6, 10, 4, 'End')).toBe(7);
    expect(computeNextGridIndex(8, 10, 4, 'End')).toBe(9);
    expect(computeNextGridIndex(6, 10, 4, 'Home', true)).toBe(0);
    expect(computeNextGridIndex(1, 10, 4, 'End', true)).toBe(9);
  });
});

describe('ARIA widget markup', () => {
  it('applies roving tabIndex to single-select ToggleGroup and skips disabled first option', () => {
    const markup = renderToStaticMarkup(
      React.createElement(ToggleGroup, {
        type: 'single',
        label: 'View mode',
        options: [
          { value: 'a', label: 'A', disabled: true },
          { value: 'b', label: 'B' },
          { value: 'c', label: 'C' },
        ],
      }),
    );

    expect(markup).toContain('role="radiogroup"');
    const tabIndices = Array.from(markup.matchAll(/tabIndex="(-?\d+)"/gi), (match) => match[1]);
    expect(tabIndices).toEqual(['-1', '0', '-1']);
  });

  it('keeps multiple-select ToggleGroup buttons naturally tabbable', () => {
    const markup = renderToStaticMarkup(
      React.createElement(ToggleGroup, {
        type: 'multiple',
        label: 'Filters',
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
      }),
    );

    expect(markup).toContain('role="group"');
    expect(markup).not.toContain('tabindex="-1"');
  });

  it('applies roving tabIndex to SettingsChoice radiogroup', () => {
    const markup = renderToStaticMarkup(
      React.createElement(SettingsChoice, {
        title: 'Theme',
        value: 'dark',
        options: [
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ],
        onChange: () => {},
      }),
    );

    expect(markup).toContain('role="radiogroup"');
    const tabIndices = Array.from(markup.matchAll(/tabindex="(-?\d+)"/gi), (match) => match[1]);
    expect(tabIndices).toEqual(['-1', '-1', '0']);
  });

  it('renders Combobox empty-state status as a sibling outside role="listbox"', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Combobox, {
        label: 'Category',
        value: '',
        onChange: () => {},
        options: [{ value: 'food', label: 'Food' }],
      }),
    );

    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).not.toContain('<ul');
  });

  it('renders ChatThread mention options without nested buttons and exposes combobox ARIA on textarea', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(ChatThread, {
          mode: 'group',
          loading: false,
          messages: [],
          composer: {
            draft: '@fin',
            onDraftChange: () => {},
            onSend: () => {},
            mentions: [
              {
                handle: 'finai',
                label: 'FinAI',
                description: 'Ask your finance assistant',
              },
            ],
          },
        }),
      ),
    );

    expect(markup).toContain('role="listbox"');
    expect(markup).toContain('role="option"');
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('aria-controls="');
    expect(markup).toContain('aria-activedescendant="');

    const listboxMatch = markup.match(/<ul[^>]*role="listbox"[^>]*>([\s\S]*?)<\/ul>/);
    expect(listboxMatch).not.toBeNull();
    expect(listboxMatch![1]).not.toContain('<button');

    const optionIdMatch = listboxMatch![1]!.match(/id="([^"]+)"/);
    expect(optionIdMatch).not.toBeNull();
    expect(markup).toContain(`aria-activedescendant="${optionIdMatch![1]}"`);
  });

  it('links TrashPage filter tablist to tabpanel with roving tabIndex', () => {
    const markup = renderToStaticMarkup(React.createElement(TrashPage));

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tabpanel"');

    const activeTabMatch = markup.match(
      /<button[^>]*id="([^"]+)"[^>]*role="tab"[^>]*aria-selected="true"[^>]*aria-controls="([^"]+)"/,
    );
    expect(activeTabMatch).not.toBeNull();
    const [, activeTabId, panelId] = activeTabMatch!;
    expect(markup).toContain(`id="${panelId}" role="tabpanel" aria-labelledby="${activeTabId}"`);

    const tabIndices = Array.from(
      markup.matchAll(/role="tab"[^>]*tabindex="(-?\d+)"/gi),
      (match) => match[1],
    );
    expect(tabIndices[0]).toBe('0');
    expect(tabIndices.slice(1).every((value) => value === '-1')).toBe(true);
  });
});
