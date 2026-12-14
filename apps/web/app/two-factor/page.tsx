import type { Metadata } from 'next';
import TwoFactorScreen from './screen';

export const metadata: Metadata = {
  title: 'Two-factor authentication',
};

export default function TwoFactorPage() {
  return <TwoFactorScreen />;
}
