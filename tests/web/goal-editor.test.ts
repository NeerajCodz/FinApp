import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GoalEditor } from '@finapp/ui/finance';
import { ThemeProvider } from '@finapp/ui/web';

function renderWithTheme(element: React.ReactNode) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('web GoalEditor', () => {
  it('renders Goal type exactly once in create mode', () => {
    const markup = renderWithTheme(
      React.createElement(GoalEditor, {
        title: 'Goal details',
        screenTitle: 'New goal',
        description: 'Set a goal, stay motivated, and build a brighter financial future.',
        currency: 'USD',
        saving: false,
        onSave: () => {},
        onCancel: () => {},
      }),
    );

    expect(countOccurrences(markup, '>Goal type<')).toBe(1);
    expect(countOccurrences(markup, 'Select goal type')).toBe(1);
    expect(markup).not.toContain('Additional settings');
  });

  it('retains Goal type once inside Additional settings in edit mode', () => {
    const markup = renderWithTheme(
      React.createElement(GoalEditor, {
        title: 'Europe Trip',
        screenTitle: 'Edit goal',
        description: 'Update your goal details and stay on target.',
        currency: 'USD',
        initial: {
          name: 'Europe Trip',
          target: '5000',
          targetDate: '2027-06-15',
          goalType: 'Travel',
        },
        saving: false,
        onSave: () => {},
        onCancel: () => {},
        onArchive: () => {},
      }),
    );

    expect(countOccurrences(markup, '>Goal type<')).toBe(1);
    const additionalSettingsIdx = markup.indexOf('Additional settings');
    const goalTypeIdx = markup.indexOf('>Goal type<');
    expect(additionalSettingsIdx).toBeGreaterThan(-1);
    expect(goalTypeIdx).toBeGreaterThan(additionalSettingsIdx);
  });
});
