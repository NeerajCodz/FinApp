import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTokens } from '@finapp/ui/tokens';

const { shareExportBundleMock, toastMock, recordCounts } = vi.hoisted(() => ({
  shareExportBundleMock: vi.fn(),
  toastMock: {
    success: vi.fn(),
    error: vi.fn(),
  },
  recordCounts: {
    account: 4,
    transaction: 142,
    category: 18,
    group: 3,
    settlement: 9,
    budget: 6,
    goal: 4,
    goalContribution: 12,
    recurringRule: 5,
  } as Record<string, number>,
}));

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  View: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('View', props, children as React.ReactNode),
}));

vi.mock('expo-router', () => ({
  router: {
    canGoBack: vi.fn(() => false),
    back: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  },
}));

vi.mock('convex/react', () => ({
  useQuery: vi.fn(() => ({
    showActive: true,
    showLastSeen: true,
    discoverable: true,
    friendRequests: 'everyone',
  })),
  useMutation: vi.fn(() => vi.fn()),
}));

vi.mock('lucide-react-native', () => {
  const Icon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props);
  return {
    Clock3: Icon('Clock3'),
    Download: Icon('Download'),
    Eye: Icon('Eye'),
    HardDrive: Icon('HardDrive'),
    Search: Icon('Search'),
    ShieldCheck: Icon('ShieldCheck'),
    Trash2: Icon('Trash2'),
    TriangleAlert: Icon('TriangleAlert'),
    UserPlus: Icon('UserPlus'),
  };
});

vi.mock('@finapp/ui/native', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Button', props, children as React.ReactNode),
  Text: ({ children, ...props }: Record<string, unknown>) =>
    React.createElement('Text', props, children as React.ReactNode),
  useTheme: () => ({ tokens: createTokens('dark') }),
}));

vi.mock('@finapp/ui/finance', () => {
  const Pass =
    (name: string) =>
    ({ children, ...props }: Record<string, unknown>) =>
      React.createElement(name, props, children as React.ReactNode);
  return {
    SettingsChoice: Pass('SettingsChoice'),
    SettingsGroup: Pass('SettingsGroup'),
    SettingsHero: Pass('SettingsHero'),
    SettingsItem: Pass('SettingsItem'),
    SettingsLink: Pass('SettingsLink'),
    SettingsScreen: Pass('SettingsScreen'),
    SettingsSwitch: Pass('SettingsSwitch'),
    useSettingsToneColor: () => () => '#b8f228',
  };
});

vi.mock('@/lib/toast', () => ({ toast: toastMock }));
vi.mock('@/lib/export', () => ({ shareExportBundle: shareExportBundleMock }));
vi.mock('@/providers/LocalSyncProvider', () => ({
  useLocalSync: () => ({ userId: 'user-1', isConnected: true }),
}));
vi.mock('@/hooks/useLocalRecords', () => ({
  useLocalRecords: (_userId: string | null, entity: string) => ({
    data: Array.from({ length: recordCounts[entity] ?? 0 }, (_, index) => ({
      id: `${entity}-${index + 1}`,
    })),
    loading: false,
    error: null,
    retry: vi.fn(),
  }),
}));

import PrivacySettingsScreen from '../../apps/mobile/app/settings/privacy';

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

function renderWithHooks(Component: () => React.ReactElement) {
  const states: unknown[] = [];
  let cursor = 0;

  const useStateSpy = vi.spyOn(React, 'useState').mockImplementation(((initial: unknown) => {
    const slot = cursor++;
    if (!(slot in states)) {
      states[slot] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      states[slot] =
        typeof next === 'function' ? (next as (prev: unknown) => unknown)(states[slot]) : next;
    };
    return [states[slot], setState];
  }) as typeof React.useState);

  const useEffectSpy = vi.spyOn(React, 'useEffect').mockImplementation(() => undefined);

  const render = () => {
    cursor = 0;
    return Component();
  };

  return {
    render,
    cleanup: () => {
      useStateSpy.mockRestore();
      useEffectSpy.mockRestore();
    },
  };
}

describe('PrivacySettingsScreen export summary and share handoff', () => {
  beforeEach(() => {
    shareExportBundleMock.mockReset();
    toastMock.success.mockReset();
    toastMock.error.mockReset();
  });

  it('displays accurate counts for all nine tables and confirms share sheet handoff without unverified success toast', async () => {
    shareExportBundleMock.mockResolvedValue({
      uri: 'file:///Cache/finapp-exports/finapp-backup-2026-12-13.zip',
      filename: 'finapp-backup-2026-12-13.zip',
    });

    const harness = renderWithHooks(PrivacySettingsScreen);
    try {
      const initialTree = harness.render();
      const initialText = textContent(initialTree);
      expect(initialText).toContain('ZIP archive · 9 CSV files · Opens share sheet');
      expect(initialText).toContain('4 accounts');
      expect(initialText).toContain('142 transactions');
      expect(initialText).toContain('18 categories');
      expect(initialText).toContain('3 groups');
      expect(initialText).toContain('9 settlements');
      expect(initialText).toContain('6 budgets');
      expect(initialText).toContain('4 goals');
      expect(initialText).toContain('12 contributions');
      expect(initialText).toContain('5 recurring rules');

      const buttons = collectElements(initialTree).filter(
        (el) => typeof el.props.onPress === 'function',
      );
      const exportButton = buttons.find((el) => textContent(el).trim() === 'Export backup');
      expect(exportButton).toBeDefined();

      await (exportButton!.props.onPress as () => Promise<void>)();

      expect(shareExportBundleMock).toHaveBeenCalledTimes(1);
      const passedTables = shareExportBundleMock.mock.calls[0]?.[0] as Record<string, unknown[]>;
      expect(Object.keys(passedTables)).toEqual([
        'accounts',
        'transactions',
        'categories',
        'groups',
        'settlements',
        'budgets',
        'goals',
        'goal_contributions',
        'recurring_rules',
      ]);
      expect(toastMock.success).not.toHaveBeenCalled();

      const updatedText = textContent(harness.render());
      expect(updatedText).toContain('Opened share sheet for finapp-backup-2026-12-13.zip.');
    } finally {
      harness.cleanup();
    }
  });

  it('shows an error toast and inline retry control when sharing is unavailable or fails', async () => {
    shareExportBundleMock.mockRejectedValue(new Error('Sharing isn’t available on this device.'));

    const harness = renderWithHooks(PrivacySettingsScreen);
    try {
      const initialTree = harness.render();
      const exportButton = collectElements(initialTree).find(
        (el) =>
          typeof el.props.onPress === 'function' && textContent(el).trim() === 'Export backup',
      );
      expect(exportButton).toBeDefined();

      await (exportButton!.props.onPress as () => Promise<void>)();

      expect(toastMock.error).toHaveBeenCalledWith('Sharing isn’t available on this device.');
      const errorTree = harness.render();
      const errorText = textContent(errorTree);
      expect(errorText).toContain('Sharing isn’t available on this device.');
      const retryButton = collectElements(errorTree).find(
        (el) => typeof el.props.onPress === 'function' && textContent(el).trim() === 'Retry',
      );
      expect(retryButton).toBeDefined();
    } finally {
      harness.cleanup();
    }
  });
});
