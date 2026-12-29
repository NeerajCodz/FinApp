import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Meter } from '@finapp/ui/charts';
import type { MeterProps } from '../../packages/ui/src/charts/web/Charts';
import { MeterView } from '../../packages/ui/src/charts/web/MeterView';
import { buildMeterModel, mapChartColors } from '../../packages/ui/src/charts/models';
import { ThemeProvider } from '../../packages/ui/src/web/ThemeProvider';
import { createTokens, type ThemeMode } from '../../packages/ui/src/tokens';

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as {
  createWindow: (markup: string) => Window & typeof globalThis;
};

function actualModel(mode: ThemeMode, props: MeterProps) {
  const colors = mapChartColors(createTokens(mode, 'volt'), mode === 'dark');
  return buildMeterModel({ value: props.value, max: props.max, warnAt: props.warnAt ?? 0.8, colors });
}

function internalProps(mode: ThemeMode, props: MeterProps): React.ComponentProps<typeof MeterView> {
  return {
    value: props.value, max: props.max, label: props.label, detail: props.detail, thin: props.thin,
    decorative: props.decorative ?? false, model: actualModel(mode, props),
  };
}

function publicMarkup(mode: ThemeMode, props: MeterProps) {
  const html = renderToStaticMarkup(React.createElement(ThemeProvider, { forcedMode: mode,
    children: React.createElement(Meter, props) }));
  return createWindow(html).document.querySelector('.finapp-ui-root')!.firstElementChild!;
}

function internalMarkup(mode: ThemeMode, props: MeterProps) {
  const html = renderToStaticMarkup(React.createElement(MeterView, internalProps(mode, props)));
  return createWindow(html).document.body.firstElementChild!;
}

describe('package-internal actual FinApp Meter presentation', () => {
  it('preserves actual public wrapper rendering, classes, numerical ARIA and existing geometry in both modes', () => {
    const cases: Array<{
      props: MeterProps; width: string; severity: 'normal' | 'warning' | 'over';
    }> = [
      { props: { value: 0, max: 100, label: 'Zero' }, width: '0%', severity: 'normal' },
      { props: { value: -5, max: 100, label: 'Negative' }, width: '0%', severity: 'normal' },
      { props: { value: 25, max: 100, label: 'Normal', detail: 'Synthetic detail' }, width: '25%', severity: 'normal' },
      { props: { value: 50, max: 100, label: 'Custom warning', warnAt: 0.5, thin: true }, width: '50%', severity: 'warning' },
      { props: { value: 80, max: 100, label: 'Default warning' }, width: '80%', severity: 'warning' },
      // The existing generic Meter warns at exactly max and marks only >max
      // over. This test deliberately does not alter budget-specific semantics.
      { props: { value: 100, max: 100, label: 'Exactly max' }, width: '100%', severity: 'warning' },
      { props: { value: 125, max: 100, label: 'Over', detail: 'Synthetic over detail', thin: true }, width: '100%', severity: 'over' },
      { props: { value: 20, max: 0, label: 'Zero max' }, width: '0%', severity: 'normal' },
    ];
    for (const mode of ['light', 'dark'] as const) {
      for (const { props, width, severity } of cases) {
        const original = publicMarkup(mode, props);
        const view = internalMarkup(mode, props);
        const model = actualModel(mode, props);
        expect(model.widthPercent).toBe(width);
        expect(model.severity).toBe(severity);
        expect(original.outerHTML).toBe(view.outerHTML);
        const track = view.querySelector('[role="meter"]')!;
        expect(track).toBeTruthy();
        // Preserve the exact existing numeric attributes, including negative,
        // over-max and zero-max inputs. This extraction is not an ARIA fix.
        expect(track.getAttribute('aria-valuemin')).toBe('0');
        expect(track.getAttribute('aria-valuemax')).toBe(String(props.max));
        expect(track.getAttribute('aria-valuenow')).toBe(String(props.value));
        expect(track.getAttribute('aria-label')).toBe(props.label);
        expect(track.hasAttribute('aria-hidden')).toBe(false);
        expect(track.getAttribute('style')).toMatch(props.thin ? /height:\s*4px/ : /height:\s*8px/);
        expect(track.getAttribute('style')?.toLowerCase()).toContain(model.color.toLowerCase());
        expect(track.querySelector('span')?.getAttribute('style')).toContain(width);
        expect(track.querySelector('span')?.getAttribute('style')?.toLowerCase()).toContain(model.color.toLowerCase());
        expect(view.textContent).toContain(props.label);
        if (props.detail) expect(view.querySelector('small')?.textContent).toBe(props.detail);
        else expect(view.querySelector('small')).toBeNull();
      }
    }
  });

  it('preserves decorative track omission of meter ARIA and optional label/detail content', () => {
    const cases: MeterProps[] = [
      { value: 40, max: 100, decorative: true, label: 'Decorative label', detail: 'Details', thin: true },
      { value: 20, max: 100, decorative: true, detail: 'Only detail' },
      { value: 0, max: 100, decorative: true },
    ];
    for (const mode of ['light', 'dark'] as const) {
      for (const props of cases) {
        const original = publicMarkup(mode, props);
        const view = internalMarkup(mode, props);
        expect(original.outerHTML).toBe(view.outerHTML);
        expect(view.querySelector('[role="meter"]')).toBeNull();
        const track = view.querySelector('[aria-hidden="true"]')!;
        expect(track).toBeTruthy();
        for (const key of ['role', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-label']) {
          expect(track.hasAttribute(key)).toBe(false);
        }
        if (props.label) expect(view.textContent).toContain(props.label);
        if (props.detail) expect(view.querySelector('small')?.textContent).toBe(props.detail);
        else expect(view.querySelector('small')).toBeNull();
        expect(view.children.length).toBe(props.label || props.detail ? 2 : 1);
      }
    }
  });

  it('mounts independent real internal leaves, updates presentation and preserves host root and storage without a provider', async () => {
    const win = createWindow('<!doctype html><html data-theme="host" style="color-scheme:light"><head><meta name="theme-color" content="#123456"></head><body><main></main><aside>Host</aside></body></html>');
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', win.document);
    vi.stubGlobal('HTMLElement', win.HTMLElement);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const main = win.document.querySelector('main')!;
    const root = createRoot(main);
    const hostStyle = win.document.documentElement.getAttribute('style');
    const a: MeterProps = { value: 25, max: 100, label: 'First', detail: 'Before' };
    const b: MeterProps = { value: 50, max: 100, decorative: true, detail: 'Second', thin: true };
    const mount = (first: MeterProps, mode: ThemeMode) => React.act(() => root.render(
      React.createElement(React.Fragment, null,
        React.createElement('section', { id: 'first' },
          React.createElement(MeterView, internalProps(mode, first))),
        React.createElement('section', { id: 'second' },
          React.createElement(MeterView, internalProps('light', b))),
      ),
    ));
    try {
      await mount(a, 'light');
      const first = main.querySelector('#first')!;
      const second = main.querySelector('#second')!;
      const firstBefore = first.innerHTML;
      const secondBefore = second.innerHTML;
      expect(first.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('25');
      expect(second.querySelector('[aria-hidden="true"]')).toBeTruthy();
      const changed: MeterProps = { value: 125, max: 100, label: 'First after', detail: 'After', thin: true };
      await mount(changed, 'dark');
      expect(first.innerHTML).not.toBe(firstBefore);
      expect(second.innerHTML).toBe(secondBefore);
      const track = first.querySelector('[role="meter"]')!;
      expect(track.getAttribute('aria-valuenow')).toBe('125');
      expect(track.getAttribute('aria-label')).toBe('First after');
      expect(track.getAttribute('style')).toMatch(/height:\s*4px/);
      expect(track.querySelector('span')?.getAttribute('style')).toContain('100%');
      expect(track.querySelector('span')?.getAttribute('style')?.toLowerCase()).toContain(actualModel('dark', changed).color.toLowerCase());
      expect(first.querySelector('small')?.textContent).toBe('After');
      expect(main.querySelector('.finapp-ui-root')).toBeNull();
      expect(win.document.documentElement.getAttribute('style')).toBe(hostStyle);
      expect(win.document.documentElement.getAttribute('data-theme')).toBe('host');
      expect(win.document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#123456');
      expect(win.document.querySelector('aside')?.textContent).toBe('Host');
      for (const fn of Object.values(storage)) expect(fn).not.toHaveBeenCalled();
    } finally {
      await React.act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it('keeps the leaf package-internal and shares the actual wrapper CSS without app dependencies', () => {
    const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');
    const source = read('../../packages/ui/src/charts/web/Charts.tsx');
    const leaf = read('../../packages/ui/src/charts/web/MeterView.tsx');
    const css = read('../../packages/ui/src/charts/web/Charts.module.css');
    const barrel = read('../../packages/ui/src/charts/web/index.ts');
    const manifest = JSON.parse(read('../../packages/ui/package.json'));
    expect(source).toContain("import { MeterView } from './MeterView';");
    expect(source).toContain('const model = buildMeterModel({ value, max, warnAt, colors });');
    expect(source).toContain('<MeterView');
    // Only the existing CSS module is imported by the internal view.
    expect(leaf.match(/^import .*;$/gm)).toEqual(["import styles from './Charts.module.css';"]);
    expect(leaf).not.toMatch(/useTheme|useColors|buildMeterModel|localStorage|document\.|window\./);
    expect(css).toContain('.meterTrack span');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(barrel).not.toContain('MeterView');
    expect(JSON.stringify(manifest.exports)).not.toContain('MeterView');
  });
});
