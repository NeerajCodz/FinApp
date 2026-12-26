import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { widgetRuntime } from '../../packages/widgets/src/runtime';

const blue = {
  light: { accent: '#315DBB', ink: '#FFFFFF', soft: '#315DBB1A' },
  dark: { accent: '#5B8CFF', ink: '#000000', soft: '#5B8CFF24' },
};
const volt = {
  light: { accent: '#365D00', ink: '#FFFFFF', soft: '#365D001A' },
  dark: { accent: '#B7FF4A', ink: '#000000', soft: '#B7FF4A24' },
};

type Handler = (event: object) => void;
type Request = { id?: number; method: string; params: Record<string, unknown> };

function boot({
  theme,
  osDark,
  openai,
}: { theme?: string; osDark?: boolean; openai?: object } = {}) {
  const windowListeners = new Map<string, Handler>();
  const rootListeners = new Map<string, Handler>();
  const requests: Request[] = [];
  const css = new Map<string, string>();
  const attrs = new Map<string, string>();
  if (theme) attrs.set('data-theme', theme);
  const flash = { innerHTML: '' };
  const root = {
    innerHTML: '',
    getBoundingClientRect: () => ({ width: 300, height: 100 }),
    addEventListener: (name: string, handler: Handler) => rootListeners.set(name, handler),
    querySelector: () => flash,
  };
  const parent = { postMessage: (request: Request) => requests.push(request) };
  const document = {
    documentElement: {
      style: { setProperty: (name: string, value: string) => css.set(name, value) },
      getAttribute: (name: string) => attrs.get(name),
      setAttribute: (name: string, value: string) => attrs.set(name, value),
      scrollHeight: 100,
      scrollWidth: 300,
    },
    addEventListener: () => {},
    getElementById: () => root,
  };
  runInNewContext(widgetRuntime, {
    document,
    window: {
      openai,
      parent,
      matchMedia: () => ({ matches: osDark }),
      addEventListener: (name: string, handler: Handler) => windowListeners.set(name, handler),
    },
    KIT: { notice: (text: string) => text },
    VIEWS: { sample: JSON.stringify, details: JSON.stringify },
    WIDGET: { id: 'sample' },
    EMPTY: {},
    setTimeout: () => {},
    clearTimeout: () => {},
  });
  function deliver(message: object) {
    windowListeners.get('message')!({ source: parent, data: { jsonrpc: '2.0', ...message } });
  }
  return {
    css,
    attrs,
    flash,
    root,
    requests,
    notify(method: string, params: object) {
      deliver({ method, params });
    },
    reply(method: string, result: object) {
      const request = requests.findLast((request) => request.method === method);
      expect(request?.id).toBeTypeOf('number');
      deliver({
        id: request!.id,
        result: method === 'ui/initialize' ? { protocolVersion: '2026-01-26', ...result } : result,
      });
    },
    setGlobals(globals: object) {
      windowListeners.get('openai:set_globals')!({ detail: { globals } });
    },
    click() {
      const attrs: Record<string, string> = {
        'data-call': 'finapp.finance.transactions.get',
        'data-view': 'details',
      };
      const button = {
        disabled: false,
        getAttribute: (name: string) => attrs[name] ?? null,
        hasAttribute: (name: string) => name in attrs,
        closest(selector: string) {
          return selector === 'button' ? this : null;
        },
      };
      rootListeners.get('click')!({ target: button });
      return button;
    },
  };
}

function expectPalette(css: Map<string, string>, palette: typeof blue.light) {
  expect(Object.fromEntries(css)).toEqual({
    '--accent': palette.accent,
    '--accent-ink': palette.ink,
    '--accent-soft': palette.soft,
  });
}

it('preserves an explicit preview theme until the host supplies a supported theme', async () => {
  const widget = boot({ theme: 'light', osDark: true });
  expect(widget.attrs.get('data-theme')).toBe('light');
  widget.reply('ui/initialize', { hostContext: { theme: 'dark', accent: '#FF0000' } });
  await setImmediate();
  expect(widget.attrs.get('data-theme')).toBe('dark');
  expect(widget.css.size).toBe(0);
});

it('applies direct tool metadata and swaps both palettes without changing the result data', () => {
  const widget = boot();
  const result = {
    structuredContent: { data: { title: 'Coffee' } },
    _meta: { finappAppearance: blue },
  };
  widget.notify('ui/notifications/tool-result', result);
  expectPalette(widget.css, blue.light);
  expect(widget.root.innerHTML).toBe('{"title":"Coffee"}');

  widget.notify('ui/notifications/host-context-changed', { theme: 'dark', accent: '#FF0000' });
  expectPalette(widget.css, blue.dark);
  widget.notify('ui/notifications/host-context-changed', { theme: 'unknown' });
  expectPalette(widget.css, blue.dark);
  widget.notify('ui/notifications/host-context-changed', { theme: 'light' });
  expectPalette(widget.css, blue.light);
});

it('rejects partial or malformed palettes and does not paint appearance supplied inside data', () => {
  const widget = boot({ osDark: true });
  const deliver = (result: object) => widget.notify('ui/notifications/tool-result', result);
  deliver({ structuredContent: { data: { finappAppearance: volt } } });
  expect(widget.css.size).toBe(0);
  deliver({ _meta: { finappAppearance: blue } });
  deliver({ _meta: { finappAppearance: { light: volt.light } } });
  deliver({
    _meta: { finappAppearance: { ...volt, dark: { ...volt.dark, accent: '#12345\n' } } },
  });
  expectPalette(widget.css, blue.dark);
  widget.notify('ui/notifications/host-context-changed', { theme: 'light' });
  expectPalette(widget.css, blue.light);
});

it('applies in-place action results but leaves the last valid appearance intact on an error', async () => {
  const widget = boot();
  widget.reply('ui/initialize', { hostContext: { theme: 'light' } });
  await setImmediate();
  widget.click();
  widget.reply('tools/call', {
    structuredContent: { data: { title: 'Details' } },
    _meta: { finappAppearance: volt },
  });
  await setImmediate();
  expectPalette(widget.css, volt.light);
  expect(widget.root.innerHTML).toBe('{"title":"Details"}');

  const button = widget.click();
  widget.reply('tools/call', {
    isError: true,
    content: [{ type: 'text', text: 'The transaction is unavailable.' }],
    _meta: { finappAppearance: blue },
  });
  await setImmediate();
  expectPalette(widget.css, volt.light);
  expect(widget.flash.innerHTML).toBe('The transaction is unavailable.');
  expect(button.disabled).toBe(false);
});

it('supports direct ChatGPT metadata and wrapped tool results on globals updates', () => {
  const widget = boot({
    openai: {
      theme: 'dark',
      toolOutput: { data: { title: 'First' } },
      toolResponseMetadata: { finappAppearance: blue },
    },
  });
  expectPalette(widget.css, blue.dark);
  expect(widget.root.innerHTML).toBe('{"title":"First"}');
  widget.setGlobals({
    theme: 'light',
    toolResponseMetadata: {
      call_tool_result: { structuredContent: { data: { title: 'Second' } } },
      finappAppearance: volt,
    },
  });
  expectPalette(widget.css, volt.light);
  expect(widget.root.innerHTML).toBe('{"title":"Second"}');
  widget.setGlobals({
    toolResponseMetadata: { mcp_tool_result: { _meta: { finappAppearance: blue } } },
  });
  expectPalette(widget.css, blue.light);
});
