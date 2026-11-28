import type { AppStateStatus } from 'react-native';
import { lockTimedOut, type LockTimeoutMinutes } from '@finapp/ui/finance';

/** Keep a background timer through intermediate states such as iOS's inactive resume state. */
export function shouldRelockAfterResume(
  previous: AppStateStatus,
  backgroundAt: number | null,
  now: number,
  timeoutMinutes: LockTimeoutMinutes,
): boolean {
  if (previous !== 'background' && backgroundAt === null) return false;
  const away = backgroundAt === null ? Number.POSITIVE_INFINITY : now - backgroundAt;
  return lockTimedOut(away, timeoutMinutes);
}
