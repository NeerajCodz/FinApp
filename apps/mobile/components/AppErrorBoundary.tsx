import React from 'react';
import { Text as RNText, View } from 'react-native';
import { createTokens, type ThemeTokens } from '@finapp/ui/tokens';
import { useTheme } from '@finapp/ui/native';
import { Illustration } from '@finapp/ui/illustrations';
import { router } from 'expo-router';
import { crashReporter } from '@/lib/crash';

type FallbackProps = {
  error: Error;
  retry: () => void;
  tokens: ThemeTokens;
  /** The themed illustration needs the ThemeProvider; the last-resort fallback skips it. */
  illustrated?: boolean;
  /** Client id of the crash report (links a support ticket to it). */
  crashId?: string | null;
};

/** Opens a support ticket about this crash (category bug), linked to the crash report. */
function reportProblem(error: Error, crashId: string | null | undefined) {
  const query = [
    ...(crashId ? [`crash=${encodeURIComponent(crashId)}`] : []),
    `error=${encodeURIComponent(error.name || 'Error')}`,
  ].join('&');
  try {
    router.push(`/support/new?${query}` as never);
  } catch {
    // Navigation isn't mounted (the crash happened above it): nothing more we can do here.
  }
}

export function ErrorFallbackView({
  error,
  retry,
  tokens,
  illustrated = true,
  crashId,
}: FallbackProps) {
  return (
    <View
      accessibilityRole="alert"
      style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'flex-start',
        gap: 12,
        padding: 24,
        backgroundColor: tokens.background,
      }}
    >
      {illustrated ? <Illustration scene="error" size={168} /> : null}
      <RNText
        style={{
          color: tokens.foreground,
          fontFamily: 'SpaceGrotesk_600SemiBold',
          fontSize: 24,
          lineHeight: 29,
        }}
      >
        Something went wrong here.
      </RNText>
      <RNText style={{ color: tokens.mutedForeground, maxWidth: 320 }}>
        Your saved financial data is safe. Try again, or go back and reopen this screen.
      </RNText>
      {__DEV__ ? (
        <RNText selectable style={{ color: tokens.mutedForeground, fontSize: 12 }}>
          {error.message}
        </RNText>
      ) : null}
      <RNText
        accessibilityRole="button"
        onPress={retry}
        style={{
          alignSelf: 'flex-start',
          marginTop: 8,
          overflow: 'hidden',
          borderRadius: 14,
          paddingHorizontal: 18,
          paddingVertical: 12,
          color: tokens.primaryForeground,
          backgroundColor: tokens.primary,
          fontFamily: 'SpaceGrotesk_600SemiBold',
        }}
      >
        Try again
      </RNText>
      <RNText
        accessibilityRole="button"
        onPress={() => reportProblem(error, crashId)}
        style={{
          alignSelf: 'flex-start',
          overflow: 'hidden',
          borderRadius: 14,
          borderWidth: 1,
          borderColor: tokens.border,
          paddingHorizontal: 18,
          paddingVertical: 12,
          color: tokens.foreground,
          fontFamily: 'SpaceGrotesk_600SemiBold',
        }}
      >
        Report this problem
      </RNText>
    </View>
  );
}

/** Route-level fallback, rendered inside the theme provider. */
export function ThemedErrorFallback({
  error,
  retry,
  crashId,
}: {
  error: Error;
  retry: () => void;
  crashId?: string | null;
}) {
  const { tokens } = useTheme();
  return <ErrorFallbackView error={error} retry={retry} tokens={tokens} crashId={crashId} />;
}

/**
 * Last-resort fallback for errors thrown outside the theme provider. It must not mount the
 * provider again (the failure may come from it), so it uses a static palette and no
 * illustration.
 */
export function StaticErrorFallback({ error, retry }: { error: Error; retry: () => void }) {
  // Route-level errors (expo-router ErrorBoundary) arrive here without our boundary: report.
  const [crashId] = React.useState(() => crashReporter.capture(error, { kind: 'render' }));
  return (
    <ErrorFallbackView
      error={error}
      retry={retry}
      tokens={createTokens('dark')}
      illustrated={false}
      crashId={crashId}
    />
  );
}

type BoundaryState = { error: Error | null; crashId: string | null };

/** Catches render errors below the providers so one broken screen cannot take down the app. */
export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { error: null, crashId: null };

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack);
    const crashId = crashReporter.capture(error, {
      kind: 'render',
      ...(info.componentStack ? { componentStack: info.componentStack } : {}),
    });
    this.setState({ crashId });
  }

  private retry = () => this.setState({ error: null, crashId: null });

  render() {
    if (this.state.error)
      return (
        <ThemedErrorFallback
          error={this.state.error}
          retry={this.retry}
          crashId={this.state.crashId}
        />
      );
    return this.props.children;
  }
}
