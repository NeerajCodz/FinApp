import type { Metadata } from 'next';
import { SignedInRedirect } from '@/components/auth/SignedInRedirect';
import { SignUpForm } from '@/components/auth/SignUpForm';

export const metadata: Metadata = {
  title: 'Sign up',
};

export default function SignUpPage() {
  return (
    <>
      <SignedInRedirect />
      <SignUpForm />
    </>
  );
}
