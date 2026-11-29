import type { Metadata } from 'next';
import { CodeBlock } from '@/components/docs/code-block';
import { PageHeader, Section } from '@/components/docs/section';
import { WidgetsHub } from '@/components/hubs/widgets-hub';

export const metadata: Metadata = { title: 'Widgets' };

export default function WidgetsPage() {
  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Widgets"
        title="Widgets hub"
        lede="@finapp/widgets are MCP App resources: self-contained HTML documents a host (ChatGPT, Claude and others) renders from a tool result. Each frame below is the real resource document with its sample data, in a sandboxed iframe, exactly as the package preview script builds it."
      />
      <Section id="how-widgets-work" title="How they render">
        <CodeBlock
          code={`import { renderWidget, widgetHtml, widgetToolMeta } from '@finapp/widgets';

// Server-side render of the fragment (null data renders the empty state)
const body = renderWidget('spending.byCategory', toolResult);

// The full ui:// resource document, pre-rendered
const html = widgetHtml('spending.byCategory', { theme: 'dark', body });

// Tool _meta linking a tool to its widget
const meta = widgetToolMeta('spending.byCategory');`}
        />
      </Section>
      <WidgetsHub />
    </div>
  );
}
