'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ReportScreen, type ReportTargetType } from '@finapp/ui/support';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';

const TYPES: ReportTargetType[] = ['user', 'group', 'message', 'bug'];

function ReportForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useBrowserSync();
  const reasons = useQuery(api.support.reports.reasons, {});
  const create = useMutation(api.support.reports.create);
  const requested = params.get('type') as ReportTargetType | null;
  const username = params.get('username')?.replace(/^@+/, '') ?? '';
  const groupId = params.get('groupId') ?? '';
  const messageId = params.get('messageId') ?? '';
  const label = params.get('label') ?? (username ? `@${username}` : undefined);
  const preset =
    requested && TYPES.includes(requested) && (requested !== 'user' || username) ? requested : null;
  const [chosen, setChosen] = useState<ReportTargetType>(preset ?? 'user');
  const type = preset ?? chosen;

  if (!userId)
    return (
      <FinanceSignedOut
        section="REPORT"
        title="Help keep Finapp safe."
        description="Sign in to report a person, a group or a bug."
      />
    );
  return (
    <ReportScreen
      targetType={type}
      targetLabel={preset ? label : undefined}
      askUsername={!preset && type === 'user'}
      reasons={
        type === 'bug'
          ? reasons?.filter((reason) => reason.value === 'bug' || reason.value === 'other')
          : reasons?.filter((reason) => reason.value !== 'bug')
      }
      onBack={() => router.back()}
      onChangeType={preset ? undefined : setChosen}
      onDone={() => router.push('/profile/support')}
      onSubmit={(input) =>
        create({
          targetType: type,
          reason: input.reason,
          description: input.description,
          ...(type === 'user'
            ? { targetUsername: preset ? username : (input.username ?? '') }
            : {}),
          ...(type === 'group' && groupId ? { targetGroupId: groupId as Id<'groups'> } : {}),
          ...(type === 'message' && messageId ? { targetMessageId: messageId } : {}),
        })
      }
    />
  );
}

export default function ReportPage() {
  return (
    <Suspense fallback={null}>
      <ReportForm />
    </Suspense>
  );
}
