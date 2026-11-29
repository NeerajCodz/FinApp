'use client';

import { useEffect, useState } from 'react';
import { crashReporter } from '@/lib/crash';
import { primaryButton } from './RouteStatus';

const secondaryButton: React.CSSProperties = {
  ...primaryButton,
  background: 'transparent',
  color: 'var(--finapp-foreground, #fff)',
  border: '1px solid var(--finapp-border, #333)',
};

/**
 * Reports the error once (diagnostics only) and offers "Report this problem", which opens a
 * support ticket linked to the crash report.
 */
export function CrashActions({
  error,
  retryLabel,
  onRetry,
}: {
  error: Error;
  retryLabel: string;
  onRetry: () => void;
}) {
  const [crashId, setCrashId] = useState<string | null>(null);
  useEffect(() => {
    setCrashId(crashReporter.capture(error, { kind: 'render' }));
  }, [error]);
  const reportHref = `/profile/support/new?${new URLSearchParams({
    ...(crashId ? { crash: crashId } : {}),
    error: error.name || 'Error',
  }).toString()}`;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
      <button type="button" style={primaryButton} onClick={onRetry}>
        {retryLabel}
      </button>
      <button
        type="button"
        style={secondaryButton}
        onClick={() => window.location.assign(reportHref)}
      >
        Report this problem
      </button>
    </div>
  );
}
