'use client';

import Link from 'next/link';
import { useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { Bug } from 'lucide-react';
import { Button } from '@finapp/ui/web';
import { api } from '@convex/_generated/api';
import { useCan } from '@/lib/admin';
import { errorText, timeAgo } from '@/lib/format';

const LABEL = {
  new: 'New crash',
  spike: 'Crash spike',
  regression: 'Regression',
  skew: 'Version skew',
} as const;

/** In-console alert banner for new crash groups, spikes, regressions and version skew. */
export function CrashAlertBanner() {
  const can = useCan();
  const visible = can('VIEW_CRASHES');
  const alerts = useQuery(api.admin.crashes.alerts, visible ? {} : 'skip');
  const acknowledge = useMutation(api.admin.crashes.acknowledgeAlerts);
  if (!visible || !alerts?.length) return null;
  const urgent = alerts.some((alert) => alert.kind !== 'new');
  return (
    <div className="admin-banner" data-tone={urgent ? 'bad' : undefined} role="status">
      <Bug size={20} aria-hidden />
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong>
          {alerts.length} crash alert{alerts.length === 1 ? '' : 's'}
        </strong>
        <ul style={{ margin: '4px 0 0', paddingLeft: 18, display: 'grid', gap: 2 }}>
          {alerts.slice(0, 4).map((alert) => (
            <li key={alert.id}>
              <strong>{LABEL[alert.kind]}</strong>{' '}
              {alert.groupId ? (
                <Link href={`/crashes/${alert.groupId}`}>{alert.detail}</Link>
              ) : (
                alert.detail
              )}{' '}
              <span className="admin-muted">{timeAgo(alert.createdAt)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="admin-actions">
        <Link href="/crashes">
          <Button size="sm" variant="outline">
            Open crashes
          </Button>
        </Link>
        {can('MANAGE_CRASHES') ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={async () => {
              try {
                await acknowledge({ alertIds: alerts.map((alert) => alert.id) });
              } catch (cause) {
                toast.error(errorText(cause));
              }
            }}
          >
            Dismiss
          </Button>
        ) : null}
      </div>
    </div>
  );
}
