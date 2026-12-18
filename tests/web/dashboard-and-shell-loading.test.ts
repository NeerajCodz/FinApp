import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@finapp/ui/web';

(globalThis as { React?: typeof React }).React = React;

const {
  usePathname,
  useRouter,
  useConvexAuth,
  useBrowserSync,
  useLocalRecords,
  useWebTransactionRange,
} = vi.hoisted(() => ({
  usePathname: vi.fn(() => '/dashboard'),
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn() })),
  useConvexAuth: vi.fn(() => ({ isAuthenticated: true, isLoading: false })),
  useBrowserSync: vi.fn(),
  useLocalRecords: vi.fn(),
  useWebTransactionRange: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname,
  useRouter,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement('a', { href, ...props }, children),
}));

vi.mock('convex/react', () => ({
  useConvexAuth,
  useQuery: vi.fn(() => undefined),
  useMutation: vi.fn(() => vi.fn()),
}));

vi.mock('../../apps/web/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync,
}));

vi.mock('../../apps/web/lib/offline/hooks', () => ({
  useLocalRecords,
  useWebTransactionRange,
}));

vi.mock('../../apps/web/lib/notifications', () => ({
  useUnreadNotificationCount: () => 0,
  useUnreadChatCount: () => ({ count: 0, capped: false }),
}));

vi.mock('../../apps/web/lib/security/useSessionLabel', () => ({
  useSessionLabel: () => undefined,
}));

vi.mock('../../apps/web/components/finance/FinaiLauncher', () => ({
  FinaiLauncher: () => null,
}));

vi.mock('../../apps/web/components/finance/UpdateBanner', () => ({
  UpdateBanner: () => null,
}));

vi.mock('../../apps/web/components/finance/NotificationToasts', () => ({
  NotificationToasts: () => null,
}));

vi.mock('../../apps/web/components/finance/HeaderStatusActions', () => ({
  HeaderStatusActions: () => null,
}));

vi.mock('../../apps/web/components/finance/dashboard/SpendingPeriodSheet', () => ({
  SpendingPeriodSheet: () => null,
}));

import {
  FinanceShell,
  shouldRedirectToSignIn,
} from '../../apps/web/components/finance/FinanceShell';
import DashboardPage from '../../apps/web/app/(finance)/dashboard/screen';

function renderWithTheme(element: React.ReactElement) {
  return renderToStaticMarkup(React.createElement(ThemeProvider, null, element));
}

function defaultRangeState(overrides: Partial<ReturnType<typeof useWebTransactionRange>> = {}) {
  return {
    loading: false,
    refreshing: false,
    covered: true,
    offlineTruncated: false,
    error: null,
    retry: vi.fn(),
    ...overrides,
  };
}

describe('FinanceShell startup rendering', () => {
  it('renders FinanceWorkspace chrome with ShellSkeleton instead of null while identity starts up', () => {
    useBrowserSync.mockReturnValue({
      userId: null,
      identityReady: false,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockReturnValue({
      records: [],
      loading: false,
      error: null,
      retry: vi.fn(),
    });

    const markup = renderWithTheme(
      React.createElement(
        FinanceShell,
        null,
        React.createElement('div', null, 'Protected route content'),
      ),
    );
    expect(markup).not.toBe('');
    expect(markup).toContain('aria-label="Main navigation"');
    expect(markup).toContain('id="main"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-label="Loading workspace"');
    expect(markup).not.toContain('Protected route content');
  });

  it('preserves sign-in redirect for signed-out sessions when identity is ready', () => {
    expect(
      shouldRedirectToSignIn({
        identityReady: true,
        userId: null,
        authLoading: false,
        isAuthenticated: false,
      }),
    ).toBe(true);
    expect(
      shouldRedirectToSignIn({
        identityReady: false,
        userId: null,
        authLoading: false,
        isAuthenticated: false,
      }),
    ).toBe(false);
    expect(
      shouldRedirectToSignIn({
        identityReady: true,
        userId: null,
        authLoading: false,
        isAuthenticated: true,
      }),
    ).toBe(false);
    expect(
      shouldRedirectToSignIn({
        identityReady: true,
        userId: 'user-1',
        authLoading: false,
        isAuthenticated: true,
      }),
    ).toBe(false);

    useConvexAuth.mockReturnValue({ isAuthenticated: false, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: null,
      identityReady: true,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockReturnValue({
      records: [],
      loading: false,
      error: null,
      retry: vi.fn(),
    });

    const markup = renderWithTheme(
      React.createElement(FinanceShell, null, React.createElement('div', null, 'Child')),
    );
    expect(markup).toContain('aria-label="Loading workspace"');
    expect(markup).not.toContain('Child');
  });

  it('renders route children once identityReady and userId are available', () => {
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      identityReady: true,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockReturnValue({
      records: [],
      loading: false,
      error: null,
      retry: vi.fn(),
    });

    const markup = renderWithTheme(
      React.createElement(
        FinanceShell,
        null,
        React.createElement('div', null, 'Protected route content'),
      ),
    );
    expect(markup).toContain('Protected route content');
    expect(markup).not.toContain('aria-label="Loading workspace"');
  });
});

describe('DashboardPage loading, error, and range hydration states', () => {
  it('renders DashboardSkeleton while local IndexedDB reads are loading and never flashes zero balances', () => {
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      identityReady: true,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockImplementation((entity: string) => ({
      records: [],
      loading: entity === 'account' || entity === 'transaction',
      error: null,
      retry: vi.fn(),
    }));
    useWebTransactionRange.mockReturnValue(defaultRangeState());

    const markup = renderWithTheme(React.createElement(DashboardPage));
    expect(markup).toContain('aria-label="Loading dashboard"');
    expect(markup).toContain('Total balance');
    expect(markup).not.toContain('₹0.00');
    expect(markup).not.toContain('$0.00');
  });

  it('renders an inline error banner with retry when any local IndexedDB read fails', () => {
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      identityReady: true,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockImplementation((entity: string) => ({
      records: [],
      loading: false,
      error: entity === 'transaction' ? 'IndexedDB read failed' : null,
      retry: vi.fn(),
    }));
    useWebTransactionRange.mockReturnValue(defaultRangeState());

    const markup = renderWithTheme(React.createElement(DashboardPage));
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('Some local finance data could not be loaded');
    expect(markup).toContain('IndexedDB read failed');
    expect(markup).toContain('Retry');
  });

  it('renders an inline range-sync indicator while hydrating an older custom date online', () => {
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      identityReady: true,
      isConnected: true,
      syncWindow: 30,
    });
    useLocalRecords.mockReturnValue({
      records: [],
      loading: false,
      error: null,
      retry: vi.fn(),
    });
    useWebTransactionRange.mockReturnValue(defaultRangeState({ refreshing: true, covered: false }));

    const markup = renderWithTheme(React.createElement(DashboardPage));
    expect(markup).toContain('finance-home-status-strip');
    expect(markup).toContain('Syncing transactions for');
  });

  it('renders an offline truncation notice with retry when viewing an older date while offline', () => {
    useConvexAuth.mockReturnValue({ isAuthenticated: true, isLoading: false });
    useBrowserSync.mockReturnValue({
      userId: 'user-1',
      identityReady: true,
      isConnected: false,
      syncWindow: 30,
    });
    useLocalRecords.mockReturnValue({
      records: [],
      loading: false,
      error: null,
      retry: vi.fn(),
    });
    useWebTransactionRange.mockReturnValue(
      defaultRangeState({ offlineTruncated: true, covered: false }),
    );

    const markup = renderWithTheme(React.createElement(DashboardPage));
    expect(markup).toContain('Showing cached transactions');
    expect(markup).toContain('30-day cache');
    expect(markup).toContain('Retry');
  });
});
