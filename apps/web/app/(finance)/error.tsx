'use client';

import { useEffect } from 'react';
import { RouteStatus } from '@/components/feedback/RouteStatus';
import { CrashActions } from '@/components/feedback/CrashActions';

export default function RouteError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <RouteStatus
      contained
      title="Something went wrong here."
      description="Your saved financial data is safe. Try again, or head back to your dashboard."
      detail={error.digest}
      action={<CrashActions error={error} retryLabel="Try again" onRetry={() => retry()} />}
    />
  );
}
