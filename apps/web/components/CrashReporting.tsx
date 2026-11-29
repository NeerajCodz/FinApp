'use client';

import { useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { useConvex, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { CrashPayload } from '@convex/shared/crashReporter';
import { CrashBridge } from '@finapp/ui/crash/web';
import { crashReporter } from '@/lib/crash';

/** Sends queued crash reports to Convex and records navigation breadcrumbs. */
export function CrashReporting() {
  const convex = useConvex();
  const pathname = usePathname() ?? '';
  const backend = useQuery(api.system.info, {});
  const send = useCallback(
    (payload: CrashPayload) => convex.mutation(api.admin.crashes.report, payload),
    [convex],
  );
  return <CrashBridge reporter={crashReporter} send={send} route={pathname} backend={backend} />;
}
