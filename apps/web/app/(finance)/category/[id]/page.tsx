import type { Metadata } from 'next';
import PersonalCategoryDetailScreen from './screen';

export const metadata: Metadata = {
  title: 'Category details',
};

export default function PersonalCategoryDetailPage() {
  return <PersonalCategoryDetailScreen />;
}
