import type { Metadata } from 'next';
import { ListFormScreen } from '@/components/finance/lists/ListScreens';

export const metadata: Metadata = {
  title: 'New list',
};

export default function NewListPage() {
  return <ListFormScreen />;
}
