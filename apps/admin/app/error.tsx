'use client';

import { useEffect } from 'react';
import { Button } from '@finapp/ui/web';
import { crashReporter } from '@/lib/crash';

export default function ConsoleError({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    crashReporter.capture(error, { kind: 'render' });
  }, [error]);
  return (
    <main className="admin-center" role="alert">
      <h1>The console hit an error.</h1>
      <p>It was reported automatically (diagnostics only). Try again.</p>
      <div>
        <Button onPress={() => retry()}>Try again</Button>
      </div>
    </main>
  );
}
