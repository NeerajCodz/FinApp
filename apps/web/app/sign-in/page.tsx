import type { Metadata } from 'next';
import { SignedInRedirect } from '@/components/auth/SignedInRedirect';
import { SignInForm } from '@/components/auth/SignInForm';

export const metadata: Metadata = {
  title: 'Sign in',
};

export default function SignInPage() {
  return (
    <>
      <SignedInRedirect />
      <SignInForm />
    </>
  );
}
