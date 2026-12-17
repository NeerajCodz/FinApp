import type { Metadata } from 'next';
import NewGoalScreen from './screen';

export const metadata: Metadata = {
  title: 'New goal',
};

export default function NewGoalPage() {
  return <NewGoalScreen />;
}
