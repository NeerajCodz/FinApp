import type { Metadata } from 'next';
import { ListsIndexScreen } from '@/components/finance/lists/ListScreens';

export const metadata: Metadata = {
  title: 'Lists',
};

export default function ListsPage() {
  return <ListsIndexScreen />;
}
