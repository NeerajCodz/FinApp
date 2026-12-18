const activeHooks = vi.hoisted(() => ({
  useState: null as ((initial?: unknown) => [unknown, (updater: unknown) => void]) | null,
  useEffect: null as ((effect: () => void, deps?: readonly unknown[]) => void) | null,
  useMemo: null as (<T>(factory: () => T, deps?: readonly unknown[]) => T) | null,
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
  const useMemo = (<T>(factory: () => T, deps?: readonly unknown[]) =>
    activeHooks.useMemo
      ? activeHooks.useMemo(factory, deps)
      : actual.useMemo(factory, deps)) as typeof actual.useMemo;
  return {
    ...actual,
    default: { ...actual, useState, useEffect, useMemo },
    useState,
    useEffect,
    useMemo,
  };
});

import React from 'react';
import { describe, expect, it, vi } from 'vitest';

const mockTokens = {
  background: '#000000',
  card: '#111113',
  foreground: '#FFFFFF',
  foregroundMuted: '#A1A1AA',
  foregroundSubtle: '#71717A',
  primary: '#B7FF4A',
  primaryForeground: '#000000',
  surfaceSubtle: '#141416',
  surfaceRaised: '#18181B',
  border: '#27272A',
  borderSubtle: '#27272A',
  destructive: '#EF4444',
  income: '#22C55E',
  expense: '#EF4444',
};

vi.mock('react-native', () => {
  const host =
    (name: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(name, props, children as React.ReactNode);
  return {
    KeyboardAvoidingView: host('KeyboardAvoidingView'),
    Platform: { OS: 'ios' },
    Pressable: host('Pressable'),
    ScrollView: host('ScrollView'),
    StyleSheet: { create: <T>(styles: T) => styles },
    Switch: host('Switch'),
    View: host('View'),
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('@finapp/ui/icons/native', () => {
  const icon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    ArrowLeft: icon('ArrowLeft'),
    ArrowUpRight: icon('ArrowUpRight'),
    CalendarDays: icon('CalendarDays'),
    CaretRight: icon('CaretRight'),
    Check: icon('Check'),
    Coins: icon('Coins'),
    CurrencyDollar: icon('CurrencyDollar'),
    EyeOff: icon('EyeOff'),
    Landmark: icon('Landmark'),
    MagnifyingGlass: icon('MagnifyingGlass'),
    Plus: icon('Plus'),
    ReceiptText: icon('ReceiptText'),
    Wallet: icon('Wallet'),
  };
});

vi.mock('@finapp/ui/native', () => ({
  useTheme: () => ({ tokens: mockTokens }),
  Button: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Button', props, children as React.ReactNode),
  Empty: (props: Record<string, unknown>) => React.createElement('Empty', props),
  Input: (props: Record<string, unknown>) => React.createElement('Input', props),
  Label: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Label', props, children as React.ReactNode),
  Pressable: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Pressable', props, children as React.ReactNode),
  Sheet: ({ visible, children, ...props }: Record<string, unknown>) =>
    visible ? React.createElement('Sheet', props, children as React.ReactNode) : null,
  Text: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Text', props, children as React.ReactNode),
  Typography: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Typography', props, children as React.ReactNode),
}));

vi.mock('../../packages/ui/src/finance/native/CurrencyInput', () => ({
  CurrencyInput: (props: Record<string, unknown>) => React.createElement('CurrencyInput', props),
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

vi.mock('../../packages/ui/src/finance/native/TransactionRow', () => ({
  TransactionRow: (props: Record<string, unknown>) => React.createElement('TransactionRow', props),
}));

vi.mock('../../packages/ui/src/finance/native/FinanceEmptyState', () => ({
  FinanceEmptyState: (props: Record<string, unknown>) =>
    React.createElement('FinanceEmptyState', props),
}));

vi.mock('../../packages/ui/src/finance/native/Money', () => ({
  Money: (props: Record<string, unknown>) => React.createElement('Money', props),
}));

vi.mock('../../packages/ui/src/finance/native/FormDialog', () => ({
  FormDialog: ({ open, children, ...props }: Record<string, unknown>) =>
    open ? React.createElement('FormDialog', props, children as React.ReactNode) : null,
}));

vi.mock('../../packages/ui/src/finance/native/OfflineNotice', () => ({
  OfflineNotice: (props: Record<string, unknown>) => React.createElement('OfflineNotice', props),
}));

vi.mock('../../packages/ui/src/finance/native/SurfaceError', () => ({
  SurfaceError: (props: Record<string, unknown>) => React.createElement('SurfaceError', props),
}));

vi.mock('../../packages/ui/src/finance/native/ListAnalyticsSection', () => ({
  ListAnalyticsSection: (props: Record<string, unknown>) =>
    React.createElement('ListAnalyticsSection', props),
}));

import {
  AccountFormScreen,
  type AccountFormValue,
} from '../../packages/ui/src/finance/native/AccountFormScreen';
import { AccountDetailView } from '../../packages/ui/src/finance/native/AccountsExperience';

type NodeElement = React.ReactElement<Record<string, unknown>>;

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

function renderWithHooks(element: React.ReactElement): React.ReactNode {
  let stateIndex = 0;
  const states: unknown[] = [];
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
  activeHooks.useEffect = () => {};
  activeHooks.useMemo = <T>(factory: () => T) => factory();

  try {
    return renderTree(element);
  } finally {
    activeHooks.useState = null;
    activeHooks.useEffect = null;
    activeHooks.useMemo = null;
  }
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

describe('native AccountFormScreen optional color', () => {
  const baseValue: AccountFormValue = {
    name: 'HDFC Bank',
    type: 'bank',
    customType: '',
    currency: 'USD',
    openingBalance: '2500.00',
    isIncludedInTotal: true,
  };

  it('enables submit without color, previews default theme primary, and labels color optional', () => {
    const tree = renderWithHooks(
      React.createElement(AccountFormScreen, {
        title: 'New account',
        subtitle: 'Add an account to track your money.',
        value: baseValue,
        currencies: ['USD', 'EUR'],
        onChange: () => {},
        onSubmit: () => {},
        onBack: () => {},
        submitLabel: 'Create account',
      }),
    );

    const picker = findAll(tree, (el) => el.type === 'EntityColorPicker')[0]!;
    expect(picker.props.label).toBe('Color (optional) · Default theme');

    const icon = findAll(tree, (el) => el.type === 'Landmark')[0]!;
    expect(icon.props.color).toBe(mockTokens.primary);

    const submit = findAll(
      tree,
      (el) => el.type === 'Button' && textContent(el) === 'Create account',
    )[0]!;
    expect(submit.props.disabled).toBe(false);
  });

  it('uses Color (optional) label and custom hex color when color is set', () => {
    const tree = renderWithHooks(
      React.createElement(AccountFormScreen, {
        mode: 'edit',
        title: 'HDFC Bank',
        subtitle: 'Update your account details and settings.',
        value: { ...baseValue, color: '#5B8CFF' },
        currencies: ['USD', 'EUR'],
        onChange: () => {},
        onSubmit: () => {},
        onBack: () => {},
        submitLabel: 'Save changes',
      }),
    );

    const picker = findAll(tree, (el) => el.type === 'EntityColorPicker')[0]!;
    expect(picker.props.label).toBe('Color (optional)');

    const icon = findAll(tree, (el) => el.type === 'Landmark')[0]!;
    expect(icon.props.color).toBe('#5B8CFF');

    const submit = findAll(
      tree,
      (el) => el.type === 'Button' && textContent(el) === 'Save changes',
    )[0]!;
    expect(submit.props.disabled).toBe(false);
  });
});

describe('native AccountDetailView inline edit action', () => {
  const baseAccount = {
    id: 'acc-1',
    name: 'HDFC Bank',
    type: 'bank',
    currency: 'USD',
    balanceMinor: 250_000n,
    isIncludedInTotal: true,
  };

  const baseProps = {
    account: baseAccount,
    activity: [],
    flowActivity: [],
    isBusy: false,
    topInset: 44,
    bottomInset: 34,
    onRename: async () => true,
    onArchive: async () => true,
    onSetIcon: () => {},
    onSetColor: () => {},
    onAddTransaction: () => {},
    onOpenTransaction: () => {},
    onBack: () => {},
  };

  it('renders Edit details inside ScrollView detailActions when active and onEdit is provided', () => {
    const onEdit = vi.fn();
    const tree = renderWithHooks(React.createElement(AccountDetailView, { ...baseProps, onEdit }));

    const scrollViews = findAll(tree, (el) => el.type === 'ScrollView');
    expect(scrollViews).toHaveLength(1);

    const editButtons = findAll(
      scrollViews[0],
      (el) => el.type === 'Button' && textContent(el) === 'Edit details',
    );
    expect(editButtons).toHaveLength(1);
    (editButtons[0]!.props.onPress as () => void)();
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('hides Edit details when account is archived or onEdit is omitted', () => {
    const archivedTree = renderWithHooks(
      React.createElement(AccountDetailView, {
        ...baseProps,
        account: { ...baseAccount, archivedAt: Date.now() },
        onEdit: () => {},
      }),
    );
    expect(
      findAll(archivedTree, (el) => el.type === 'Button' && textContent(el) === 'Edit details'),
    ).toHaveLength(0);

    const withoutHandlerTree = renderWithHooks(React.createElement(AccountDetailView, baseProps));
    expect(
      findAll(
        withoutHandlerTree,
        (el) => el.type === 'Button' && textContent(el) === 'Edit details',
      ),
    ).toHaveLength(0);
  });
});
