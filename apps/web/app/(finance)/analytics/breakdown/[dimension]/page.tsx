import type { Metadata } from 'next';
import AnalyticsBreakdownScreen from './screen';

export const metadata: Metadata = {
  title: 'Analytics breakdown',
};

export default function AnalyticsBreakdownPage() {
  return <AnalyticsBreakdownScreen />;
}
