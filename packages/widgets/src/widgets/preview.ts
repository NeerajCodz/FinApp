import { defineWidget } from '../types';

export const WIDGET_PREVIEW_ID = 'core.widgetPreview';

export const widgetPreview = defineWidget<{ title?: string; html?: string }>({
  domain: 'core',
  name: 'widgetPreview',
  title: 'Widget preview',
  description: 'Preview a FinApp card with fictional data. Preview actions cannot make changes.',
  examples: [{}],
  empty: {},
  render: (d, k) =>
    k.page(
      k.header('Fictional data · read-only', d.title || 'Widget preview'),
      d.html
        ? '<fieldset class="widget-preview" data-widget-preview disabled aria-label="Fictional sample">' +
            d.html +
            '</fieldset>'
        : k.empty(
            'No preview data',
            'Use the FinApp widget preview tool to choose a card.',
            'grid',
          ),
    ),
});
