import type { ReactNode } from 'react';
import { BrowserLockGate } from '@/components/finance/BrowserLockGate';
import { FinanceShell } from '@/components/finance/FinanceShell';
import { AccountStatusGate, AnnouncementBanner } from '@/components/finance/AccountNotices';

export default function FinanceLayout({ children }: { children: ReactNode }) {
  return (
    <BrowserLockGate>
      <AccountStatusGate>
        <FinanceShell>
          <AnnouncementBanner />
          {children}
        </FinanceShell>
      </AccountStatusGate>
    </BrowserLockGate>
  );
}
