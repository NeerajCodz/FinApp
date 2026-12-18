import '../global.css';
import React from 'react';
import Constants from 'expo-constants';
import { Stack, useLocalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { ConvexReactClient, useConvexConnectionState, useQuery } from 'convex/react';
import { ConvexAuthProvider, useConvexAuth } from '@convex-dev/auth/react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccessibilityInfo, Platform, Text as RNText } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, ToastViewport, useTheme } from '@finapp/ui/native';
import { ActiveCurrencyProvider } from '@finapp/ui/finance';
import { Button, View } from '@finapp/ui/native';
import type { AccentValue } from '@finapp/ui/tokens';
import Storage from 'expo-sqlite/kv-store';
import { api } from '@convex/_generated/api';
import { FinaiLauncher } from '@/components/FinaiLauncher';
import { AppShell } from '@/components/AppShell';
import { useSessionLabel } from '@/hooks/useSessionLabel';
import { TAB_BAR_HEIGHT } from '@/lib/tabBar';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { UpdateProvider } from '@/providers/UpdateProvider';
import { AccountSuspendedNotice } from '@/components/AccountSuspendedNotice';
import { CrashReporting } from '@/components/CrashReporting';
import { secureTokenStorage } from '@/lib/auth/session';
import { resolveConvexUrl } from '@/lib/convex-url';
import { BackendConnectionNotice } from '@/components/BackendConnectionNotice';
import { LocalSyncProvider, useLocalSync } from '@/providers/LocalSyncProvider';
import { NotificationEffects } from '@/components/notifications/NotificationEffects';
import { AppLockProvider } from '@/lib/security/AppLockProvider';
import { readValidatedLocalUserId } from '@/local/identity';
import { isAuthReturnPath } from '@/lib/authRoutes';
import {
  AppErrorBoundary,
  ScreenErrorBoundary,
  StaticErrorFallback,
  consumeRecoveryNavigation,
} from '@/components/AppErrorBoundary';

const configuredConvexUrl =
  Constants.expoConfig?.extra?.convexUrl ?? process.env.EXPO_PUBLIC_CONVEX_URL;
const platform = Platform.OS === 'android' ? 'android' : Platform.OS === 'web' ? 'web' : 'ios';
const convexClient = new ConvexReactClient(resolveConvexUrl(configuredConvexUrl, platform));

function ActiveCurrencySync({ children }: { children: React.ReactNode }) {
  const { userId } = useLocalSync();
  return <ActiveCurrencyProvider userId={userId}>{children}</ActiveCurrencyProvider>;
}

function AccentSync({ children }: { children: React.ReactNode }) {
  const { userId } = useLocalSync();
  const profile = useQuery(api.users.queries.current);
  const { setAccent } = useTheme();
  const activeUser = React.useRef<string | null>(null);
  React.useEffect(() => {
    activeUser.current = userId;
    if (!userId) {
      setAccent('volt');
      return;
    }
    const cached = Storage.getItemSync(`finapp.appearance.accent.v1:${userId}`);
    setAccent(
      cached === 'volt' ||
        cached === 'white' ||
        cached === 'blue' ||
        (cached !== null && /^#[\da-f]{6}$/i.test(cached))
        ? (cached as AccentValue)
        : 'volt',
    );
  }, [userId, setAccent]);

  React.useEffect(() => {
    const profileId = String(profile?._id ?? '');
    const accent = profile?.accent;
    if (
      !userId ||
      activeUser.current !== userId ||
      profileId !== userId ||
      !(
        accent === 'volt' ||
        accent === 'white' ||
        accent === 'blue' ||
        (typeof accent === 'string' && /^#[\da-f]{6}$/i.test(accent))
      )
    )
      return;
    setAccent(accent as AccentValue);
    Storage.setItemSync(`finapp.appearance.accent.v1:${userId}`, accent);
  }, [profile, userId, setAccent]);

  return children;
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const router = useRouter();
  useSessionLabel(isAuthenticated);
  const { userId: localUserId } = useLocalSync();
  const connection = useConvexConnectionState();
  const { next: rawNext } = useLocalSearchParams<{ next?: string }>();
  const segments = useSegments();
  const { tokens } = useTheme();
  const pathname = usePathname();
  const isAuthRoute = segments[0] === '(auth)';
  const publicProfileRoute = pathname.startsWith('/@') && !pathname.startsWith('/@@');
  const publicListRoute =
    pathname.startsWith('/shared-list/') ||
    pathname.startsWith('/list/shared/') ||
    pathname.startsWith('/lists/shared/');
  const invitationRoute = pathname === '/group/invite';
  const privateRoute =
    !isAuthRoute && !publicProfileRoute && !publicListRoute && !invitationRoute && !localUserId;
  const [authTimedOut, setAuthTimedOut] = React.useState(false);
  const [cachedIdentity, setCachedIdentity] = React.useState<string | null | undefined>();

  React.useEffect(() => {
    let active = true;
    void readValidatedLocalUserId()
      .then((id) => {
        if (active) setCachedIdentity(id);
      })
      .catch(() => {
        // Secure storage errors remain behind the account gate rather than exposing private routes.
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (
      !isLoading &&
      !isAuthenticated &&
      !localUserId &&
      !isAuthRoute &&
      !publicProfileRoute &&
      !publicListRoute &&
      !invitationRoute &&
      (connection.isWebSocketConnected || cachedIdentity === null)
    )
      router.replace(
        isAuthReturnPath(pathname)
          ? { pathname: '/(auth)/welcome', params: { next: pathname } }
          : '/(auth)/welcome',
      );
  }, [
    publicProfileRoute,
    publicListRoute,
    invitationRoute,
    cachedIdentity,
    connection.isWebSocketConnected,
    isAuthRoute,
    isAuthenticated,
    isLoading,
    localUserId,
    pathname,
    router,
  ]);
  // Signed in already: the welcome and sign-in screens aren't for you.
  const entryRoute =
    isAuthRoute &&
    ['welcome', 'sign-in', 'sign-up'].includes(String((segments as string[])[1] ?? '')) &&
    !isAuthReturnPath(rawNext);
  React.useEffect(() => {
    if (!isLoading && isAuthenticated && entryRoute) router.replace('/(tabs)');
  }, [entryRoute, isAuthenticated, isLoading, router]);
  React.useEffect(() => {
    if (!privateRoute) {
      setAuthTimedOut(false);
      return;
    }
    const timeout = setTimeout(() => setAuthTimedOut(true), 12_000);
    return () => clearTimeout(timeout);
  }, [isLoading, privateRoute]);

  return (
    <AppLockProvider
      userId={!isAuthenticated && (invitationRoute || publicListRoute) ? null : localUserId}
      authRoute={isAuthRoute}
    >
      {children}
      {!!privateRoute && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 1000,
            elevation: 10,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            padding: 24,
            backgroundColor: tokens.background,
          }}
        >
          <RNText
            style={{
              color: tokens.foreground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 22,
              textAlign: 'center',
            }}
          >
            {authTimedOut ? 'We couldn’t verify your account.' : 'Checking your account…'}
          </RNText>
          {!!authTimedOut && (
            <Button variant="outline" onPress={() => router.replace('/(auth)/welcome')}>
              Go to sign in
            </Button>
          )}
        </View>
      )}
      {!invitationRoute && (
        <BackendConnectionNotice isConnected={connection.isWebSocketConnected} tokens={tokens} />
      )}
      {!invitationRoute && (
        <UpdatePrompt
          ready={
            !isAuthRoute &&
            !privateRoute &&
            !publicProfileRoute &&
            !publicListRoute &&
            !!localUserId
          }
        />
      )}
      <AccountSuspendedNotice tokens={tokens} />
    </AppLockProvider>
  );
}

function AppToasts() {
  const insets = useSafeAreaInsets();
  // Toasts float just above the tab bar.
  return <ToastViewport bottomInset={insets.bottom + TAB_BAR_HEIGHT} />;
}

function ThemedStack() {
  const { tokens, isDark } = useTheme();
  const router = useRouter();
  const [reduceMotion, setReduceMotion] = React.useState(false);
  React.useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => subscription.remove();
  }, []);
  React.useEffect(() => {
    const pending = consumeRecoveryNavigation();
    if (!pending) return;
    try {
      if (pending.action === 'replace') {
        router.replace(pending.href as never);
      } else {
        router.push(pending.href as never);
      }
    } catch {
      // Ignore if navigation is not ready yet.
    }
  }, [router]);

  const renderScreenLayout = React.useCallback(
    ({ children }: { children: React.ReactElement }) => (
      <ScreenErrorBoundary>{children}</ScreenErrorBoundary>
    ),
    [],
  );

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppShell>
        <Stack
          screenLayout={renderScreenLayout}
          screenOptions={{
            headerShown: false,
            headerTitle: '',
            headerBackVisible: false,
            headerShadowVisible: false,
            headerStyle: { backgroundColor: tokens.background },
            headerTintColor: tokens.foreground,
            contentStyle: { backgroundColor: tokens.background },
            animation: reduceMotion ? 'none' : 'fade_from_bottom',
            animationDuration: reduceMotion ? 0 : 280,
          }}
        >
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        </Stack>
      </AppShell>
    </>
  );
}

export default function RootLayout() {
  const content = (
    <SafeAreaProvider>
      <ThemeProvider>
        <AccentSync>
          <ActiveCurrencySync>
            <AppErrorBoundary>
              <AuthGate>
                <ThemedStack />
                {/* Inside the app-lock boundary, so a locked app hides it from assistive tech too. */}
                <FinaiLauncher />
              </AuthGate>
              <AppToasts />
              <NotificationEffects />
            </AppErrorBoundary>
          </ActiveCurrencySync>
        </AccentSync>
      </ThemeProvider>
    </SafeAreaProvider>
  );
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ConvexAuthProvider client={convexClient} storage={secureTokenStorage}>
        <LocalSyncProvider>
          <CrashReporting />
          <UpdateProvider>{content}</UpdateProvider>
        </LocalSyncProvider>
      </ConvexAuthProvider>
    </GestureHandlerRootView>
  );
}

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  return <StaticErrorFallback error={error} retry={retry} />;
}
