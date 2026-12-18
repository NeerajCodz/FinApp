import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDialogFocus } from '../../packages/ui/src/web/useDialogFocus';

const { cleanups } = vi.hoisted(() => ({ cleanups: [] as (() => void)[] }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  },
  useRef: <T>(current: T) => ({ current }),
}));

let activeElement: FocusElement;

function setActiveElement(element: FocusElement) {
  activeElement = element;
}

class FocusElement {
  isConnected = true;
  focus() {
    if (this.isConnected) setActiveElement(this);
  }
}

function DialogFocusFixture({
  panel,
  triggerRef,
}: {
  panel: FocusElement;
  triggerRef: { current: FocusElement | null };
}) {
  useDialogFocus({
    open: true,
    containerRef: { current: panel as unknown as HTMLElement },
    returnFocusRef: triggerRef as unknown as { current: HTMLElement | null },
  });
  return null;
}

function openDialog(triggerRef: { current: FocusElement | null }, previous: FocusElement) {
  activeElement = previous;
  vi.stubGlobal('HTMLElement', FocusElement);
  vi.stubGlobal('document', {
    get activeElement() {
      return activeElement;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const panel = new FocusElement();
  DialogFocusFixture({ panel, triggerRef });
  expect(activeElement).toBe(panel);
}

function closeDialog() {
  cleanups.pop()?.();
}

afterEach(() => {
  while (cleanups.length) closeDialog();
  vi.unstubAllGlobals();
});

describe('dialog focus restoration', () => {
  it('restores focus to the current trigger if the original was replaced while open', () => {
    const original = new FocusElement();
    const replacement = new FocusElement();
    const triggerRef = { current: original };
    openDialog(triggerRef, original);
    original.isConnected = false;
    triggerRef.current = replacement;

    closeDialog();

    expect(activeElement).toBe(replacement);
  });

  it('restores the previous element if the trigger unmounted while open', () => {
    const trigger = new FocusElement();
    const previous = new FocusElement();
    const triggerRef = { current: trigger as FocusElement | null };
    openDialog(triggerRef, previous);
    trigger.isConnected = false;
    triggerRef.current = null;

    closeDialog();

    expect(activeElement).toBe(previous);
  });
});
