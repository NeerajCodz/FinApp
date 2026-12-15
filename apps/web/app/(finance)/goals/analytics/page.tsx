import type { Metadata } from 'next';
import AllGoalsAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Goals analytics',
};

export default function AllGoalsAnalyticsPage() {
  return <AllGoalsAnalyticsScreen />;
}
