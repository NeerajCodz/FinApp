import type { Metadata } from 'next';
import PersonAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Person analytics',
};

export default function PersonAnalyticsPage() {
  return <PersonAnalyticsScreen />;
}
