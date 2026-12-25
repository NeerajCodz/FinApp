import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTokens } from '@finapp/ui/tokens';

const { searchParamsRef, hookState } = vi.hoisted(() => ({
  searchParamsRef: { current: {} as { invitations?: string | string[] } },
  hookState: {
    states: [] as unknown[],
    effects: [] as Array<() => void>,
    cursor: 0,
  },
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const slot = hookState.cursor++;
      if (!(slot in hookState.states)) {
        hookState.states[slot] =
          typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setState = (next: unknown) => {
        hookState.states[slot] =
          typeof next === 'function'
            ? (next as (prev: unknown) => unknown)(hookState.states[slot])
            : next;
      };
      return [hookState.states[slot], setState];
    },
    useEffect: (effect: () => void) => {
      hookState.effects.push(effect);
    },
    useMemo: <T,>(factory: () => T) => factory(),
    useRef: <T,>(initial: T) => ({ current: initial }),
  };
});

vi.mock('react-native', () => ({
  ScrollView: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('ScrollView', props, children as React.ReactNode),
  TextInput: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('TextInput', props, children as React.ReactNode),
  View: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('View', props, children as React.ReactNode),
}));

vi.mock('expo-router', () => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
  },
  useLocalSearchParams: () => searchParamsRef.current,
}));

vi.mock('convex/react', () => ({
  useQuery: vi.fn(() => undefined),
  useMutation: vi.fn(() => vi.fn()),
}));

vi.mock('lucide-react-native', () => {
  const Icon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    ArrowRight: Icon('ArrowRight'),
    Bell: Icon('Bell'),
    MessageCircle: Icon('MessageCircle'),
    Search: Icon('Search'),
    UserPlus: Icon('UserPlus'),
    UsersRound: Icon('UsersRound'),
  };
});

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock('@finapp/ui/native', () => {
  const Pass =
    (name: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(name, props, children as React.ReactNode);
  return {
    Button: Pass('Button'),
    NativeSelect: Pass('NativeSelect'),
    Pressable: Pass('Pressable'),
    Text: Pass('Text'),
    Typography: Pass('Typography'),
    useTheme: () => ({ tokens: createTokens('dark') }),
  };
});

vi.mock('@finapp/ui/finance', () => {
  const Pass =
    (name: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(name, props, children as React.ReactNode);
  return {
    FinanceEmptyState: Pass('FinanceEmptyState'),
    OfflineStateNotice: Pass('OfflineStateNotice'),
    SocialPersonRow: Pass('SocialPersonRow'),
    SocialSection: Pass('SocialSection'),
    SocialStat: Pass('SocialStat'),
    resolveOnlineQueryState: () => 'empty',
  };
});

vi.mock('@/components/social/RequestsSheet', () => ({
  RequestsSheet: (props: Record<string, unknown>) => React.createElement('RequestsSheet', props),
}));

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/providers/LocalSyncProvider', () => ({
  useLocalSync: () => ({ userId: 'user-1', isConnected: true, retryNow: vi.fn() }),
}));

import PeopleScreen from '../../apps/mobile/app/(tabs)/people';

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

function resetHooks() {
  hookState.states.length = 0;
  hookState.effects.length = 0;
  hookState.cursor = 0;
}

function renderPeopleScreen(): React.ReactElement {
  hookState.cursor = 0;
  hookState.effects.length = 0;
  const tree = PeopleScreen();
  for (const run of hookState.effects) run();
  return tree;
}

function findRequestsSheet(tree: React.ReactElement): ElementLike {
  const sheet = collectElements(tree).find(
    (element) =>
      typeof element.type === 'function' &&
      (element.type as { name?: string }).name === 'RequestsSheet',
  );
  if (!sheet) throw new Error('RequestsSheet not found in PeopleScreen tree');
  return sheet;
}

describe('PeopleScreen invitations query parameter', () => {
  beforeEach(() => {
    searchParamsRef.current = {};
    resetHooks();
  });

  it('opens RequestsSheet when navigated with invitations=1', () => {
    searchParamsRef.current = { invitations: '1' };
    const sheet = findRequestsSheet(renderPeopleScreen());
    expect(sheet.props.visible).toBe(true);
  });

  it('keeps RequestsSheet closed when absent and opens it when invitations=1 arrives later', () => {
    searchParamsRef.current = {};
    expect(findRequestsSheet(renderPeopleScreen()).props.visible).toBe(false);
    searchParamsRef.current = { invitations: '1' };
    renderPeopleScreen();
    expect(findRequestsSheet(renderPeopleScreen()).props.visible).toBe(true);
  });
});
