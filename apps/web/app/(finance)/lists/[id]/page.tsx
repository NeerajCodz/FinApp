import { ListDetailScreen } from '@/components/finance/lists/ListScreens';

export default async function ListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ListDetailScreen listId={id} />;
}
