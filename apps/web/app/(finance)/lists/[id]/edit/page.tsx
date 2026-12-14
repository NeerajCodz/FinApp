import type { Metadata } from 'next';
import { ListFormScreen } from '@/components/finance/lists/ListScreens';

export const metadata: Metadata = {
  title: 'Edit list',
};

export default async function EditListPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ListFormScreen listId={id} />;
}
