import type { Metadata } from 'next';
import VerifyScreen from './screen';

export const metadata: Metadata = {
  title: 'Verify email',
};

export default function VerifyPage() {
  return <VerifyScreen />;
}
