import type { Metadata } from 'next';
import NewGroupScreen from './screen';

export const metadata: Metadata = {
  title: 'New group',
};

export default function NewGroupPage() {
  return <NewGroupScreen />;
}
