import type { Metadata } from 'next';
import PeopleAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Network analytics',
};

export default function PeopleAnalyticsPage() {
  return <PeopleAnalyticsScreen />;
}
