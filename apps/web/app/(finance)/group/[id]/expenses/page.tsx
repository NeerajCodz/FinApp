import type { Metadata } from 'next';
import GroupExpensesScreen from './screen';

export const metadata: Metadata = {
  title: 'Group expenses',
};

export default function GroupExpensesPage() {
  return <GroupExpensesScreen />;
}
