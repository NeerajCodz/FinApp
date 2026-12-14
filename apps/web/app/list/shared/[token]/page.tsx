import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ConvexHttpClient } from 'convex/browser';
import { preloadQuery } from 'convex/nextjs';
import { api } from '@convex/_generated/api';
import { Illustration } from '@finapp/ui/illustrations';
import s from '@/components/finance/lists/ListScreens.module.css';
import {
  PublicListScreen,
  PreloadedPublicListScreen,
} from '@/components/finance/lists/SharedListScreen';

// Bearer-link contents must never be stored in the Next.js data or route cache.
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (convexUrl) {
    try {
      const client = new ConvexHttpClient(convexUrl);
      const result = await client.query(api.lists.queries.getPublic, { token });
      const listTitle = result?.name?.trim();
      if (listTitle) {
        return { title: listTitle };
      }
    } catch {
      // Fall back to generic shared list title when Convex is unavailable.
    }
  }
  return { title: 'Shared list' };
}

async function SharedList({ token }: { token: string }) {
  try {
    const preloaded = await preloadQuery(api.lists.queries.getPublic, { token });
    return <PreloadedPublicListScreen token={token} preloaded={preloaded} />;
  } catch {
    // Let the live client query handle transient server-side connection failures.
    return <PublicListScreen token={token} />;
  }
}

export default async function SharedListPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense
      fallback={
        <main className={`${s.page} ${s.loadingPage}`}>
          <section className={s.loadingState} role="status">
            <Illustration scene="invitation" size={180} />
            <strong>Opening shared list…</strong>
          </section>
        </main>
      }
    >
      <SharedList token={token} />
    </Suspense>
  );
}
