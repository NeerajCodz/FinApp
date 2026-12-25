'use client';

import React from 'react';
import {
  WIDGET_DOMAINS,
  listWidgets,
  renderWidget,
  resolveWidgetAppearance,
  widgetForTool,
  widgetHtml,
  widgetTooltipScript,
  type WidgetAppearance,
  type WidgetDefinition,
  type WidgetDomain,
} from '@finapp/widgets';
import { useTheme } from '@finapp/ui/web';
import { widgetAnchor } from '@/lib/search';
import { CopyButton } from '@/components/docs/code-block';
import { Section } from '@/components/docs/section';

const WIDGETS = listWidgets();
const TOOLS_BY_WIDGET = Object.entries(widgetForTool).reduce<Record<string, string[]>>(
  (acc, [tool, id]) => {
    (acc[id] ??= []).push(tool);
    return acc;
  },
  {},
);

type ThemeChoice = 'site' | 'light' | 'dark';
type StateChoice = 'sample' | 'empty';

/** Renders the widget's real resource document only once the card scrolls near the viewport. */
function WidgetFrame({
  widget,
  theme,
  state,
  appearance,
  compact,
}: {
  widget: WidgetDefinition;
  theme: 'light' | 'dark';
  state: StateChoice;
  appearance: WidgetAppearance;
  compact: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    const node = ref.current;
    if (!node || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
      },
      { rootMargin: '400px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const srcDoc = React.useMemo(() => {
    if (!visible) return undefined;
    const data = state === 'empty' ? widget.empty : widget.examples[0];
    return widgetHtml(widget.id, {
      theme,
      appearance,
      body: renderWidget(widget.id, data),
      staticScript: widgetTooltipScript,
    });
  }, [visible, widget, theme, state, appearance]);

  return (
    <div
      ref={ref}
      style={compact ? { width: '100%', maxWidth: 320, marginInline: 'auto' } : undefined}
    >
      {srcDoc ? (
        <iframe
          className="sc-widget-frame"
          title={`${widget.title} (${theme}, ${state})`}
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          style={{ height: state === 'empty' ? 260 : 480 }}
        />
      ) : (
        <div className="sc-widget-frame" style={{ height: state === 'empty' ? 260 : 480 }} />
      )}
    </div>
  );
}

export function WidgetsHub() {
  const { accent, isDark } = useTheme();
  const [query, setQuery] = React.useState('');
  const [domain, setDomain] = React.useState<'all' | WidgetDomain>('all');
  const [themeChoice, setThemeChoice] = React.useState<ThemeChoice>('site');
  const [state, setState] = React.useState<StateChoice>('sample');
  const [neutral, setNeutral] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const appearance = React.useMemo(
    () => resolveWidgetAppearance(neutral ? '' : accent),
    [neutral, accent],
  );
  const theme = themeChoice === 'site' ? (isDark ? 'dark' : 'light') : themeChoice;

  const q = query.trim().toLowerCase();
  const visible = WIDGETS.filter(
    (widget) =>
      (domain === 'all' || widget.domain === domain) &&
      (!q ||
        widget.title.toLowerCase().includes(q) ||
        widget.id.toLowerCase().includes(q) ||
        widget.description.toLowerCase().includes(q) ||
        (TOOLS_BY_WIDGET[widget.id] ?? []).some((tool) => tool.toLowerCase().includes(q))),
  );
  const domains = WIDGET_DOMAINS.filter((name) => WIDGETS.some((widget) => widget.domain === name));

  return (
    <>
      <Section id="widgets-filter" title="Filter" level={3}>
        <label className="sc-visually-hidden" htmlFor="widgets-search">
          Search widgets
        </label>
        <input
          id="widgets-search"
          className="sc-input"
          placeholder={`Search ${WIDGETS.length} widgets or linked tools`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="sc-filter" role="group" aria-label="Domain">
          <button type="button" aria-pressed={domain === 'all'} onClick={() => setDomain('all')}>
            All ({WIDGETS.length})
          </button>
          {domains.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={domain === name}
              onClick={() => setDomain(name)}
            >
              {name} ({WIDGETS.filter((widget) => widget.domain === name).length})
            </button>
          ))}
        </div>
        <div className="sc-row">
          <div className="sc-filter" role="group" aria-label="Widget theme">
            {(['site', 'dark', 'light'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={themeChoice === value}
                onClick={() => setThemeChoice(value)}
              >
                {value === 'site' ? 'Follow site' : value[0]!.toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
          <div className="sc-filter" role="group" aria-label="Widget data">
            {(['sample', 'empty'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={state === value}
                onClick={() => setState(value)}
              >
                {value === 'sample' ? 'Sample data' : 'Empty state'}
              </button>
            ))}
          </div>
        </div>
        <div className="sc-filter" role="group" aria-label="Widget preview options">
          <button type="button" aria-pressed={neutral} onClick={() => setNeutral(!neutral)}>
            Neutral accent
          </button>
          <button type="button" aria-pressed={compact} onClick={() => setCompact(!compact)}>
            Narrow preview
          </button>
        </div>
        <p className="sc-subtle" aria-live="polite" style={{ margin: 0 }}>
          {visible.length} of {WIDGETS.length} widgets
        </p>
      </Section>

      {domains
        .filter((name) => visible.some((widget) => widget.domain === name))
        .map((name) => (
          <Section key={name} id={`domain-${name}`} title={name[0]!.toUpperCase() + name.slice(1)}>
            <div className="sc-grid sc-grid--2">
              {visible
                .filter((widget) => widget.domain === name)
                .map((widget) => {
                  const tools = TOOLS_BY_WIDGET[widget.id] ?? [];
                  return (
                    <article
                      key={widget.id}
                      id={widgetAnchor(widget.id)}
                      className="sc-panel sc-stack"
                      style={{ scrollMarginTop: 76 }}
                    >
                      <div className="sc-card-link__head">
                        <h3 className="sc-h3">{widget.title}</h3>
                        <code className="sc-inline-code">{widget.id}</code>
                      </div>
                      <p className="sc-muted" style={{ margin: 0, fontSize: 14 }}>
                        {widget.description}
                      </p>
                      <div className="sc-row" style={{ gap: 6, position: 'relative' }}>
                        <code className="sc-subtle">{widget.uri}</code>
                        <span style={{ position: 'relative', width: 90, height: 30 }}>
                          <CopyButton text={widget.uri} label="URI" />
                        </span>
                      </div>
                      {tools.length ? (
                        <p className="sc-subtle" style={{ margin: 0 }}>
                          Linked tools:{' '}
                          {tools.map((tool) => (
                            <code key={tool} className="sc-inline-code" style={{ marginRight: 4 }}>
                              {tool}
                            </code>
                          ))}
                        </p>
                      ) : null}
                      <WidgetFrame
                        widget={widget}
                        theme={theme}
                        state={state}
                        appearance={appearance}
                        compact={compact}
                      />
                    </article>
                  );
                })}
            </div>
          </Section>
        ))}
    </>
  );
}
