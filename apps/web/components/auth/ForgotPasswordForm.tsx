'use client';

import { useId, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthActions } from '@convex-dev/auth/react';
import { formatAuthError, isValidAuthEmail } from '@convex/shared/authErrors';
import { Button, Field, FormMessage, Input, InputOTP, Label, PasswordField } from '@finapp/ui/web';
import { AuthFrame } from './AuthFrame';

export function ForgotPasswordForm({ initialEmail = '' }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [requested, setRequested] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestErrorId = useId();
  const resetErrorId = useId();
  const { signIn } = useAuthActions();
  const router = useRouter();

  async function requestCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!email.trim() || pending) return;
    if (!isValidAuthEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }
    setPending(true);
    setError('');
    const form = new FormData();
    form.set('email', email.trim().toLowerCase());
    form.set('flow', 'reset');
    try {
      await signIn('password', form);
      setRequested(true);
      setCode('');
    } catch (cause) {
      setError(formatAuthError(cause, 'password-reset-request'));
    } finally {
      setPending(false);
    }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== 6 || password.length < 8 || pending) return;
    setPending(true);
    setError('');
    const form = new FormData();
    form.set('email', email.trim().toLowerCase());
    form.set('code', code);
    form.set('newPassword', password);
    form.set('flow', 'reset-verification');
    try {
      const result = await signIn('password', form);
      if (!result.signingIn) throw new Error('That code could not be verified.');
      router.replace('/dashboard');
    } catch (cause) {
      setError(formatAuthError(cause, 'password-reset'));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame
      eyebrow="ACCOUNT RECOVERY"
      title={requested ? 'Choose a new password.' : 'Let’s get you back in.'}
      description={
        requested
          ? `Enter the six-digit code sent to ${email}. It expires in 10 minutes.`
          : 'We will email you a short-lived code to reset your password.'
      }
      footer={
        <span>
          Remembered it? <Link href="/sign-in">Return to sign in</Link>
        </span>
      }
    >
      {!requested ? (
        <form method="post" onSubmit={requestCode}>
          <Field
            id="email"
            className="auth-field"
            invalid={Boolean(error)}
            describedBy={error ? requestErrorId : undefined}
          >
            <Label>Email address</Label>
            <Input
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              required
            />
          </Field>
          <FormMessage id={requestErrorId} variant="error" className="auth-error">
            {error}
          </FormMessage>
          <Button type="submit" size="lg" disabled={pending || !email.trim()} aria-busy={pending}>
            {pending ? 'Sending code…' : 'Send reset code'}
          </Button>
        </form>
      ) : (
        <form method="post" onSubmit={resetPassword}>
          <Field
            className="auth-field"
            invalid={Boolean(error)}
            describedBy={error ? resetErrorId : undefined}
          >
            <Label>Six-digit code</Label>
            <InputOTP value={code} onChangeText={setCode} />
          </Field>
          <Field
            id="new-password"
            className="auth-field"
            helperText="Use at least eight characters."
            helperClassName="auth-helper"
            invalid={Boolean(error)}
            describedBy={error ? resetErrorId : undefined}
          >
            <Label>New password</Label>
            <PasswordField
              autoComplete="new-password"
              placeholder="At least eight characters"
              value={password}
              onChangeText={setPassword}
              required
            />
          </Field>
          <FormMessage id={resetErrorId} variant="error" className="auth-error">
            {error}
          </FormMessage>
          <Button
            type="submit"
            size="lg"
            disabled={pending || code.length !== 6 || password.length < 8}
            aria-busy={pending}
          >
            {pending ? 'Updating password…' : 'Update password'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={pending}
            onPress={() => void requestCode()}
          >
            Send a new code
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}
