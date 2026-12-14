import type { Metadata } from 'next';
import GoalDetailScreen from './screen';

export const metadata: Metadata = {
  title: 'Goal details',
};

export default function GoalDetailPage() {
  return <GoalDetailScreen />;
}
