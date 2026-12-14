import type { Metadata } from 'next';
import NewCategoryScreen from './screen';

export const metadata: Metadata = {
  title: 'New category',
};

export default function NewCategoryPage() {
  return <NewCategoryScreen />;
}
