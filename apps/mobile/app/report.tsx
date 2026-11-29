import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ReportScreen, type ReportTargetType } from '@finapp/ui/support';

const TYPES: ReportTargetType[] = ['user', 'group', 'message', 'bug'];
const back = () => (router.canGoBack() ? router.back() : router.navigate('/support' as never));

export default function ReportRoute() {
  const params = useLocalSearchParams<{
    type?: string;
    username?: string;
    groupId?: string;
    messageId?: string;
    label?: string;
  }>();
  const reasons = useQuery(api.support.reports.reasons, {});
  const create = useMutation(api.support.reports.create);
  const requested = (params.type ?? null) as ReportTargetType | null;
  const username = String(params.username ?? '').replace(/^@+/, '');
  const preset =
    requested && TYPES.includes(requested) && (requested !== 'user' || username) ? requested : null;
  const [chosen, setChosen] = useState<ReportTargetType>(preset ?? 'user');
  const type = preset ?? chosen;
  const label = params.label ?? (username ? `@${username}` : undefined);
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
      onBack={back}
      onChangeType={preset ? undefined : setChosen}
      onDone={back}
      onSubmit={(input) =>
        create({
          targetType: type,
          reason: input.reason,
          description: input.description,
          ...(type === 'user'
            ? { targetUsername: preset ? username : (input.username ?? '') }
            : {}),
          ...(type === 'group' && params.groupId
            ? { targetGroupId: params.groupId as Id<'groups'> }
            : {}),
          ...(type === 'message' && params.messageId ? { targetMessageId: params.messageId } : {}),
        })
      }
    />
  );
}
