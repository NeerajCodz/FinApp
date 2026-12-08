import { PublicListScreen } from '@/components/finance/lists/ListScreens';

export default async function SharedListPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicListScreen token={token} />;
}
