'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useAuthActions } from '@convex-dev/auth/react';
import { Button, Field, FormMessage, Input, InputOTP } from '@finapp/ui/web';
import { FinappLogo } from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  React.useEffect(() => {
    setEmail(new URLSearchParams(window.location.search).get('email') ?? '');
  }, []);
  const [code, setCode] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [requested, setRequested] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState('');
  const { signIn } = useAuthActions();
  const router = useRouter();

  async function requestCode(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!email.trim() || pending) return;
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
      setError(describeSyncError(cause, 'Could not send a reset code.'));
    } finally {
      setPending(false);
    }
  }

  async function resetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== 6 || password.length < 8 || pending) return;
    setPending(true);
    setError('');
    const normalizedEmail = email.trim().toLowerCase();
    const form = new FormData();
    form.set('email', normalizedEmail);
    form.set('code', code);
    form.set('newPassword', password);
    form.set('flow', 'reset-verification');
    try {
      const result = await signIn('password', form);
      if (!result.signingIn) {
        toast.success('Password updated', {
          description: 'Sign in with your new password to continue.',
        });
        router.replace(`/sign-in?email=${encodeURIComponent(normalizedEmail)}`);
        return;
      }
      router.replace('/dashboard');
    } catch (cause) {
      setError(describeSyncError(cause, 'Could not reset the password.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-content" aria-labelledby="auth-title">
        <div className="auth-topline">
          <Link href="/" className="brand auth-brand" aria-label="Finapp home">
            <FinappLogo size={28} decorative />
            <span>finapp</span>
          </Link>
          <Link href="/sign-in" className="auth-home-link">
            Back
          </Link>
        </div>
        <div className="auth-card">
          <span className="auth-eyebrow">ACCOUNT RECOVERY</span>
          <h1 id="auth-title">{requested ? 'Choose a new password.' : 'Reset your password.'}</h1>
          <p className="auth-description">
            {requested
              ? `Enter the six-digit code sent to ${email}. It expires in 10 minutes.`
              : 'We will email you a short-lived code to reset your password.'}
          </p>
          <div className="auth-form">
            {!requested ? (
              <form
                method="post"
                onSubmit={(event) => void requestCode(event)}
                noValidate
                className="auth-form"
              >
                <Field
                  id="email"
                  label="Email"
                  error={error}
                  className="auth-field"
                  errorClassName="auth-error"
                >
                  <Input
                    type="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    placeholder="you@example.com"
                    value={email}
                    onChangeText={setEmail}
                    required
                  />
                </Field>
                <Button
                  type="submit"
                  size="lg"
                  disabled={pending || !email.trim()}
                  aria-busy={pending}
                >
                  {pending ? 'Please wait…' : 'Send reset code'}
                </Button>
              </form>
            ) : (
              <form method="post" onSubmit={resetPassword} noValidate className="auth-form">
                <Field
                  id="reset-code"
                  label="Six-digit code"
                  invalid={Boolean(error)}
                  describedBy={error ? 'reset-password-error' : undefined}
                  className="auth-field"
                >
                  <InputOTP value={code} onChangeText={setCode} />
                </Field>
                <Field
                  id="new-password"
                  label="New password"
                  helperText="Use at least eight characters."
                  invalid={Boolean(error)}
                  describedBy={error ? 'reset-password-error' : undefined}
                  className="auth-field"
                  helperClassName="auth-helper"
                >
                  <Input
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least eight characters"
                    value={password}
                    onChangeText={setPassword}
                    required
                  />
                </Field>
                <FormMessage id="reset-password-error" variant="error" className="auth-error">
                  {error}
                </FormMessage>
                <Button
                  type="submit"
                  size="lg"
                  disabled={pending || code.length !== 6 || password.length < 8}
                  aria-busy={pending}
                >
                  {pending ? 'Please wait…' : 'Update password'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onPress={() => void requestCode()}
                >
                  {pending ? 'Sending…' : 'Send a new code'}
                </Button>
              </form>
            )}
            <div className="auth-footer">
              Remembered it? <Link href="/sign-in">Return to sign in</Link>
            </div>
          </div>
        </div>
        <span className="auth-legal">
          Your account stays yours. <Link href="/privacy">Read our privacy notes</Link>
        </span>
      </section>
    </main>
  );
}
