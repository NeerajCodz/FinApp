import type { Metadata } from 'next';
import EditGoalScreen from './screen';

export const metadata: Metadata = {
  title: 'Edit goal',
};

export default function EditGoalPage() {
  return <EditGoalScreen />;
}
