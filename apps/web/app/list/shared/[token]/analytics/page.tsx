import type { Metadata } from 'next';
import { ListAnalyticsScreen } from '@/components/finance/lists/ListAnalyticsScreen';

export const metadata: Metadata = {
  title: 'Shared list analytics',
};

export default async function SharedListAnalyticsPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ListAnalyticsScreen token={token} />;
}
