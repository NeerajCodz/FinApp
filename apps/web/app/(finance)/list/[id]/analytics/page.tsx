import type { Metadata } from 'next';
import { ListAnalyticsScreen } from '@/components/finance/lists/ListAnalyticsScreen';

export const metadata: Metadata = {
  title: 'List analytics',
};

export default async function ListAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ linkToken?: string | string[] }>;
}) {
  const [{ id }, { linkToken }] = await Promise.all([params, searchParams]);
  return (
    <ListAnalyticsScreen
      listId={id}
      linkToken={Array.isArray(linkToken) ? linkToken[0] : linkToken}
    />
  );
}
