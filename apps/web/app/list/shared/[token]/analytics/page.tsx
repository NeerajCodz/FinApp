import { ListAnalyticsScreen } from '@/components/finance/lists/ListAnalyticsScreen';

export default async function SharedListAnalyticsPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ListAnalyticsScreen token={token} />;
}
