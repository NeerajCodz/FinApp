import { accentPalette, createTokens, isAccentColor, withAlpha } from '@finapp/ui/tokens';
import { createKit } from './kit';
import { widgetRuntime } from './runtime';
import { WIDGET_PREVIEW_ID } from './widgets/preview';
import { widgetCss } from './styles';
import type { WidgetDefinition } from './types';

/** MCP Apps UI resource MIME type (SEP-1865, supported by Claude and ChatGPT). */
export const WIDGET_MIME_TYPE = 'text/html;profile=mcp-app';

/**
 * Source of a function usable as an expression. Method shorthand (`render(d, k) {…}`) is turned
 * into a function expression; arrows and `function` sources are returned as is.
 */
export function functionSource(fn: (...args: never[]) => unknown): string {
  const source = fn.toString().trim();
  if (/^(async\s+)?(function\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(source)) return source;
  return `function ${source}`;
}

/** JSON safe inside a <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, v) => (typeof v === 'bigint' ? v.toString() : v))
    .replace(/</g, '\\u003c')
    .replace(new RegExp('\u2028', 'g'), '\\u2028')
    .replace(new RegExp('\u2029', 'g'), '\\u2029');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * The widget's client script: kit, renders (the widget plus its `views`), empty data and the
 * runtime. `lookup` resolves view ids to definitions.
 */
export function widgetScript(
  widget: WidgetDefinition,
  lookup: (id: string) => WidgetDefinition | undefined,
): string {
  const views = [widget, ...(widget.views ?? []).map(lookup).filter(Boolean)] as WidgetDefinition[];
  const parts = [
    // Guards against bundler name-keeping helpers leaking into serialized functions.
    'var __name = function (f) { return f; };',
    `var KIT = (${functionSource(createKit)})();`,
    'var VIEWS = {};',
    ...views.map((view) => `VIEWS[${scriptJson(view.id)}] = (${functionSource(view.render)});`),
    `var WIDGET = ${scriptJson({ id: widget.id, title: widget.title, isPreview: widget.id === WIDGET_PREVIEW_ID })};`,
    `var EMPTY = ${scriptJson(widget.empty)};`,
    widgetRuntime,
  ];
  return parts.join('\n').replace(/<\/(script)/gi, '<\\/$1');
}

type WidgetPalette = { accent: string; ink: string; soft: string };

/** Theme palettes for tool result `_meta.finappAppearance` and static previews. */
export type WidgetAppearance = { light: WidgetPalette; dark: WidgetPalette };

/** Resolve a saved FinApp accent name or opaque hex using the app's theme rules. */
export function resolveWidgetAppearance(accent: string): WidgetAppearance {
  // Unknown preferences should not introduce a brand hue into a neutral widget.
  const valid =
    Object.prototype.hasOwnProperty.call(accentPalette, accent) || isAccentColor(accent);
  const light = createTokens('light', valid ? accent : 'white');
  const dark = createTokens('dark', valid ? accent : 'white');
  function palette(primary: string, ink: string, alpha: number): WidgetPalette {
    return { accent: primary, ink, soft: withAlpha(primary, alpha) };
  }
  return {
    light: palette(
      valid ? light.primary : light.foreground,
      valid ? light.primaryForeground : light.background,
      0.1,
    ),
    dark: palette(
      valid ? dark.primary : dark.foreground,
      valid ? dark.primaryForeground : dark.background,
      0.14,
    ),
  };
}

function paletteCss(palette: WidgetPalette): string {
  const { accent, ink, soft } = palette;
  if (
    !isAccentColor(accent) ||
    !isAccentColor(ink) ||
    !/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(soft)
  ) {
    return '';
  }
  return `--accent:${accent};--accent-ink:${ink};--accent-soft:${soft};`;
}

function appearanceCss({ light, dark }: WidgetAppearance): string {
  const lightCss = paletteCss(light);
  const darkCss = paletteCss(dark);
  return `
:root {${lightCss}}
@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) {${darkCss}} }
:root[data-theme='dark'] {${darkCss}}`;
}

export type DocumentOptions = {
  /** Pre-render this data on the server and hand it to the runtime (gallery/previews). */
  sample?: unknown;
  theme?: 'light' | 'dark';
  /** Optional FinApp accent for previews. Host-provided root overrides still take precedence. */
  appearance?: WidgetAppearance;
  /** Server-rendered body (skips waiting for the runtime). */
  body?: string;
  /** Static snapshot: no kit or runtime, only this extra script (e.g. tooltips for a gallery). */
  staticScript?: string;
};

export function widgetDocument(
  widget: WidgetDefinition,
  lookup: (id: string) => WidgetDefinition | undefined,
  options: DocumentOptions = {},
): string {
  const theme = options.theme ? ` data-theme="${options.theme}"` : '';
  const sample =
    options.sample === undefined
      ? ''
      : `<script>window.__FINAPP_SAMPLE__ = ${scriptJson(options.sample)};</script>\n`;
  return `<!doctype html>
<html lang="en"${theme}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'" />
<title>FinApp · ${escapeHtml(widget.title)}</title>
<style>${widgetCss}${options.appearance ? appearanceCss(options.appearance) : ''}</style>
</head>
<body data-widget="${escapeHtml(widget.id)}">
<main id="app" aria-live="polite">${options.body ?? ''}</main>
${options.staticScript !== undefined ? `<script>${options.staticScript}</script>` : `${sample}<script>${widgetScript(widget, lookup)}</script>`}
</body>
</html>`;
}
