import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Combobox,
  ToggleGroup,
  useDialogFocus,
  useGridNavigation,
  useRovingFocus,
} from '@finapp/ui/web';

describe('@finapp/ui/web shared ARIA hooks and widgets', () => {
  it('exports shared ARIA widget hooks from @finapp/ui/web', () => {
    expect(typeof useRovingFocus).toBe('function');
    expect(typeof useGridNavigation).toBe('function');
    expect(typeof useDialogFocus).toBe('function');
  });

  it('renders single-select ToggleGroup with radiogroup semantics and a single tab stop', () => {
    const markup = renderToStaticMarkup(
      React.createElement(ToggleGroup, {
        type: 'single',
        label: 'Density',
        value: 'compact',
        options: [
          { value: 'comfortable', label: 'Comfortable' },
          { value: 'compact', label: 'Compact' },
        ],
      }),
    );

    expect(markup).toContain('role="radiogroup"');
    const tabIndices = Array.from(markup.matchAll(/tabindex="(-?\d+)"/gi), (match) => match[1]);
    expect(tabIndices).toEqual(['-1', '0']);
  });

  it('renders Combobox without empty listbox and with sibling live status region', () => {
    const markup = renderToStaticMarkup(
      React.createElement(Combobox, {
        label: 'Currency',
        value: 'USD',
        onChange: () => {},
        options: [{ value: 'USD', label: 'US Dollar' }],
      }),
    );

    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).not.toContain('role="listbox"');
  });
});
