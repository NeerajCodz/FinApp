'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import {
  RecurringIndexView,
  type RecurringCreateValues,
  type RecurringRuleView,
} from '@finapp/ui/finance';
import { parseMinor } from '@convex/shared/money';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { commitLocalWrite, type LocalRecord } from '@/lib/offline/repository';
import { deliverDueReminders } from '@/lib/browser/recurring-reminders';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Account = LocalRecord & {
  name?: string;
  currency?: string;
  archivedAt?: number;
  cloudId?: string;
};
type Category = LocalRecord & {
  name?: string;
  icon?: string;
  kind?: 'expense' | 'income';
  archivedAt?: number;
  cloudId?: string;
};
type Rule = LocalRecord &
  RecurringRuleView & {
    frequency?: 'daily' | 'weekly' | 'monthly' | 'yearly';
    template?: {
      type?: string;
      amountMinor?: bigint | number | string;
      currency?: string;
      accountId?: string;
      categoryId?: string;
      note?: string;
    };
  };
function recordId(record: LocalRecord) {
  return String(record.id ?? record._id ?? '');
}

export default function RecurringScreen() {
  const { userId, isConnected } = useBrowserSync();
  const router = useRouter();
  const rulesState = useLocalRecords<Rule>('recurringRule');
  const accountsState = useLocalRecords<Account>('account');
  const categoriesState = useLocalRecords<Category>('category');
  const sentReminders = React.useRef(new Set<string>());
  const [notificationsAllowed, setNotificationsAllowed] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  // Rules in Trash are hidden here (restore them from Trash).
  const rules = rulesState.records.filter((rule) => rule.archivedAt === undefined);
  const accounts = accountsState.records;
  const categories = categoriesState.records.filter((cat) => cat.archivedAt === undefined);
  const dueRules = React.useMemo(
    () =>
      rules.filter(
        (rule) =>
          rule.enabled &&
          Number(rule.nextOccurrence ?? 0) > 0 &&
          Number(rule.nextOccurrence ?? 0) <= now,
      ),
    [now, rules],
  );

  React.useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  React.useEffect(() => {
    const update = () =>
      setNotificationsAllowed('Notification' in window && Notification.permission === 'granted');
    update();
    window.addEventListener('focus', update);
    return () => window.removeEventListener('focus', update);
  }, []);
  React.useEffect(() => {
    if (
      !userId ||
      rulesState.loading ||
      !dueRules.length ||
      !notificationsAllowed ||
      document.visibilityState !== 'visible'
    )
      return;
    deliverDueReminders(
      userId,
      dueRules,
      now,
      window.localStorage,
      (rule) => {
        const id = String(rule.id ?? rule._id ?? '');
        const occurrence = Number(rule.nextOccurrence ?? 0);
        new Notification(rule.name ? `Reminder: ${rule.name}` : 'Recurring reminder due', {
          body: 'Finapp is open. Review the reminder and decide whether to record it.',
          tag: `finapp-recurring:${id}:${occurrence}`,
        });
      },
      sentReminders.current,
    );
  }, [dueRules, notificationsAllowed, now, rulesState.loading, userId]);

  async function create(values: RecurringCreateValues): Promise<boolean> {
    if (!userId || pending) return false;
    const account = accounts.find(
      (item) => recordId(item) === values.accountId && item.archivedAt === undefined,
    );
    if (!account) {
      setActionError('Choose an active account.');
      return false;
    }
    setPending(true);
    setActionError(null);
    try {
      const currency = account.currency ?? 'INR';
      const amountMinor = parseMinor(values.amount, currency);
      if (amountMinor <= 0n) throw new Error('Enter an amount greater than zero.');
      const createdAt = Date.now();
      const dueAt = Number(values.nextOccurrence);
      if (!Number.isFinite(dueAt) || dueAt <= createdAt) {
        throw new Error('Choose a future first due date.');
      }
      const accountId = recordId(account);
      const selectedCategory = values.categoryId
        ? categories.find((item) => recordId(item) === values.categoryId)
        : undefined;
      if (values.categoryId && !selectedCategory) {
        throw new Error('Choose an active category.');
      }
      const categoryId = selectedCategory ? recordId(selectedCategory) : undefined;
      const trimmedName = values.name.trim();
      const trimmedNote = values.note?.trim() || undefined;
      const record: LocalRecord = {
        ownerId: userId,
        name: trimmedName,
        template: {
          type: values.type,
          title: trimmedName,
          amountMinor,
          accountId,
          currency,
          ...(categoryId ? { categoryId } : {}),
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
        frequency: values.frequency,
        interval: 1,
        nextOccurrence: dueAt,
        autoCreate: false,
        reminderSettings: { enabled: true },
        enabled: true,
        createdAt,
        updatedAt: createdAt,
      };
      const dependencies: string[] = [];
      if (!(account.cloudId || account._id)) dependencies.push(`account:${accountId}`);
      if (selectedCategory && !(selectedCategory.cloudId || selectedCategory._id)) {
        dependencies.push(`category:${categoryId}`);
      }
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.create',
        record,
        {
          name: trimmedName,
          type: values.type,
          amountMinor,
          currency,
          accountId,
          ...(categoryId ? { categoryId } : {}),
          ...(trimmedNote ? { note: trimmedNote } : {}),
          frequency: values.frequency,
          nextOccurrence: dueAt,
        },
        { dependencies },
      );
      return true;
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not save this reminder.'));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function toggle(rule: RecurringRuleView) {
    if (!userId || pending) return;
    const local = rules.find((item) => recordId(item) === rule.id);
    if (!local) {
      setActionError('This schedule is no longer available.');
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      await commitLocalWrite(
        userId,
        'recurringRule',
        'recurring.setEnabled',
        { ...local, enabled: !local.enabled },
        { ruleId: rule.id, enabled: !local.enabled },
        {
          recordId: rule.id,
          dependencies: local.cloudId || local._id ? [] : [`recurringRule:${rule.id}`],
        },
      );
    } catch (cause) {
      setActionError(describeSyncError(cause, 'Could not update this reminder.'));
    } finally {
      setPending(false);
    }
  }

  if (!userId)
    return (
      <div className="finance-page finance-page--medium">
        <section className="finance-welcome">
          <p className="finance-kicker">REPEAT, WITHOUT AUTOPILOT</p>
          <h1>Recurring</h1>
          <p>Sign in to manage reminder rules stored in this browser.</p>
          <a className="finance-primary-link" href="/sign-in">
            Sign in
          </a>
        </section>
      </div>
    );
  const loadError = rulesState.error || accountsState.error || categoriesState.error;
  return (
    <div className="finance-page finance-page--medium">
      <RecurringIndexView
        rules={rules.map((rule) => ({ ...rule, id: recordId(rule) }))}
        accounts={accounts.map((account) => ({ ...account, id: recordId(account) }))}
        categories={categories.map((category) => ({ ...category, id: recordId(category) }))}
        loading={rulesState.loading || accountsState.loading || categoriesState.loading}
        error={loadError ? 'Unable to load schedules.' : undefined}
        onRetry={() => window.location.reload()}
        connected={isConnected}
        pending={pending}
        actionError={actionError}
        onOpen={(id) => router.push(`/recurring/${encodeURIComponent(id)}`)}
        onAddAccount={() => router.push('/accounts/new')}
        onToggle={(rule) => void toggle(rule)}
        onCreate={create}
      />
    </div>
  );
}
