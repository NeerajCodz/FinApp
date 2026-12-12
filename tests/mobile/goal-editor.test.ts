const activeHooks = vi.hoisted(() => ({
  useState: null as ((initial?: unknown) => [unknown, (updater: unknown) => void]) | null,
  useEffect: null as ((effect: () => void, deps?: readonly unknown[]) => void) | null,
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const useState = ((initial?: unknown) =>
    activeHooks.useState
      ? activeHooks.useState(initial)
      : actual.useState(initial)) as typeof actual.useState;
  const useEffect = ((effect: () => void, deps?: readonly unknown[]) =>
    activeHooks.useEffect
      ? activeHooks.useEffect(effect, deps)
      : actual.useEffect(effect, deps)) as typeof actual.useEffect;
  return {
    ...actual,
    default: { ...actual, useState, useEffect },
    useState,
    useEffect,
  };
});

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockTokens = {
  background: '#000000',
  foreground: '#FFFFFF',
  foregroundMuted: '#A1A1AA',
  foregroundSubtle: '#71717A',
  foregroundDisabled: '#52525B',
  primary: '#B7FF4A',
  primaryForeground: '#000000',
  surfaceRaised: '#18181B',
  input: '#111113',
  borderSubtle: '#27272A',
  ring: '#B7FF4A',
  destructive: '#EF4444',
};

vi.mock('react-native', () => {
  const host =
    (name: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(name, props, children as React.ReactNode);
  return {
    View: host('View'),
    Text: host('Text'),
    TextInput: host('TextInput'),
    TouchableOpacity: host('TouchableOpacity'),
    Pressable: host('Pressable'),
  };
});

vi.mock('lucide-react-native', () => {
  const icon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    Bell: icon('BellIcon'),
    Calendar: icon('CalendarIcon'),
    Lightbulb: icon('LightbulbIcon'),
    Target: icon('TargetIcon'),
    TrendingUp: icon('TrendingUpIcon'),
  };
});

vi.mock('@finapp/ui/icons/native', () => ({
  ArrowLeft: (props: Record<string, unknown>) => React.createElement('ArrowLeftIcon', props),
  CaretRight: (props: Record<string, unknown>) => React.createElement('CaretRightIcon', props),
}));

vi.mock('@finapp/ui/native', () => ({
  useTheme: () => ({ tokens: mockTokens }),
  Button: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Button', props, children as React.ReactNode),
  Input: (props: Record<string, unknown>) => React.createElement('Input', props),
  NativeSelect: (props: Record<string, unknown>) => React.createElement('NativeSelect', props),
  Pressable: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Pressable', props, children as React.ReactNode),
  Sheet: ({ visible, children, ...props }: Record<string, unknown>) =>
    visible ? React.createElement('Sheet', props, children as React.ReactNode) : null,
  Text: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Text', props, children as React.ReactNode),
  Typography: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Typography', props, children as React.ReactNode),
}));

vi.mock('../../packages/ui/src/finance/native/EntityColorPicker', () => ({
  EntityColorPicker: (props: Record<string, unknown>) =>
    React.createElement('EntityColorPicker', props),
}));

vi.mock('../../packages/ui/src/finance/native/EntityIconPicker', () => ({
  EntityIcon: (props: Record<string, unknown>) => React.createElement('EntityIcon', props),
  EntityIconPicker: (props: Record<string, unknown>) =>
    React.createElement('EntityIconPicker', props),
}));

vi.mock('../../packages/ui/src/finance/native/GoalsParts', () => ({
  Panel: ({ title, children, ...props }: Record<string, unknown>) =>
    React.createElement('Panel', { title, ...props }, children as React.ReactNode),
  Ring: (props: Record<string, unknown>) => React.createElement('Ring', props),
  Trend: (props: Record<string, unknown>) => React.createElement('Trend', props),
  ContributionTable: (props: Record<string, unknown>) =>
    React.createElement('ContributionTable', props),
}));

import { GoalEditor } from '../../packages/ui/src/finance/native/GoalEditor';
import type {
  GoalEditorProps,
  GoalEditorValues,
} from '../../packages/ui/src/finance/web/GoalEditor';

type NodeElement = React.ReactElement<Record<string, unknown>>;

/** Lightweight hook-aware renderer for pure Node Vitest runs (no DOM required). */
function createRenderer(element: React.ReactElement) {
  let stateIndex = 0;
  let effectIndex = 0;
  const states: unknown[] = [];
  const effectDeps: (readonly unknown[] | undefined)[] = [];
  let rootTree: React.ReactNode = null;

  function renderTree(node: React.ReactNode): React.ReactNode {
    if (node === null || node === undefined || typeof node === 'boolean') return null;
    if (typeof node === 'string' || typeof node === 'number') return node;
    if (Array.isArray(node)) return node.map(renderTree);
    if (!React.isValidElement(node)) return node;

    const el = node as NodeElement;
    if (el.type === React.Fragment) {
      return React.createElement(
        React.Fragment,
        null,
        renderTree(el.props.children as React.ReactNode),
      );
    }
    if (typeof el.type === 'function') {
      const fn = el.type as (props: Record<string, unknown>) => React.ReactNode;
      return renderTree(fn(el.props));
    }
    const children = el.props.children as React.ReactNode;
    if (children === undefined) return el;
    return React.cloneElement(el, undefined, renderTree(children));
  }

  function render(nextElement = element) {
    stateIndex = 0;
    effectIndex = 0;
    activeHooks.useState = (initial?: unknown) => {
      const idx = stateIndex++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setState = (updater: unknown) => {
        states[idx] =
          typeof updater === 'function'
            ? (updater as (prev: unknown) => unknown)(states[idx])
            : updater;
      };
      return [states[idx], setState];
    };
    activeHooks.useEffect = (effect: () => void, deps?: readonly unknown[]) => {
      const idx = effectIndex++;
      const prev = effectDeps[idx];
      const changed =
        !prev ||
        !deps ||
        prev.length !== deps.length ||
        deps.some((d, i) => !Object.is(d, prev[i]));
      if (changed) {
        effectDeps[idx] = deps;
        effect();
      }
    };

    try {
      rootTree = renderTree(nextElement);
    } finally {
      activeHooks.useState = null;
      activeHooks.useEffect = null;
    }
    return rootTree;
  }

  render();

  return {
    get tree() {
      return rootTree;
    },
    rerender: () => render(),
  };
}

function findAll(
  node: React.ReactNode,
  predicate: (el: NodeElement) => boolean,
  results: NodeElement[] = [],
): NodeElement[] {
  if (!node) return results;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, results);
    return results;
  }
  if (!React.isValidElement(node)) return results;
  const el = node as NodeElement;
  if (predicate(el)) results.push(el);
  if (el.props.children) findAll(el.props.children as React.ReactNode, predicate, results);
  return results;
}

function textContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (React.isValidElement(node)) {
    return textContent((node as NodeElement).props.children as React.ReactNode);
  }
  return '';
}

function makeProps(overrides: Partial<GoalEditorProps> = {}): GoalEditorProps {
  return {
    title: 'Goal details',
    screenTitle: 'New goal',
    description: 'Set a goal, stay motivated, and build a brighter financial future.',
    currency: 'USD',
    saving: false,
    onSave: () => {},
    onCancel: () => {},
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('native GoalEditor', () => {
  it('renders Goal type once in create mode and uses a Pressable instead of a YYYY-MM-DD Input', () => {
    const renderer = createRenderer(React.createElement(GoalEditor, makeProps()));

    const goalTypeSelects = findAll(
      renderer.tree,
      (el) => el.type === 'NativeSelect' && el.props.label === 'Goal type',
    );
    expect(goalTypeSelects).toHaveLength(1);

    const dateTextInputs = findAll(
      renderer.tree,
      (el) => el.type === 'Input' && el.props.placeholder === 'YYYY-MM-DD',
    );
    expect(dateTextInputs).toHaveLength(0);

    const dateTriggers = findAll(
      renderer.tree,
      (el) =>
        el.type === 'Pressable' &&
        typeof el.props.accessibilityLabel === 'string' &&
        el.props.accessibilityLabel.startsWith('Target date (optional)'),
    );
    expect(dateTriggers).toHaveLength(1);
    expect(textContent(dateTriggers[0])).toContain('Select target date');
  });

  it('retains Goal type once inside Additional settings in edit mode', () => {
    const renderer = createRenderer(
      React.createElement(
        GoalEditor,
        makeProps({
          title: 'Europe Trip',
          screenTitle: 'Edit goal',
          initial: {
            name: 'Europe Trip',
            target: '5000',
            targetDate: '2026-12-15',
            goalType: 'Travel',
          },
          onArchive: () => {},
        }),
      ),
    );

    const allGoalTypeSelects = findAll(
      renderer.tree,
      (el) => el.type === 'NativeSelect' && el.props.label === 'Goal type',
    );
    expect(allGoalTypeSelects).toHaveLength(1);

    const additionalPanel = findAll(
      renderer.tree,
      (el) => el.type === 'Panel' && el.props.title === 'Additional settings',
    );
    expect(additionalPanel).toHaveLength(1);
    expect(
      findAll(
        additionalPanel[0],
        (el) => el.type === 'NativeSelect' && el.props.label === 'Goal type',
      ),
    ).toHaveLength(1);
  });

  it('updates and clears targetDate through DateTimePicker inside Sheet without UTC date shifts', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, 22, 30, 0));

    let savedValues: GoalEditorValues | undefined;
    const renderer = createRenderer(
      React.createElement(
        GoalEditor,
        makeProps({
          initial: { name: 'Europe Trip', target: '150000' },
          onSave: (values) => {
            savedValues = values;
          },
        }),
      ),
    );

    // Sheet starts closed
    expect(findAll(renderer.tree, (el) => el.type === 'Sheet')).toHaveLength(0);

    // Open Target date sheet
    const dateTrigger = findAll(
      renderer.tree,
      (el) =>
        el.type === 'Pressable' &&
        typeof el.props.accessibilityLabel === 'string' &&
        el.props.accessibilityLabel.startsWith('Target date (optional)'),
    )[0]!;
    (dateTrigger.props.onPress as () => void)();
    renderer.rerender();

    const sheets = findAll(renderer.tree, (el) => el.type === 'Sheet');
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.props.title).toBe('Target date');

    // Empty targetDate initializes DateTimePicker to tomorrow (Dec 12, 2026) without writing to form state
    const selectedDayButtons = findAll(
      sheets[0],
      (el) =>
        el.type === 'TouchableOpacity' &&
        (el.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true,
    );
    expect(selectedDayButtons).toHaveLength(1);
    expect(textContent(selectedDayButtons[0])).toBe('12');

    // Closing via Done without picking a day leaves targetDate empty
    const doneBtn = findAll(
      sheets[0],
      (el) => el.type === 'Button' && textContent(el) === 'Done',
    )[0]!;
    (doneBtn.props.onPress as () => void)();
    renderer.rerender();
    expect(findAll(renderer.tree, (el) => el.type === 'Sheet')).toHaveLength(0);

    const createBtn = findAll(
      renderer.tree,
      (el) => el.type === 'Button' && textContent(el) === 'Create goal',
    )[0]!;
    (createBtn.props.onPress as () => void)();
    expect(savedValues?.targetDate).toBe('');

    // Re-open sheet and pick day 15
    const reopenTrigger = findAll(
      renderer.tree,
      (el) =>
        el.type === 'Pressable' &&
        typeof el.props.accessibilityLabel === 'string' &&
        el.props.accessibilityLabel.startsWith('Target date (optional)'),
    )[0]!;
    (reopenTrigger.props.onPress as () => void)();
    renderer.rerender();

    const openSheet = findAll(renderer.tree, (el) => el.type === 'Sheet')[0]!;
    const day15Button = findAll(
      openSheet,
      (el) => el.type === 'TouchableOpacity' && textContent(el) === '15',
    )[0]!;
    (day15Button.props.onPress as () => void)();
    renderer.rerender();

    // Save and verify local YYYY-MM-DD value
    const createBtnAfterPick = findAll(
      renderer.tree,
      (el) => el.type === 'Button' && textContent(el) === 'Create goal',
    )[0]!;
    (createBtnAfterPick.props.onPress as () => void)();
    expect(savedValues?.targetDate).toBe('2026-12-15');

    // Clear resets targetDate back to empty string and closes sheet
    const clearBtn = findAll(
      renderer.tree,
      (el) => el.type === 'Button' && textContent(el) === 'Clear',
    )[0]!;
    (clearBtn.props.onPress as () => void)();
    renderer.rerender();

    expect(findAll(renderer.tree, (el) => el.type === 'Sheet')).toHaveLength(0);
    const createBtnAfterClear = findAll(
      renderer.tree,
      (el) => el.type === 'Button' && textContent(el) === 'Create goal',
    )[0]!;
    (createBtnAfterClear.props.onPress as () => void)();
    expect(savedValues?.targetDate).toBe('');
  });
});
