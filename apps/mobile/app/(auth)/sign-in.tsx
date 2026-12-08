import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAction } from 'convex/react';
import { api } from '@convex/_generated/api';
import { formatAuthError } from '@convex/shared/authErrors';
import { useAuthActions } from '@convex-dev/auth/react';
import { toast } from '@/lib/toast';
import { Button, Input, Label, PasswordField } from '@finapp/ui/native';
import { AuthScaffold } from '@/components/auth/AuthScaffold';
import { AuthError, AuthSubmit, isIdentifier } from '@/components/auth/AuthFields';
import { isAuthReturnPath, isGroupInvitationToken } from '@/lib/authRoutes';

export default function SignInScreen() {
  const {
    email: initialIdentifier,
    next: rawNext,
    nextGroupInviteToken: rawInviteToken,
  } = useLocalSearchParams<{
    email?: string;
    next?: string;
    nextGroupInviteToken?: string;
  }>();
  const inviteToken = isGroupInvitationToken(rawInviteToken) ? rawInviteToken : undefined;
  const authReturnPath = isAuthReturnPath(rawNext) ? rawNext : undefined;
  const [identifier, setIdentifier] = useState(() =>
    typeof initialIdentifier === 'string' ? initialIdentifier : '',
  );
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ identifier?: string; password?: string }>({});
  const [pending, setPending] = useState(false);
  const { signIn } = useAuthActions();
  const requestEmailTwoFactor = useAction(api.auth.requestEmailTwoFactor);

  async function submit() {
    if (pending) return;
    setError('');
    const errors = {
      identifier: !isIdentifier(identifier)
        ? 'Enter a valid email or a username with 3–32 letters, numbers or underscores.'
        : undefined,
      password: !password ? 'Enter your password.' : undefined,
    };
    setFieldErrors(errors);
    if (errors.identifier || errors.password) return;
    setPending(true);
    try {
      const result = await requestEmailTwoFactor({ identifier: identifier.trim(), password });
      if (result.status === 'verification-required') {
        const form = new FormData();
        form.append('email', result.email);
        form.append('password', password);
        form.append('flow', 'verification-required');
        await signIn('password', form);
        router.replace({
          pathname: '/(auth)/verify',
          params: {
            email: result.email,
            next: authReturnPath,
            nextStep: 'onboarding',
            ...(inviteToken ? { nextGroupInviteToken: inviteToken } : {}),
          },
        });
      } else if (result.status === 'two-factor-disabled') {
        const form = new FormData();
        form.append('email', identifier.trim());
        form.append('password', password);
        form.append('flow', 'signIn');
        const signInResult = await signIn('password', form);
        if (!signInResult.signingIn) throw new Error('Unable to sign in');
        router.replace(
          inviteToken
            ? { pathname: '/group/invite', params: { token: inviteToken } }
            : authReturnPath
              ? (authReturnPath as never)
              : '/(tabs)',
        );
      } else {
        router.replace({
          pathname: '/(auth)/two-factor',
          params: {
            challengeId: result.challengeId,
            methods: (['totp', 'email', 'recovery'] as const)
              .filter((method) => result.methods[method])
              .join(','),
            preferred: result.preferred,
            emailUnavailable: result.status === 'email-unavailable' ? 'true' : undefined,
            ...(inviteToken ? { nextGroupInviteToken: inviteToken } : {}),
            ...(authReturnPath ? { next: authReturnPath } : {}),
          },
        });
      }
    } catch (cause) {
      const message = formatAuthError(cause, 'sign-in');
      setError(message);
      toast.error('Sign in failed', { description: message });
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthScaffold
      brand
      title={<>Back in{`\n`}your corner.</>}
      description="Your spending, your plans, your people. Pick up right where you left off."
      footer={
        <Button
          variant="ghost"
          onPress={() =>
            router.replace({
              pathname: '/(auth)/sign-up',
              params: {
                ...(inviteToken ? { nextGroupInviteToken: inviteToken } : {}),
                ...(authReturnPath ? { next: authReturnPath } : {}),
              },
            })
          }
        >
          New here? Create an account
        </Button>
      }
    >
      <View style={{ gap: 8 }}>
        <Label style={{ marginBottom: 0 }}>Email or username</Label>
        <Input
          accessibilityLabel="Email or username"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          placeholder="you@example.com or @yourname"
          value={identifier}
          onChangeText={(value) => {
            setIdentifier(value);
            setFieldErrors((current) => ({ ...current, identifier: undefined }));
            setError('');
          }}
          returnKeyType="done"
          editable={!pending}
          error={!!fieldErrors.identifier}
        />
        <AuthError message={fieldErrors.identifier} />
      </View>
      <PasswordField
        placeholder="Your password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          setFieldErrors((current) => ({ ...current, password: undefined }));
          setError('');
        }}
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!pending}
        error={fieldErrors.password}
      />
      <Button
        variant="ghost"
        disabled={pending}
        style={{ alignSelf: 'flex-end', paddingHorizontal: 0 }}
        onPress={() =>
          router.push({
            pathname: '/(auth)/forgot-password',
            params: {
              email:
                identifier.includes('@') && !identifier.startsWith('@')
                  ? identifier.trim().toLowerCase()
                  : '',
            },
          })
        }
      >
        Forgot password?
      </Button>
      <AuthError message={error} />
      <AuthSubmit label={pending ? 'Signing in…' : 'Sign in'} pending={pending} onPress={submit} />
    </AuthScaffold>
  );
}
