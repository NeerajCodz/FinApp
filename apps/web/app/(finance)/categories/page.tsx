import type { Metadata } from 'next';
import CategoriesScreen from './screen';

export const metadata: Metadata = {
  title: 'Categories',
};

export default function CategoriesPage() {
  return <CategoriesScreen />;
}
