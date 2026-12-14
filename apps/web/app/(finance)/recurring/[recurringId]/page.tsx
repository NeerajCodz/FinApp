import type { Metadata } from 'next';
import RecurringDetailScreen from './screen';

export const metadata: Metadata = {
  title: 'Recurring details',
};

export default function RecurringDetailPage() {
  return <RecurringDetailScreen />;
}
