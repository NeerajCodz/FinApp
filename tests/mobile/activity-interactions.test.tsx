import { createRequire } from 'node:module';
import React, { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FlatListProps, PressableProps, TextProps } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokens } from '@finapp/ui/tokens';
import {
  ActivityTransactionList,
  type ActivityTransactionItem,
} from '../../packages/ui/src/activity/native/ActivityTransactionList';
import { DateRangePopover } from '../../packages/ui/src/activity/native/DateRangePopover';
import { formatCalendarDate } from '../../packages/ui/src/activity/dateRangeCalendar';

function TestPressable({
  children,
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityRole,
  accessibilityState,
}: PressableProps) {
  return (
    <button
      type="button"
      aria-label={accessibilityLabel}
      role={accessibilityRole === 'checkbox' ? 'checkbox' : undefined}
      aria-checked={accessibilityState?.checked}
      disabled={disabled ?? undefined}
      onClick={() => onPress?.({} as Parameters<NonNullable<PressableProps['onPress']>>[0])}
    >
      {typeof children !== 'function' ? children : null}
    </button>
  );
}

vi.mock('react-native', () => ({
  View: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ScrollView: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ActivityIndicator: () => null,
  Modal: ({ visible, children }: React.PropsWithChildren<{ visible: boolean }>) =>
    visible ? <section>{children}</section> : null,
  Pressable: TestPressable,
  FlatList: ({
    data,
    keyExtractor,
    renderItem,
    ListHeaderComponent,
    ListEmptyComponent,
    ListFooterComponent,
  }: FlatListProps<ActivityTransactionItem>) => (
    <div>
      {React.isValidElement(ListHeaderComponent) ? ListHeaderComponent : null}
      {data?.length
        ? Array.from(data, (item, index) => (
            <React.Fragment key={keyExtractor?.(item, index)}>
              {renderItem?.({
                item,
                index,
                separators: { highlight() {}, unhighlight() {}, updateProps() {} },
              })}
            </React.Fragment>
          ))
        : React.isValidElement(ListEmptyComponent)
          ? ListEmptyComponent
          : null}
      {React.isValidElement(ListFooterComponent) ? ListFooterComponent : null}
    </div>
  ),
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@finapp/ui/native', () => {
  const Text = ({ children, accessibilityRole }: TextProps) =>
    accessibilityRole === 'header' ? <h2>{children}</h2> : <span>{children}</span>;
  const tokens = createTokens('light');
  return {
    Button: TestPressable,
    Pressable: TestPressable,
    Text,
    Typography: Text,
    useTheme: () => ({ tokens }),
  };
});
vi.mock('@finapp/ui/icons/native', () => {
  const Icon = () => null;
  return {
    CalendarDays: Icon,
    CaretRight: Icon,
    Check: Icon,
    Car: Icon,
    Landmark: Icon,
    ReceiptText: Icon,
    ShoppingBag: Icon,
    Utensils: Icon,
  };
});
vi.mock('../../packages/ui/src/finance/native/FinanceEmptyState', () => ({
  FinanceEmptyState: ({ title }: { title: string }) => <span>{title}</span>,
}));

const require = createRequire(import.meta.url);
const { createWindow } = require('domino') as {
  createWindow: (markup: string) => Window & { Event: typeof Event };
};
let root: Root | undefined;

afterEach(async () => {
  try {
    await React.act(() => root?.unmount());
  } finally {
    root = undefined;
    vi.unstubAllGlobals();
  }
});

async function mount(element: React.ReactElement) {
  const win = createWindow('<!doctype html><html><body><main></main></body></html>');
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', win.document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const main = win.document.querySelector('main')!;
  const view = createRoot(main);
  root = view;
  await React.act(() => view.render(element));
  const findButton = (name: string | RegExp) =>
    Array.from(main.querySelectorAll('button')).find((button) => {
      const label = button.getAttribute('aria-label') ?? button.textContent ?? '';
      return typeof name === 'string' ? label === name : name.test(label);
    });
  return {
    main,
    findButton,
    async press(name: string | RegExp) {
      const button = findButton(name);
      if (!button || button.disabled) throw new Error(`Button ${name} is unavailable`);
      await React.act(() => {
        button.dispatchEvent(new win.Event('click', { bubbles: true }));
      });
    },
  };
}

const item = {
  category: 'Food',
  date: 'Jun 13, 2026',
  day: 'Jun 13, 2026',
  amountMinor: 1250n,
  currency: 'GBP',
  type: 'expense',
} as const;

const personalItem = { ...item, id: 'coffee', title: 'Coffee' };
const groupItem = { ...item, id: 'dinner', title: 'Shared dinner' };

describe('mobile Activity interactions', () => {
  it('keeps row navigation separate from personal transaction selection and bulk trash', async () => {
    const onSelect = vi.fn();
    const onTrash = vi.fn();
    function Timeline() {
      const [ids, setIds] = useState<string[]>([]);
      return (
        <ActivityTransactionList
          items={[personalItem, groupItem]}
          loading={false}
          query=""
          onSelect={onSelect}
          selectableIds={new Set([personalItem.id])}
          selectedIds={ids}
          onToggleSelect={(id) =>
            setIds((prior) =>
              prior.includes(id) ? prior.filter((selected) => selected !== id) : [...prior, id],
            )
          }
          onClearSelection={() => setIds([])}
          onDeleteSelected={() => onTrash(ids)}
        />
      );
    }
    const screen = await mount(<Timeline />);
    expect(
      Array.from(screen.main.querySelectorAll('h2'), (heading) => heading.textContent),
    ).toEqual(['Timeline', item.day]);
    await screen.press(/^Coffee,/);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(personalItem.id);
    await screen.press('Select');
    expect(screen.findButton('Select Shared dinner')).toBeUndefined();
    expect(screen.findButton('Move to Trash')?.disabled).toBe(true);
    await screen.press('Select Coffee');
    expect(screen.findButton('Select Coffee')?.getAttribute('aria-checked')).toBe('true');
    expect(onSelect).toHaveBeenCalledTimes(1);
    await screen.press('Move to Trash');
    expect(onTrash).toHaveBeenCalledExactlyOnceWith([personalItem.id]);
    await screen.press('Done');
    expect(screen.findButton('Select Coffee')).toBeUndefined();
    await screen.press('Select');
    expect(screen.findButton('Move to Trash')?.disabled).toBe(true);
  });

  it('normalizes backwards date selection and discards an unapplied edit on cancel', async () => {
    const onPresetSelect = vi.fn();
    const onRangeApply = vi.fn();
    const screen = await mount(
      <DateRangePopover
        label="June 2026"
        startDate="2026-06-01"
        endDate="2026-06-30"
        presets={[{ value: 'today', label: 'Today' }]}
        onPresetSelect={onPresetSelect}
        onRangeApply={onRangeApply}
      />,
    );
    const open = 'Date range: June 2026. Change date range';
    await screen.press(open);
    await screen.press(formatCalendarDate('2026-06-20'));
    await screen.press('Cancel');
    expect(screen.findButton('Apply this day')).toBeUndefined();
    expect(onRangeApply).not.toHaveBeenCalled();
    await screen.press(open);
    await screen.press(formatCalendarDate('2026-06-18'));
    await screen.press(formatCalendarDate('2026-06-12'));
    await screen.press('Apply range');
    expect(onRangeApply).toHaveBeenCalledExactlyOnceWith('2026-06-12', '2026-06-18');
    await screen.press(open);
    await screen.press('Today');
    expect(onPresetSelect).toHaveBeenCalledExactlyOnceWith('today');
    expect(onRangeApply).toHaveBeenCalledTimes(1);
  });
});
