import { WIDGET_PREVIEW_ID, createKit, listWidgets, type Kit } from '@finapp/widgets';
import { z } from 'zod';
import { READ_SCOPE, defineTool } from './toolkit';

const examples = new Map(
  listWidgets()
    .filter(({ id }) => id !== WIDGET_PREVIEW_ID)
    .map((widget) => [widget.id, widget]),
);

export const widgetPreviewTool = defineTool({
  name: 'finapp.personal.widgets.preview',
  title: 'Preview a FinApp widget with sample data',
  description:
    'Show any FinApp widget with fictional example data, including widgets without live tools. Only use for previews or demos, never as an answer about someone’s finances or settings. Does not read or change account data.',
  scope: READ_SCOPE,
  widget: WIDGET_PREVIEW_ID,
  input: {
    widgetId: z.enum([...examples.keys()]).describe('ID of the widget to preview.'),
  },
  run: async ({ widgetId }) => ({ widgetId, title: examples.get(widgetId)!.title, sample: true }),
});

// Only internal fixtures can supply markup. Keep it out of the model payload and omit actions.
let previewKit: Kit | undefined;
const omitAction = () => '';
export function widgetPreviewHtml(widgetId: string): string {
  const widget = examples.get(widgetId)!;
  previewKit ??= { ...createKit(), button: omitAction, ask: omitAction };
  return widget.render(widget.examples[0] ?? widget.empty, previewKit);
}
