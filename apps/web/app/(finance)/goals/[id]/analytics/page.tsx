import type { Metadata } from 'next';
import GoalAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Goal analytics',
};

export default function GoalAnalyticsPage() {
  return <GoalAnalyticsScreen />;
}
