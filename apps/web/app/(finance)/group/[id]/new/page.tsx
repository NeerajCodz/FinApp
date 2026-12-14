import type { Metadata } from 'next';
import NewGroupExpenseScreen from './screen';

export const metadata: Metadata = {
  title: 'New group expense',
};

export default function NewGroupExpensePage() {
  return <NewGroupExpenseScreen />;
}
