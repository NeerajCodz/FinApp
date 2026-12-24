import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CopyButton,
  LiveRegion,
  ThemeProvider,
  useCopyStatus,
  type UseCopyStatusOptions,
} from '@finapp/ui/web';
import { ActionCardView, FinaiActionsContext } from '../../packages/ui/src/ai/web/FinaiCards';
import { FinaiAssistantScreen } from '../../packages/ui/src/ai/web/FinaiAssistantScreen';
import { AboutScreen } from '../../packages/ui/src/finance/web/AboutScreen';
import { PeopleHubScreen } from '../../packages/ui/src/finance/web/PeopleHubScreen';

const REPO_ROOT = resolve(__dirname, '../..');

function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(REPO_ROOT, relativePath), 'utf8');
}

function renderWithTheme(node: React.ReactElement): string {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, node));
}

/**
 * Minimal synchronous React hook harness for testing hook/effect timer lifecycles in Vitest's node
 * environment without requiring jsdom.
 */
function createHookHarness<TProps, TResult>(fn: (props: TProps) => TResult) {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const callbacks: Array<{ fn: unknown; deps?: readonly unknown[] }> = [];
  const effects: Array<{
    deps?: readonly unknown[];
    cleanup?: void | (() => void);
    pending?: () => void | (() => void);
  }> = [];

  let stateIdx = 0;
  let refIdx = 0;
  let callbackIdx = 0;
  let effectIdx = 0;
  let lastProps!: TProps;
  let lastResult!: TResult;

  const useStateSpy = vi.spyOn(React, 'useState').mockImplementation((initial?: unknown) => {
    const idx = stateIdx++;
    if (!(idx in states)) {
      states[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      states[idx] =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[idx]) : next;
    };
    return [states[idx], setState] as [unknown, React.Dispatch<React.SetStateAction<unknown>>];
  });

  const useRefSpy = vi.spyOn(React, 'useRef').mockImplementation((initial?: unknown) => {
    const idx = refIdx++;
    if (!refs[idx]) {
      refs[idx] = { current: initial };
    }
    return refs[idx] as React.RefObject<unknown>;
  });

  const useCallbackSpy = vi
    .spyOn(React, 'useCallback')
    .mockImplementation((callback: unknown, deps?: readonly unknown[]) => {
      const idx = callbackIdx++;
      const prev = callbacks[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((dep, i) => !Object.is(dep, prev.deps?.[i]));
      if (changed) {
        callbacks[idx] = { fn: callback, deps };
      }
      return callbacks[idx]!.fn as never;
    });

  const useEffectSpy = vi
    .spyOn(React, 'useEffect')
    .mockImplementation((effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const idx = effectIdx++;
      const prev = effects[idx];
      const changed =
        !prev ||
        !deps ||
        !prev.deps ||
        deps.length !== prev.deps.length ||
        deps.some((dep, i) => !Object.is(dep, prev.deps?.[i]));
      if (changed) {
        effects[idx] = { deps, cleanup: prev?.cleanup, pending: effect };
      }
    });

  const flushEffects = () => {
    for (const slot of effects) {
      if (slot?.pending) {
        slot.cleanup?.();
        const run = slot.pending;
        slot.pending = undefined;
        slot.cleanup = run();
      }
    }
  };

  const render = (props: TProps): TResult => {
    lastProps = props;
    stateIdx = 0;
    refIdx = 0;
    callbackIdx = 0;
    effectIdx = 0;
    lastResult = fn(props);
    flushEffects();
    return lastResult;
  };

  const rerender = (props: TProps = lastProps): TResult => render(props);

  const unmount = () => {
    for (const slot of effects) {
      slot?.cleanup?.();
    }
    useStateSpy.mockRestore();
    useRefSpy.mockRestore();
    useCallbackSpy.mockRestore();
    useEffectSpy.mockRestore();
  };

  return { render, rerender, unmount };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('LiveRegion primitive', () => {
  it('mounts an empty polite status container by default with aria-atomic="true"', () => {
    const html = renderToStaticMarkup(React.createElement(LiveRegion, null));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
  });

  it('supports assertive politeness (role="alert"), visuallyHidden, and custom elements', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LiveRegion,
        { politeness: 'assertive', visuallyHidden: true, as: 'p', atomic: false },
        'Action failed.',
      ),
    );
    expect(html).toContain('<p');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('aria-atomic="false"');
    expect(html).toContain('class="finapp-sr-only"');
    expect(html).toContain('Action failed.');
  });

  it('debounces updates when debounceMs > 0 and cleans up pending timers on unmount', () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const harness = createHookHarness((props: React.ComponentProps<typeof LiveRegion>) =>
      LiveRegion(props),
    );

    const initial = harness.render({ debounceMs: 300, children: '' }) as React.ReactElement<{
      children?: React.ReactNode;
    }>;
    expect(initial.props.children).toBe('');

    const duringDebounce = harness.render({
      debounceMs: 300,
      children: '3 results found.',
    }) as React.ReactElement<{ children?: React.ReactNode }>;
    expect(duringDebounce.props.children).toBe('');

    vi.advanceTimersByTime(299);
    const beforeExpiry = harness.rerender() as React.ReactElement<{ children?: React.ReactNode }>;
    expect(beforeExpiry.props.children).toBe('');

    vi.advanceTimersByTime(1);
    const afterExpiry = harness.rerender() as React.ReactElement<{ children?: React.ReactNode }>;
    expect(afterExpiry.props.children).toBe('3 results found.');

    // Schedule another update and unmount before it fires to verify timer cleanup.
    harness.render({ debounceMs: 300, children: 'No results.' });
    const callsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    harness.unmount();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(callsBeforeUnmount);
  });
});

describe('CopyButton and useCopyStatus', () => {
  it('renders a button with a stable aria-label and a mounted visually hidden LiveRegion', () => {
    const html = renderToStaticMarkup(
      React.createElement(CopyButton, {
        value: 'secret-code',
        label: 'Copy',
        'aria-label': 'Copy recovery codes',
      }),
    );
    expect(html).toContain('aria-label="Copy recovery codes"');
    expect(html).toContain('>Copy</button>');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('class="finapp-sr-only"');
  });

  it('announces success and resets after resetMs, cleaning up timers on unmount', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const onCopied = vi.fn();

    const harness = createHookHarness((options: UseCopyStatusOptions) => useCopyStatus(options));
    let state = harness.render({
      resetMs: 1500,
      label: 'MCP server URL',
      onCopied,
    });
    expect(state.status).toBe('idle');
    expect(state.message).toBe('');

    const ok = await state.copy('https://fin.neeraj.fyi/mcp');
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://fin.neeraj.fyi/mcp');
    expect(onCopied).toHaveBeenCalledTimes(1);

    state = harness.rerender();
    expect(state.status).toBe('copied');
    expect(state.copied).toBe(true);
    expect(state.message).toBe('MCP server URL copied to clipboard.');

    vi.advanceTimersByTime(1500);
    state = harness.rerender();
    expect(state.status).toBe('idle');
    expect(state.message).toBe('');

    await state.copy('https://fin.neeraj.fyi/mcp');
    const callsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    harness.unmount();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(callsBeforeUnmount);
  });

  it('announces failure when clipboard write rejects or is unavailable', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const onError = vi.fn();

    const harness = createHookHarness((options: UseCopyStatusOptions) => useCopyStatus(options));
    let state = harness.render({
      resetMs: 2000,
      failedMessage: 'Copy failed. Try again.',
      onError,
    });

    const ok = await state.copy('value');
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);

    state = harness.rerender();
    expect(state.status).toBe('failed');
    expect(state.copied).toBe(false);
    expect(state.message).toBe('Copy failed. Try again.');
    harness.unmount();
  });
});

describe('audited components expose mounted ARIA live regions', () => {
  it('renders status and alert LiveRegions and copy live region on FinaiCards ActionCardView', () => {
    const actions = new Map([
      [
        'act-1',
        {
          id: 'act-1',
          title: 'Create expense',
          status: 'failed' as const,
          canDecide: true,
          errorCode: 'ACTION_FAILED',
        },
      ],
    ]);
    const html = renderToStaticMarkup(
      React.createElement(
        FinaiActionsContext.Provider,
        { value: { actions, busy: new Set<string>(), onDecide: () => {} } },
        React.createElement(ActionCardView, {
          actionId: 'act-1',
          title: 'Create expense',
          lines: [{ label: 'Amount', value: '₹450' }],
        }),
      ),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
  });

  it('renders polite config notice and assertive message error live regions on FinaiAssistantScreen', () => {
    const unconfiguredHtml = renderToStaticMarkup(
      React.createElement(FinaiAssistantScreen, {
        available: false,
        conversations: [],
        activeId: null,
        messages: [],
        loading: false,
        draft: '',
        onDraftChange: () => {},
        onSend: () => {},
        sending: false,
        onSelect: () => {},
        onDelete: () => {},
        onDecide: async () => {},
      }),
    );
    expect(unconfiguredHtml).toContain('role="status"');
    expect(unconfiguredHtml).toContain('aria-live="polite"');

    const errorHtml = renderToStaticMarkup(
      React.createElement(FinaiAssistantScreen, {
        available: true,
        conversations: [],
        activeId: 'c1',
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            status: 'error',
            text: '',
            createdAt: 0,
            errorCode: 'AI_ERROR',
          },
        ],
        loading: false,
        draft: '',
        onDraftChange: () => {},
        onSend: () => {},
        sending: false,
        onSelect: () => {},
        onDelete: () => {},
        onDecide: async () => {},
      }),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('aria-live="assertive"');
  });

  it('renders mounted live regions on AboutScreen and PeopleHubScreen', () => {
    const aboutHtml = renderToStaticMarkup(
      React.createElement(AboutScreen, {
        logo: React.createElement('span', null, 'Finapp'),
        productVersion: '1.0.0',
        channel: 'web',
        rows: [{ label: 'Version', value: '1.0.0' }],
        update: { kind: 'current' },
      }),
    );
    expect(aboutHtml).toContain('aria-label="Copy diagnostics"');
    expect(aboutHtml).toContain('role="status"');
    expect(aboutHtml).toContain('finapp-sr-only');

    const peopleHtml = renderWithTheme(
      React.createElement(PeopleHubScreen, {
        people: [],
        groups: [],
        onOpenAnalytics: () => {},
        onOpenPeople: () => {},
        onOpenGroups: () => {},
        onOpenPerson: () => {},
        onOpenPersonAnalytics: () => {},
        onOpenGroup: () => {},
        onOpenGroupAnalytics: () => {},
      }),
    );
    expect(peopleHtml).toContain('role="status"');
    expect(peopleHtml).toContain('aria-live="polite"');
    expect(peopleHtml).toContain('finapp-sr-only');
  });

  it('places search LiveRegion outside role="listbox" in docs Search and UI SearchDialog', () => {
    const docsSearch = readRepoFile('apps/docs/components/Search.tsx');
    expect(docsSearch).toContain('<LiveRegion visuallyHidden debounceMs={300}>');
    const docsLiveIdx = docsSearch.indexOf('<LiveRegion');
    const docsListboxIdx = docsSearch.indexOf('role="listbox"');
    expect(docsLiveIdx).toBeGreaterThan(-1);
    expect(docsLiveIdx).toBeLessThan(docsListboxIdx);

    const uiSearch = readRepoFile('apps/ui/components/shell/search-dialog.tsx');
    expect(uiSearch).toContain('<LiveRegion visuallyHidden debounceMs={300}>');
    const uiLiveIdx = uiSearch.indexOf('<LiveRegion');
    const uiListboxIdx = uiSearch.indexOf('role="listbox"');
    expect(uiLiveIdx).toBeGreaterThan(-1);
    expect(uiLiveIdx).toBeLessThan(uiListboxIdx);
  });

  it('adopts shared LiveRegion and CopyButton/useCopyStatus across remaining audited files', () => {
    expect(readRepoFile('apps/web/components/security/MfaSettings.tsx')).toContain('<CopyButton');
    expect(readRepoFile('apps/web/app/mcp/dashboard/ClientCredentials.tsx')).toContain(
      'useCopyStatus',
    );
    expect(readRepoFile('apps/web/app/mcp/dashboard/ClientCredentials.tsx')).toContain(
      '<LiveRegion',
    );
    expect(readRepoFile('apps/web/components/finance/lists/ListScreens.tsx')).toContain(
      '<CopyButton',
    );
    expect(readRepoFile('apps/docs/components/DocEnhancer.tsx')).toContain(
      '<LiveRegion visuallyHidden>',
    );
    expect(readRepoFile('apps/ui/components/hubs/icon-explorer.tsx')).toContain(
      '<LiveRegion visuallyHidden debounceMs={300}>',
    );
  });
});
