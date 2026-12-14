import type { Metadata } from 'next';
import RecurringScreen from './screen';

export const metadata: Metadata = {
  title: 'Recurring',
};

export default function RecurringPage() {
  return <RecurringScreen />;
}
