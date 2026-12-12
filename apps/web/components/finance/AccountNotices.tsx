'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthActions } from '@convex-dev/auth/react';
import { useConvexAuth, useQuery } from 'convex/react';
import { Megaphone, ShieldAlert, X } from 'lucide-react';
import { Button } from '@finapp/ui/web';
import { api } from '@convex/_generated/api';

/**
 * Replaces the app with a clean "account suspended" screen when the signed-in account is
 * banned or suspended (the server already refuses its data; see convex/admin/account.ts).
 */
export function AccountStatusGate({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const status = useQuery(api.admin.account.status, isAuthenticated ? {} : 'skip');
  const { signOut } = useAuthActions();
  const router = useRouter();
  if (!status || status.state === 'active') return <>{children}</>;
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeContent: 'center',
        padding: 24,
        maxWidth: 520,
        margin: '0 auto',
        textAlign: 'center',
      }}
    >
      <div role="alert" style={{ display: 'grid', gap: 14 }}>
        <ShieldAlert size={44} aria-hidden style={{ justifySelf: 'center' }} />
        <h1 style={{ margin: 0 }}>
          {status.state === 'banned' ? 'Account banned' : 'Account suspended'}
        </h1>
        <p style={{ margin: 0, color: 'var(--finapp-foreground-muted)' }}>
          {status.state === 'banned'
            ? 'This account can no longer use Finapp.'
            : `This account is suspended${
                status.expiresAt ? ` until ${new Date(status.expiresAt).toLocaleString()}` : ''
              }.`}
        </p>
        {status.reason ? (
          <p style={{ margin: 0 }}>
            <strong>Reason:</strong> {status.reason}
          </p>
        ) : null}
        <p style={{ margin: 0, color: 'var(--finapp-foreground-muted)' }}>
          If you think this is a mistake, reply to the email from the Finapp team or contact us from
          the website.
        </p>
        <div>
          <Button
            variant="outline"
            onPress={async () => {
              await signOut();
              router.replace('/sign-in');
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </main>
  );
}

/** System announcements from the Finapp team (dismissible per session). */
export function AnnouncementBanner() {
  const announcements = useQuery(api.admin.announcements.active, {});
  const [dismissed, setDismissed] = useState<string[]>([]);
  const visible = (announcements ?? []).filter((item) => !dismissed.includes(String(item.id)));
  if (!visible.length) return null;
  return (
    <div style={{ display: 'grid', gap: 8, padding: '8px 16px 0' }}>
      {visible.map((item) => (
        <div
          key={item.id}
          role={item.severity === 'critical' ? 'alert' : 'status'}
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            padding: '10px 14px',
            borderRadius: 14,
            border: `1px solid ${
              item.severity === 'critical'
                ? 'var(--finapp-destructive)'
                : item.severity === 'warning'
                  ? 'var(--finapp-warning)'
                  : 'var(--finapp-border-subtle)'
            }`,
            background:
              item.severity === 'critical'
                ? 'var(--finapp-destructive-soft)'
                : item.severity === 'warning'
                  ? 'var(--finapp-warning-soft)'
                  : 'var(--finapp-primary-soft)',
          }}
        >
          <Megaphone size={18} aria-hidden style={{ flex: 'none', marginTop: 2 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{item.title}</strong>
            <div style={{ whiteSpace: 'pre-wrap', color: 'var(--finapp-foreground-muted)' }}>
              {item.body}
            </div>
          </div>
          <button
            type="button"
            className="finapp-target"
            aria-label="Dismiss announcement"
            onClick={() => setDismissed((current) => [...current, String(item.id)])}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flex: 'none',
              minWidth: 'var(--finapp-target-min, 24px)',
              minHeight: 'var(--finapp-target-min, 24px)',
              background: 'none',
              border: 0,
              borderRadius: 6,
              color: 'inherit',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
