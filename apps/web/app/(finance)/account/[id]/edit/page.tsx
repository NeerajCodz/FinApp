import type { Metadata } from 'next';
import EditAccountScreen from './screen';

export const metadata: Metadata = {
  title: 'Edit account',
};

export default function EditAccountPage() {
  return <EditAccountScreen />;
}
