import type { Metadata } from 'next';
import CategoryAnalyticsScreen from './screen';

export const metadata: Metadata = {
  title: 'Category analytics',
};

export default function CategoryAnalyticsPage() {
  return <CategoryAnalyticsScreen />;
}
