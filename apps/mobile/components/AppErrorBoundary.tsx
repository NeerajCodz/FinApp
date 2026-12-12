import React from 'react';
import { Text as RNText, View } from 'react-native';
import { createTokens, type ThemeTokens } from '@finapp/ui/tokens';
import { Pressable, useTheme } from '@finapp/ui/native';
import { Illustration } from '@finapp/ui/illustrations';
import { router, usePathname } from 'expo-router';
import { crashReporter } from '@/lib/crash';

export type RecoveryNavigationTarget = {
  action: 'replace' | 'push';
  href: string;
};

let pendingRecoveryNavigation: RecoveryNavigationTarget | null = null;

/** Queues a safe navigation target to run once the navigation stack remounts after a root crash. */
export function queueRecoveryNavigation(target: RecoveryNavigationTarget) {
  pendingRecoveryNavigation = target;
}

/** Consumes and clears any queued recovery navigation target. */
export function consumeRecoveryNavigation(): RecoveryNavigationTarget | null {
  const next = pendingRecoveryNavigation;
  pendingRecoveryNavigation = null;
  return next;
}

/** Builds the `/support/new` URL linked to a crash report and error name. */
export function buildCrashReportHref(error: Error, crashId: string | null | undefined): string {
  const query = [
    ...(crashId ? [`crash=${encodeURIComponent(crashId)}`] : []),
    `error=${encodeURIComponent(error.name || 'Error')}`,
  ].join('&');
  return `/support/new?${query}`;
}

function canNavigateBack(): boolean {
  try {
    return Boolean(router.canGoBack());
  } catch {
    return false;
  }
}

type FallbackProps = {
  error: Error;
  retry: () => void;
  tokens: ThemeTokens;
  /** The themed illustration needs the ThemeProvider; the last-resort fallback skips it. */
  illustrated?: boolean;
  /** Client id of the crash report (links a support ticket to it). */
  crashId?: string | null;
  /** True when rendered inside the mounted navigation stack (screen-level); false for root/static fallbacks. */
  navigationMounted?: boolean;
};

export function ErrorFallbackView({
  error,
  retry,
  tokens,
  illustrated = true,
  crashId,
  navigationMounted = true,
}: FallbackProps) {
  const showGoBack = navigationMounted && canNavigateBack();

  const handleGoHome = () => {
    if (navigationMounted) {
      retry();
      try {
        router.navigate('/(tabs)' as never);
        return;
      } catch {
        // Fall through to queued remount navigation if the navigator is not mounted.
      }
    }
    queueRecoveryNavigation({ action: 'replace', href: '/(tabs)' });
    retry();
  };

  const handleGoBack = () => {
    retry();
    try {
      router.back();
    } catch {
      queueRecoveryNavigation({ action: 'replace', href: '/(tabs)' });
    }
  };

  const handleReportProblem = () => {
    const href = buildCrashReportHref(error, crashId);
    if (navigationMounted) {
      retry();
      try {
        router.push(href as never);
        return;
      } catch {
        // Fall through to queued remount navigation if the navigator is not mounted.
      }
    }
    queueRecoveryNavigation({ action: 'replace', href });
    retry();
  };

  return (
    <View
      accessibilityRole="alert"
      style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 32,
        backgroundColor: tokens.background,
      }}
    >
      {illustrated ? (
        <View style={{ marginBottom: 24 }}>
          <Illustration scene="error" size={168} />
        </View>
      ) : null}
      <RNText
        style={{
          color: tokens.foreground,
          fontFamily: 'SpaceGrotesk_600SemiBold',
          fontSize: 22,
          lineHeight: 28,
          letterSpacing: -0.3,
          textAlign: 'center',
        }}
      >
        Something went wrong here.
      </RNText>
      <RNText
        style={{
          color: tokens.foregroundMuted,
          fontFamily: 'Manrope_400Regular',
          fontSize: 14,
          lineHeight: 20,
          textAlign: 'center',
          maxWidth: 300,
          marginTop: 8,
        }}
      >
        Your saved financial data is safe. You can try again or head back to another tab.
      </RNText>
      {__DEV__ ? (
        <RNText
          selectable
          style={{
            color: tokens.mutedForeground,
            fontSize: 12,
            lineHeight: 16,
            textAlign: 'center',
            marginTop: 8,
            maxWidth: 320,
          }}
        >
          {error.message}
        </RNText>
      ) : null}
      <View style={{ width: '100%', maxWidth: 360, marginTop: 32, gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          onPress={handleGoHome}
          style={({ pressed }) => ({
            opacity: pressed ? 0.8 : 1,
            width: '100%',
            minHeight: 48,
            borderRadius: 14,
            paddingHorizontal: 18,
            backgroundColor: tokens.primary,
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <RNText
            style={{
              color: tokens.primaryForeground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 15,
              lineHeight: 20,
            }}
          >
            Go home
          </RNText>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 12, width: '100%' }}>
          <Pressable
            accessibilityRole="button"
            onPress={retry}
            style={({ pressed }) => ({
              opacity: pressed ? 0.78 : 1,
              flex: 1,
              minHeight: 48,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: tokens.border,
              backgroundColor: tokens.surfaceSubtle,
              paddingHorizontal: 16,
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            <RNText
              style={{
                color: tokens.foreground,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 15,
                lineHeight: 20,
              }}
            >
              Try again
            </RNText>
          </Pressable>
          {showGoBack ? (
            <Pressable
              accessibilityRole="button"
              onPress={handleGoBack}
              style={({ pressed }) => ({
                opacity: pressed ? 0.78 : 1,
                flex: 1,
                minHeight: 48,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: tokens.border,
                backgroundColor: tokens.surfaceSubtle,
                paddingHorizontal: 16,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              <RNText
                style={{
                  color: tokens.foreground,
                  fontFamily: 'SpaceGrotesk_600SemiBold',
                  fontSize: 15,
                  lineHeight: 20,
                }}
              >
                Go back
              </RNText>
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={handleReportProblem}
          style={({ pressed }) => ({
            opacity: pressed ? 0.7 : 1,
            minHeight: 48,
            paddingHorizontal: 16,
            alignSelf: 'center',
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <RNText
            style={{
              color: tokens.foregroundMuted,
              fontFamily: 'Manrope_500Medium',
              fontSize: 13,
              lineHeight: 18,
            }}
          >
            Report this problem
          </RNText>
        </Pressable>
      </View>
    </View>
  );
}

/** Route-level fallback, rendered inside the theme provider. */
export function ThemedErrorFallback({
  error,
  retry,
  crashId,
  navigationMounted = true,
}: {
  error: Error;
  retry: () => void;
  crashId?: string | null;
  navigationMounted?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <ErrorFallbackView
      error={error}
      retry={retry}
      tokens={tokens}
      crashId={crashId}
      navigationMounted={navigationMounted}
    />
  );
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
      navigationMounted={false}
    />
  );
}

type AppErrorBoundaryProps = {
  children: React.ReactNode;
  /** When this key changes (for example the active pathname), the caught error clears automatically. */
  resetKey?: string;
  /** True when mounted inside the navigation stack; false for the outer root fallback. */
  navigationMounted?: boolean;
};

type BoundaryState = {
  error: Error | null;
  crashId: string | null;
  resetKey: string | undefined;
};

/** Catches render errors below the providers so one broken screen cannot take down the app. */
export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, BoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { error: null, crashId: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  static getDerivedStateFromProps(
    props: AppErrorBoundaryProps,
    state: BoundaryState,
  ): Partial<BoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { resetKey: props.resetKey, error: null, crashId: null };
    }
    return null;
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
          navigationMounted={this.props.navigationMounted ?? false}
        />
      );
    return this.props.children;
  }
}

/**
 * Screen-level boundary mounted inside `ThemedStack` (`screenLayout`) and route wrappers.
 * Keeps `AppShell`, `TabAppBar`, `BottomBar`, and the `Stack` navigator interactive on crashes,
 * and resets automatically when the active pathname changes.
 */
export function ScreenErrorBoundary({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <AppErrorBoundary resetKey={pathname} navigationMounted>
      {children}
    </AppErrorBoundary>
  );
}

/**
 * Shared Expo Router route-level `ErrorBoundary` export: reports the crash, resets automatically
 * if the pathname changes, and renders the unified themed recovery view.
 */
export function RouteErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  const [crashId] = React.useState(() => crashReporter.capture(error, { kind: 'render' }));
  const pathname = usePathname();
  const initialPathname = React.useRef(pathname);

  React.useEffect(() => {
    if (pathname !== initialPathname.current) {
      retry();
    }
  }, [pathname, retry]);

  return <ThemedErrorFallback error={error} retry={retry} crashId={crashId} navigationMounted />;
}
