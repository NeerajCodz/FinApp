import type { Metadata } from 'next';
import NewPersonalAccountScreen from './screen';

export const metadata: Metadata = {
  title: 'New account',
};

export default function NewPersonalAccountPage() {
  return <NewPersonalAccountScreen />;
}
