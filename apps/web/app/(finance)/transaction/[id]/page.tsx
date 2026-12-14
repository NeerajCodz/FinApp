import type { Metadata } from 'next';
import PersonalTransactionDetailScreen from './screen';

export const metadata: Metadata = {
  title: 'Transaction details',
};

export default function PersonalTransactionDetailPage() {
  return <PersonalTransactionDetailScreen />;
}
