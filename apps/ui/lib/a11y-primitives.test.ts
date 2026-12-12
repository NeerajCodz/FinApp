import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ColumnChart, DonutChart, Heatmap, LineChart, Meter } from '@finapp/ui/charts';
import { Bar } from '../../../packages/ui/src/finance/web/GoalsParts';
import { HomeCategoryLimits } from '../../../packages/ui/src/home/web/HomeCategoryLimits';
import { Progress, ThemeProvider } from '@finapp/ui/web';

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

// Compile-time type checks ensuring accessible names are required by TypeScript.
function _typeCheckAccessibleNameRequirements() {
  // @ts-expect-error Bar requires label, aria-label, or aria-labelledby
  React.createElement(Bar, { value: 50 });
  // @ts-expect-error Progress requires label, aria-label, or aria-labelledby
  React.createElement(Progress, { value: 50 });
  // @ts-expect-error Meter requires label when decorative is not true
  React.createElement(Meter, { value: 50, max: 100 });
  // @ts-expect-error Meter requires label when decorative is false
  React.createElement(Meter, { value: 50, max: 100, decorative: false });

  // Valid invocations
  React.createElement(Bar, { value: 50, label: 'Emergency fund progress' });
  React.createElement(Bar, { value: 50, 'aria-label': 'Emergency fund progress' });
  React.createElement(Bar, { value: 50, 'aria-labelledby': 'goal-heading' });
  React.createElement(Progress, { value: 50, label: 'Onboarding progress' });
  React.createElement(Progress, { value: 50, 'aria-label': 'Onboarding progress' });
  React.createElement(Progress, { value: 50, 'aria-labelledby': 'progress-heading' });
  React.createElement(Meter, { value: 50, max: 100, label: 'Dining budget' });
  React.createElement(Meter, { value: 50, max: 100, decorative: true });
}
void _typeCheckAccessibleNameRequirements;

describe('chart, progressbar, and meter accessibility primitives', () => {
  it('renders a visually hidden semantic DataTable and keyboard focus on legend-free DonutChart', () => {
    const html = renderWithTheme(
      React.createElement(DonutChart, {
        caption: 'Goal allocation',
        legend: false,
        onSelect: () => {},
        items: [
          { id: '1', label: 'Emergency fund', value: 60, display: '₹60,000' },
          { id: '2', label: 'Japan trip', value: 40, display: '₹40,000' },
        ],
      }),
    );

    expect(html).toContain('<svg');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="status"');
    expect(html).toContain('<caption>Goal allocation</caption>');
    expect(html).toContain('<th scope="col">Category</th>');
    expect(html).toContain('<th scope="col">Value</th>');
    expect(html).toContain('<th scope="col">Share</th>');
    expect(html).toContain('<th scope="row">Emergency fund</th>');
    expect(html).toContain('<td>₹60,000</td>');
    expect(html).toContain('<td>60%</td>');
    expect(html).toContain('<th scope="row">Japan trip</th>');
  });

  it('renders a visually hidden semantic DataTable and keyboard focus on Heatmap', () => {
    const html = renderWithTheme(
      React.createElement(Heatmap, {
        caption: 'Weekly spending',
        columns: ['9a', '12p'],
        rows: [
          { label: 'Mon', values: [120, 450] },
          { label: 'Tue', values: [0, 300] },
        ],
        format: (value: number) => `₹${value}`,
        onSelect: () => {},
      }),
    );

    expect(html).toContain('tabindex="0"');
    expect(html).toContain('<caption>Weekly spending</caption>');
    expect(html).toContain('<th scope="col">Row</th>');
    expect(html).toContain('<th scope="col">9a</th>');
    expect(html).toContain('<th scope="col">12p</th>');
    expect(html).toContain('<th scope="row">Mon</th>');
    expect(html).toContain('<td>₹120</td>');
    expect(html).toContain('<td>₹450</td>');
    expect(html).toContain('<th scope="row">Tue</th>');
    expect(html).toContain('<td>₹0</td>');
    expect(html).toContain('<td>₹300</td>');
  });

  it('renders focusable SVG and DataTable on LineChart and ColumnChart', () => {
    const lineHtml = renderWithTheme(
      React.createElement(LineChart, {
        caption: 'Net worth',
        labels: ['Jan', 'Feb'],
        series: [{ id: 's1', label: 'Balance', values: [1000, 1500] }],
        onSelect: () => {},
      }),
    );
    expect(lineHtml).toContain('tabindex="0"');
    expect(lineHtml).toContain('<caption>Net worth</caption>');

    const columnHtml = renderWithTheme(
      React.createElement(ColumnChart, {
        caption: 'Cash flow',
        labels: ['Jan', 'Feb'],
        series: [{ id: 'income', label: 'Income', values: [5000, 6000] }],
        onSelect: () => {},
      }),
    );
    expect(columnHtml).toContain('tabindex="0"');
    expect(columnHtml).toContain('<caption>Cash flow</caption>');
  });

  it('renders accessible names on Bar and Progress', () => {
    const barByLabel = renderWithTheme(
      React.createElement(Bar, { value: 42, label: 'Emergency fund progress' }),
    );
    expect(barByLabel).toContain('role="progressbar"');
    expect(barByLabel).toContain('aria-label="Emergency fund progress"');
    expect(barByLabel).toContain('aria-valuenow="42"');

    const barById = renderWithTheme(
      React.createElement(Bar, { value: 75, 'aria-labelledby': 'goal-1-title' }),
    );
    expect(barById).toContain('aria-labelledby="goal-1-title"');
    expect(barById).not.toContain('aria-label=');

    const progressByLabel = renderWithTheme(
      React.createElement(Progress, { value: 65, label: 'Laptop goal' }),
    );
    expect(progressByLabel).toContain('role="progressbar"');
    expect(progressByLabel).toContain('aria-label="Laptop goal"');

    const progressById = renderWithTheme(
      React.createElement(Progress, { value: 65, 'aria-labelledby': 'prog-title' }),
    );
    expect(progressById).toContain('aria-labelledby="prog-title"');
    expect(progressById).not.toContain('aria-label=');
  });

  it('supports standalone labeled Meter and decorative Meter without nested role="meter"', () => {
    const standalone = renderWithTheme(
      React.createElement(Meter, { value: 8400, max: 10000, label: 'Dining budget' }),
    );
    expect(standalone).toContain('role="meter"');
    expect(standalone).toContain('aria-label="Dining budget"');

    const decorative = renderWithTheme(
      React.createElement(Meter, { value: 8400, max: 10000, decorative: true, thin: true }),
    );
    expect(decorative).not.toContain('role="meter"');
    expect(decorative).toContain('aria-hidden="true"');

    const homeLimits = renderWithTheme(
      React.createElement(HomeCategoryLimits, {
        currency: 'INR',
        onOpenCategory: () => {},
        onSeeAllCategories: () => {},
        data: {
          headline: {
            netWorthMinor: 0n,
            monthlySpentMinor: 0n,
            monthlyIncomeMinor: 0n,
            deltaMinor: 0n,
            currency: 'INR',
          },
          cashFlow: [],
          categories: [],
          categoryLimits: [
            {
              id: 'cat-1',
              name: 'Dining',
              icon: '🍜',
              spentMinor: 840000n,
              limitMinor: 1000000n,
              alertPercent: 80,
              currency: 'INR',
            },
          ],
          recent: [],
          upcoming: [],
          goals: [],
          groups: [],
        } as never,
      }),
    );
    expect(homeLimits).toContain('<button');
    expect(homeLimits).toContain('Dining');
    expect(homeLimits).not.toContain('role="meter"');
  });
});
