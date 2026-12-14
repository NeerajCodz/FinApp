import type { Metadata } from 'next';
import NewPersonalTransactionScreen from './screen';

export const metadata: Metadata = {
  title: 'New transaction',
};

export default function NewPersonalTransactionPage() {
  return <NewPersonalTransactionScreen />;
}
