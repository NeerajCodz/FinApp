import type { Metadata } from 'next';
import GoalsScreen from './screen';

export const metadata: Metadata = {
  title: 'Goals',
};

export default function GoalsPage() {
  return <GoalsScreen />;
}
