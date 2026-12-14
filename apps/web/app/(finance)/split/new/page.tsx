import type { Metadata } from 'next';
import NewSplitScreen from './screen';

export const metadata: Metadata = {
  title: 'New split',
};

export default function NewSplitPage() {
  return <NewSplitScreen />;
}
