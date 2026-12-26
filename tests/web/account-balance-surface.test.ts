import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import {
  AccountsIndexView,
  AccountDetailView,
} from '../../packages/ui/src/finance/web/AccountsExperience';
import {
  aggregateLocalAccountBalances,
  projectAccountBalance,
} from '../../packages/ui/src/finance/accountBalances';
import { HomeMetrics } from '../../packages/ui/src/home/web/HomeMetrics';
import { ThemeProvider } from '../../packages/ui/src/web/ThemeProvider';
import { buildHomeDashboard } from '../../packages/ui/src/home/model';

const now = Date.UTC(2026, 11, 26);
const noop = () => {};
const confirm = () => Promise.resolve(true);

function ledger(pending: boolean) {
  const currency = 'INR';
  const source = [
    {
      id: 'cash',
      name: 'Cash',
      type: 'cash',
      currency,
      isIncludedInTotal: true,
      balanceMinor: pending ? 100_000n : 90_000n,
      balanceStatus: pending ? 'pending_sync' : 'ready',
    },
    {
      id: 'hidden',
      name: 'Hidden',
      type: 'bank',
      currency,
      isIncludedInTotal: false,
      balanceMinor: pending ? 30_000n : 25_000n,
      balanceStatus: pending ? 'pending_sync' : 'ready',
    },
  ];
  const transactions = [
    {
      id: 'expense',
      type: 'expense',
      accountId: 'cash',
      occurredAt: now,
      status: 'posted',
      amountMinor: 10_000n,
      currency,
    },
  ];
  const data = buildHomeDashboard({
    now,
    startAt: now - 1,
    endAt: now + 1,
    currency,
    transactions,
    accounts: source,
    categories: [],
    groups: [],
    groupMembers: [],
    recurringRules: [],
    goals: [],
    goalContributions: [],
  });
  const accounts = source.map((account) => ({
    ...account,
    balanceMinor: projectAccountBalance(account, new Map()),
  }));
  const views = [
    createElement(HomeMetrics, { data, currency }),
    createElement(AccountsIndexView, {
      accounts,
      totals: aggregateLocalAccountBalances(accounts),
      loading: false,
      onRetry: noop,
      onAddAccount: noop,
      onOpenAccount: noop,
    }),
    createElement(AccountDetailView, {
      account: accounts[1]!,
      activity: [],
      flowActivity: [],
      isBusy: false,
      onEdit: noop,
      onRename: confirm,
      onArchive: confirm,
      onSetIcon: noop,
      onSetColor: noop,
      onAddTransaction: noop,
      onOpenTransaction: noop,
    }),
  ];
  return views
    .map(
      (view, index) =>
        `<section data-surface="${index}">${renderToStaticMarkup(
          createElement(ThemeProvider, { children: view, forcedMode: 'dark' }),
        )}</section>`,
    )
    .join('');
}

it.skipIf(process.env.FINAPP_WIDGET_BROWSER !== '1')(
  'renders pending and settled balances across Home, Accounts, and an excluded account detail',
  async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent(ledger(true));
      const home = page.locator('[data-surface="0"]');
      const accounts = page.locator('[data-surface="1"]');
      const detail = page.locator('[data-surface="2"]');
      await home.getByText('Balance updating', { exact: true }).waitFor();
      await accounts.getByRole('link', { name: /Hidden.*Balance updating/ }).waitFor();
      await detail.getByText('Balance updating', { exact: true }).waitFor();
      expect(await page.getByText(/₹1,000|₹300/).count()).toBe(0);

      await page.setContent(ledger(false));
      await home.getByText('₹900', { exact: true }).waitFor();
      await accounts.getByRole('link', { name: /Hidden.*₹250/ }).waitFor();
      await detail.getByText('₹250', { exact: true }).waitFor();
      expect(await page.getByText('Balance updating').count()).toBe(0);
    } finally {
      await browser.close();
    }
  },
  15_000,
);
