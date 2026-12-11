import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTokens } from '@finapp/ui/tokens';

const { routerMock, crashCaptureMock, pathnameState } = vi.hoisted(() => ({
  routerMock: {
    canGoBack: vi.fn(() => false),
    back: vi.fn(),
    navigate: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  },
  crashCaptureMock: vi.fn(() => '0123456789abcdef0123456789abcdef'),
  pathnameState: { value: '/account/acc_123' },
}));

vi.mock('react-native', () => ({
  Text: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('RNText', props, children as React.ReactNode),
  TouchableOpacity: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('TouchableOpacity', props, children as React.ReactNode),
  View: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('View', props, children as React.ReactNode),
}));

vi.mock('expo-router', () => ({
  router: routerMock,
  usePathname: () => pathnameState.value,
}));

vi.mock('@finapp/ui/native', () => ({
  useTheme: () => ({ tokens: createTokens('dark') }),
}));

vi.mock('@finapp/ui/illustrations', () => ({
  Illustration: (props: Record<string, unknown>) => React.createElement('Illustration', props),
}));

vi.mock('@/lib/crash', () => ({
  crashReporter: {
    capture: crashCaptureMock,
  },
}));

(globalThis as { __DEV__?: boolean }).__DEV__ = false;

import {
  AppErrorBoundary,
  ErrorFallbackView,
  StaticErrorFallback,
  buildCrashReportHref,
  consumeRecoveryNavigation,
  queueRecoveryNavigation,
} from '../../apps/mobile/components/AppErrorBoundary';

type ElementLike = React.ReactElement<Record<string, unknown>>;

function collectElements(node: React.ReactNode, acc: ElementLike[] = []): ElementLike[] {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, acc);
    return acc;
  }
  if (React.isValidElement(node)) {
    const element = node as ElementLike;
    acc.push(element);
    collectElements(element.props.children as React.ReactNode, acc);
  }
  return acc;
}

function textContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (React.isValidElement(node)) {
    return textContent((node as ElementLike).props.children as React.ReactNode);
  }
  return '';
}

function findButton(tree: React.ReactNode, label: string): ElementLike | undefined {
  return collectElements(tree).find(
    (el) => el.props.accessibilityRole === 'button' && textContent(el) === label,
  );
}

describe('AppErrorBoundary recovery helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathnameState.value = '/account/acc_123';
    consumeRecoveryNavigation();
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
  });

  it('builds /support/new href with crash and error query parameters', () => {
    const err = new TypeError('Cannot read properties of undefined');
    expect(buildCrashReportHref(err, '0123456789abcdef0123456789abcdef')).toBe(
      '/support/new?crash=0123456789abcdef0123456789abcdef&error=TypeError',
    );
    expect(buildCrashReportHref(err, null)).toBe('/support/new?error=TypeError');
  });

  it('queues and consumes recovery navigation once', () => {
    expect(consumeRecoveryNavigation()).toBeNull();
    queueRecoveryNavigation({ action: 'replace', href: '/(tabs)' });
    expect(consumeRecoveryNavigation()).toEqual({ action: 'replace', href: '/(tabs)' });
    expect(consumeRecoveryNavigation()).toBeNull();
  });

  it('renders screen-level recovery actions and hides raw stack traces in production', () => {
    routerMock.canGoBack.mockReturnValue(true);
    const retry = vi.fn();
    const error = new RangeError('Sensitive internal details');
    error.stack = 'RangeError: Sensitive internal details\n    at SecretComponent.tsx:42';

    const tree = ErrorFallbackView({
      error,
      retry,
      tokens: createTokens('dark'),
      illustrated: true,
      crashId: 'abcdef0123456789abcdef0123456789',
      navigationMounted: true,
    });

    const fullText = textContent(tree);
    expect(fullText).toContain('Something went wrong here.');
    expect(fullText).toContain('Your saved financial data is safe.');
    expect(fullText).not.toContain('Sensitive internal details');
    expect(fullText).not.toContain('SecretComponent.tsx');

    expect(findButton(tree, 'Go home')).toBeDefined();
    expect(findButton(tree, 'Try again')).toBeDefined();
    expect(findButton(tree, 'Go back')).toBeDefined();
    expect(findButton(tree, 'Report this problem')).toBeDefined();
  });

  it('hides Go back when router.canGoBack() is false', () => {
    routerMock.canGoBack.mockReturnValue(false);
    const tree = ErrorFallbackView({
      error: new Error('boom'),
      retry: vi.fn(),
      tokens: createTokens('dark'),
      navigationMounted: true,
    });

    expect(findButton(tree, 'Go home')).toBeDefined();
    expect(findButton(tree, 'Try again')).toBeDefined();
    expect(findButton(tree, 'Go back')).toBeUndefined();
    expect(findButton(tree, 'Report this problem')).toBeDefined();
  });

  it('clears boundary state alongside direct navigation for screen-level actions', () => {
    routerMock.canGoBack.mockReturnValue(true);
    const retry = vi.fn();
    const error = new TypeError('Broken detail screen');
    const crashId = 'abcdef0123456789abcdef0123456789';

    const tree = ErrorFallbackView({
      error,
      retry,
      tokens: createTokens('dark'),
      crashId,
      navigationMounted: true,
    });

    (findButton(tree, 'Go home')!.props.onPress as () => void)();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).toHaveBeenCalledWith('/(tabs)');

    (findButton(tree, 'Go back')!.props.onPress as () => void)();
    expect(retry).toHaveBeenCalledTimes(2);
    expect(routerMock.back).toHaveBeenCalledTimes(1);

    (findButton(tree, 'Report this problem')!.props.onPress as () => void)();
    expect(retry).toHaveBeenCalledTimes(3);
    expect(routerMock.push).toHaveBeenCalledWith(
      '/support/new?crash=abcdef0123456789abcdef0123456789&error=TypeError',
    );
  });

  it('queues safe navigation and calls retry for root/static crashes when navigation is unmounted', () => {
    routerMock.canGoBack.mockReturnValue(true);
    const retry = vi.fn();
    const error = new Error('Provider failure');
    const crashId = 'fedcba9876543210fedcba9876543210';

    const tree = ErrorFallbackView({
      error,
      retry,
      tokens: createTokens('dark'),
      illustrated: false,
      crashId,
      navigationMounted: false,
    });

    expect(findButton(tree, 'Go back')).toBeUndefined();
    expect(collectElements(tree).some((el) => el.type === 'Illustration')).toBe(false);

    (findButton(tree, 'Go home')!.props.onPress as () => void)();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).not.toHaveBeenCalled();
    expect(consumeRecoveryNavigation()).toEqual({ action: 'replace', href: '/(tabs)' });

    (findButton(tree, 'Report this problem')!.props.onPress as () => void)();
    expect(retry).toHaveBeenCalledTimes(2);
    expect(routerMock.push).not.toHaveBeenCalled();
    expect(consumeRecoveryNavigation()).toEqual({
      action: 'replace',
      href: '/support/new?crash=fedcba9876543210fedcba9876543210&error=Error',
    });
  });

  it('resets AppErrorBoundary state automatically when resetKey (pathname) changes', () => {
    const error = new Error('Route crashed');
    const initialState = {
      error,
      crashId: 'abcdef0123456789abcdef0123456789',
      resetKey: '/account/123',
    };

    expect(
      AppErrorBoundary.getDerivedStateFromProps(
        { children: null, resetKey: '/account/123', navigationMounted: true },
        initialState,
      ),
    ).toBeNull();

    expect(
      AppErrorBoundary.getDerivedStateFromProps(
        { children: null, resetKey: '/(tabs)', navigationMounted: true },
        initialState,
      ),
    ).toEqual({
      resetKey: '/(tabs)',
      error: null,
      crashId: null,
    });
  });

  it('keeps StaticErrorFallback free of ThemeProvider and Illustration', () => {
    const originalUseState = React.useState;
    vi.spyOn(React, 'useState').mockImplementationOnce(
      (init?: unknown) => [typeof init === 'function' ? init() : init, vi.fn()] as never,
    );
    const element = StaticErrorFallback({ error: new Error('Theme crash'), retry: vi.fn() });
    React.useState = originalUseState;

    expect(crashCaptureMock).toHaveBeenCalledTimes(1);
    expect(element.props.illustrated).toBe(false);
    expect(element.props.navigationMounted).toBe(false);
  });
});
