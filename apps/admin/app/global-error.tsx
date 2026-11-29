'use client';

import { useEffect } from 'react';
import { crashReporter } from '@/lib/crash';

export default function GlobalError({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    crashReporter.capture(error, { kind: 'render' });
  }, [error]);
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', padding: 32 }}>
        <h1>The admin console hit an error.</h1>
        <p>It was reported automatically (diagnostics only).</p>
        <button type="button" onClick={() => retry()}>
          Reload
        </button>
      </body>
    </html>
  );
}
