import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const counts: Record<string, number> = {
  account: 4,
  transaction: 142,
  category: 18,
  group: 3,
  settlement: 9,
  budget: 6,
  goal: 4,
  goalContribution: 12,
  recurringRule: 5,
};

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('convex/react', () => ({
  useQuery: () => ({
    showActive: true,
    showLastSeen: true,
    discoverable: true,
    friendRequests: 'everyone',
  }),
  useMutation: () => vi.fn(),
}));
vi.mock('@/lib/offline/BrowserSyncProvider', () => ({
  useBrowserSync: () => ({ userId: 'user-1', isConnected: true }),
}));
vi.mock('@/lib/offline/hooks', () => ({
  useLocalRecords: (entity: string) => ({
    records: Array.from({ length: counts[entity] ?? 0 }, (_, index) => ({
      id: `${entity}-${index + 1}`,
    })),
    loading: false,
    error: null,
  }),
}));

import PrivacySettingsPage from '../../apps/web/app/(finance)/settings/privacy/page';

describe('web privacy settings export summary', () => {
  it('renders counts across all nine finance tables and the ZIP archive subtitle', () => {
    const html = renderToStaticMarkup(React.createElement(PrivacySettingsPage));

    expect(html).toContain('Export your data');
    expect(html).toContain('ZIP archive · 9 CSV files · Downloads directly');
    expect(html).toContain('Export backup');
    expect(html).toContain('4</span> accounts');
    expect(html).toContain('142</span> transactions');
    expect(html).toContain('18</span> categories');
    expect(html).toContain('3</span> groups');
    expect(html).toContain('9</span> settlements');
    expect(html).toContain('6</span> budgets');
    expect(html).toContain('4</span> goals');
    expect(html).toContain('12</span> contributions');
    expect(html).toContain('5</span> recurring rules');
  });
});
