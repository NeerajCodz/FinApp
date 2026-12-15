import type { Metadata } from 'next';
import EditTransactionScreen from './screen';

export const metadata: Metadata = {
  title: 'Edit transaction',
};

export default function EditTransactionPage() {
  return <EditTransactionScreen />;
}
