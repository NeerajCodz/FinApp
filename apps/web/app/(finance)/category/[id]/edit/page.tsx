import type { Metadata } from 'next';
import EditCategoryScreen from './screen';

export const metadata: Metadata = {
  title: 'Edit category',
};

export default function EditCategoryPage() {
  return <EditCategoryScreen />;
}
