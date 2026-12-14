import type { Metadata } from 'next';
import ForgotPasswordScreen from './screen';

export const metadata: Metadata = {
  title: 'Reset password',
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordScreen />;
}
