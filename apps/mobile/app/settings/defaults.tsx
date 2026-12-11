import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { ArrowDownRight, ArrowUpRight, Ban, SlidersHorizontal, Wallet } from 'lucide-react-native';
import { useTheme } from '@finapp/ui/native';
import {
  EntityIcon,
  PickerSheet,
  SettingsGroup,
  SettingsHero,
  SettingsLink,
  SettingsScreen,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import type { LocalRecord } from '@/local/repository';
import { commitLocalWrite } from '@/local/commands';
import { displayAccountName } from '@/lib/ledger';
import { toast } from '@/lib/toast';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type ProfileRecord = LocalRecord & {
  defaultAccountId?: string | null;
  defaultExpenseCategoryId?: string | null;
  defaultIncomeCategoryId?: string | null;
};
type AccountRecord = LocalRecord & { name: string; currency: string; archivedAt?: number };
type CategoryRecord = LocalRecord & {
  name: string;
  icon?: string;
  kind?: string;
  archivedAt?: number;
};
type Target = 'account' | 'expense' | 'income';

const NONE = '__none__';
const recordId = (record: LocalRecord) => String(record.id ?? record._id ?? record.cloudId ?? '');
const aliases = (record: LocalRecord) =>
  [record.id, record._id, record.cloudId].filter(Boolean).map(String);
const synced = (record: LocalRecord) => Boolean(record.cloudId || record._id);

/** What new transactions start with: account and category per type. */
export default function DefaultsSettingsScreen() {
  const { tokens } = useTheme();
  const tone = useSettingsToneColor();
  const { userId } = useLocalSync();
  const profile = useLocalRecords<ProfileRecord>(userId, 'profile').data?.[0];
  const accounts = (useLocalRecords<AccountRecord>(userId, 'account').data ?? []).filter(
    (item) => item.archivedAt === undefined,
  );
  const categories = (useLocalRecords<CategoryRecord>(userId, 'category').data ?? []).filter(
    (item) => item.archivedAt === undefined,
  );
  const [picker, setPicker] = useState<Target | null>(null);
  const [pending, setPending] = useState(false);

  const find = <T extends LocalRecord>(list: T[], id?: string | null) =>
    id ? list.find((item) => aliases(item).includes(String(id))) : undefined;
  const account = find(accounts, profile?.defaultAccountId);
  const expense = find(categories, profile?.defaultExpenseCategoryId);
  const income = find(categories, profile?.defaultIncomeCategoryId);
  const forKind = (kind: 'expense' | 'income') =>
    categories.filter((item) => !item.kind || item.kind === kind);

  async function choose(target: Target, picked: string) {
    if (!userId || pending) return;
    const id = picked === NONE ? null : picked;
    const currentProfile = profile ?? { id: userId };
    setPending(true);
    try {
      if (target === 'account') {
        const record = id ? find(accounts, id) : undefined;
        await commitLocalWrite(
          userId,
          'profile',
          'user.defaultAccount',
          { ...currentProfile, defaultAccountId: id },
          { accountId: id },
          { dependencies: id && record && !synced(record) ? [`account:${id}`] : [] },
        );
      } else {
        const record = id ? find(categories, id) : undefined;
        const field = target === 'expense' ? 'defaultExpenseCategoryId' : 'defaultIncomeCategoryId';
        await commitLocalWrite(
          userId,
          'profile',
          'user.defaultCategory',
          { ...currentProfile, [field]: id },
          { transactionType: target, categoryId: id },
          { dependencies: id && record && !synced(record) ? [`category:${id}`] : [] },
        );
      }
      toast.success('Default saved');
    } catch (cause) {
      toast.error(describeSyncError(cause, 'Couldn’t save this default'));
    } finally {
      setPending(false);
    }
  }

  const none = {
    id: NONE,
    label: 'None',
    icon: (
      <View style={{ width: 28, alignItems: 'center' }}>
        <Ban size={20} color={tokens.foregroundMuted} />
      </View>
    ),
  };
  const categoryOptions = (kind: 'expense' | 'income') => [
    none,
    ...forKind(kind).map((item) => ({
      id: recordId(item),
      label: item.name,
      icon: (
        <View style={{ width: 28, alignItems: 'center' }}>
          <EntityIcon value={item.icon ?? 'lucide:Tag'} size={20} color={tokens.foreground} />
        </View>
      ),
    })),
  ];
  const options =
    picker === 'account'
      ? [
          none,
          ...accounts.map((item) => ({
            id: recordId(item),
            label: displayAccountName(item.name),
            hint: item.currency,
            icon: <Wallet size={20} color={tokens.foregroundMuted} />,
          })),
        ]
      : picker
        ? categoryOptions(picker)
        : [];
  const selected =
    picker === 'account' ? account : picker === 'expense' ? expense : picker ? income : undefined;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));

  return (
    <SettingsScreen title="Defaults" subtitle="What new transactions start with" onBack={back}>
      <SettingsHero
        icon={<SlidersHorizontal size={22} color={tone('primary')} />}
        title="Transaction defaults"
        description="Picked automatically when you add a transaction. You can still change them on each one."
      />
      <SettingsGroup title="New transactions">
        <SettingsLink
          icon={<Wallet size={19} color={tone('primary')} />}
          tone="primary"
          title="Account"
          description={account ? displayAccountName(account.name) : 'None'}
          onPress={pending ? undefined : () => setPicker('account')}
        />
        <SettingsLink
          icon={<ArrowDownRight size={19} color={tone('danger')} />}
          tone="danger"
          title="Expense category"
          description={expense?.name ?? 'None'}
          onPress={pending ? undefined : () => setPicker('expense')}
        />
        <SettingsLink
          icon={<ArrowUpRight size={19} color={tone('positive')} />}
          tone="positive"
          title="Income category"
          description={income?.name ?? 'None'}
          onPress={pending ? undefined : () => setPicker('income')}
        />
      </SettingsGroup>
      <PickerSheet
        visible={picker !== null}
        title={
          picker === 'account'
            ? 'Default account'
            : picker === 'expense'
              ? 'Default expense category'
              : 'Default income category'
        }
        selectedId={selected ? recordId(selected) : NONE}
        options={options}
        onSelect={(id) => {
          const target = picker;
          setPicker(null);
          if (target) void choose(target, id);
        }}
        onClose={() => setPicker(null)}
      />
    </SettingsScreen>
  );
}
