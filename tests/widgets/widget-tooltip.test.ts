import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { WIDGET_TOOLTIP_CLOSE_DELAY_MS, widgetTooltipScript } from '@finapp/widgets';

type Listener = (event: object) => void;

function setup() {
  const docListeners = new Map<string, Listener>();
  const tipListeners = new Map<string, Listener>();
  const tip = {
    offsetWidth: 72,
    offsetHeight: 42,
    style: { display: '', left: '', top: '' },
    textContent: '',
    setAttribute: () => {},
    addEventListener: (name: string, listener: Listener) => tipListeners.set(name, listener),
    contains(node: unknown) {
      return this === node;
    },
  };
  const document = {
    body: { appendChild: () => {} },
    createElement: () => tip,
    addEventListener: (name: string, listener: Listener) => docListeners.set(name, listener),
  };
  runInNewContext(widgetTooltipScript, {
    document,
    window: { innerWidth: 120, innerHeight: 75 },
    setTimeout,
    clearTimeout,
  });
  return {
    tip,
    emit(type: string, event: object = {}) {
      docListeners.get(type)!(event);
    },
    emitTip(type: string) {
      tipListeners.get(type)!({});
    },
  };
}

function mark(text: string, left: number, top: number) {
  return {
    closest(selector: string) {
      return selector === '[data-tip]' ? this : null;
    },
    getAttribute: () => text,
    getBoundingClientRect: () => ({ left, right: left + 10, top, bottom: top + 12 }),
  };
}

it('anchors focused chart marks and clamps the tooltip at the viewport edges', () => {
  const { tip, emit } = setup();
  const upperLeft = mark('Income', -10, -8);
  const lowerRight = mark('Spending', 119, 38);

  emit('focusin', { target: upperLeft });
  expect(tip.textContent).toBe('Income');
  expect(tip.style).toEqual({ display: 'block', left: '6px', top: '14px' });

  emit('focusout', { target: upperLeft, relatedTarget: lowerRight });
  emit('focusin', { target: lowerRight });
  expect(tip.textContent).toBe('Spending');
  expect(tip.style).toEqual({ display: 'block', left: '42px', top: '27px' });

  emit('focusout', { target: lowerRight, relatedTarget: null });
  expect(tip.style.display).toBe('none');
});

it('persists across pointer exit while focused, and Escape blocks reopening until focus leaves', () => {
  const { tip, emit } = setup();
  const point = mark('Income', 24, 28);
  emit('focusin', { target: point });
  emit('pointerleave');
  expect(tip.style.display).toBe('block');

  const stopPropagation = vi.fn();
  emit('keydown', { key: 'Escape', stopPropagation });
  expect(stopPropagation).toHaveBeenCalledOnce();
  expect(tip.style.display).toBe('none');
  emit('focusin', { target: point });
  emit('pointermove', { target: point, clientX: 30, clientY: 30 });
  expect(tip.style.display).toBe('none');

  emit('focusout', { target: point });
  emit('focusin', { target: point });
  expect(tip.style.display).toBe('block');
});

it('preserves delayed pointer travel into the tooltip and closes after leaving it', () => {
  vi.useFakeTimers();
  try {
    const { tip, emit, emitTip } = setup();
    emit('pointermove', { target: mark('Income', 24, 28), clientX: 30, clientY: 30 });
    emit('pointermove', { target: null, clientX: 40, clientY: 40 });
    vi.advanceTimersByTime(WIDGET_TOOLTIP_CLOSE_DELAY_MS - 1);
    expect(tip.style.display).toBe('block');
    emitTip('pointerenter');
    vi.advanceTimersByTime(WIDGET_TOOLTIP_CLOSE_DELAY_MS);
    expect(tip.style.display).toBe('block');
    emitTip('pointerleave');
    vi.advanceTimersByTime(WIDGET_TOOLTIP_CLOSE_DELAY_MS);
    expect(tip.style.display).toBe('none');
  } finally {
    vi.useRealTimers();
  }
});
