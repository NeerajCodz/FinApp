import type { Metadata } from 'next';
import { ArchivedListsScreen } from '@/components/finance/lists/ListScreens';

export const metadata: Metadata = {
  title: 'Archived lists',
};

export default function ArchivedListsPage() {
  return <ArchivedListsScreen />;
}
