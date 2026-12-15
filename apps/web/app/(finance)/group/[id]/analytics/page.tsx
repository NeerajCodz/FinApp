import type { Metadata } from 'next';
import GroupAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Group analytics',
};

export default function GroupAnalyticsPage() {
  return <GroupAnalyticsScreen />;
}
