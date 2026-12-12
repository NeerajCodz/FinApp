import React, { useState } from 'react';
import { View } from 'react-native';
import { router, usePathname, useSegments } from 'expo-router';
import { ClockCounterClockwise, House, Plus, User, UsersThree } from '@finapp/ui/icons/native';
import { Button, Pressable, Separator, Sheet, Text, Typography } from '@finapp/ui/native';
import { useTheme } from '@finapp/ui/native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { mobileTabNavigation } from '@finapp/ui/navigation';
import { quickAddActions } from '@finapp/ui/quick-add';
import { TAB_BAR_HEIGHT } from '@/lib/tabBar';
import { TabAppBar } from './TabAppBar';

const ADD_SIZE = 52;

const navItems = [
  { label: mobileTabNavigation[0].label, route: '/(tabs)', match: '/(tabs)', icon: House },
  {
    label: mobileTabNavigation[1].label,
    route: '/(tabs)/activity',
    match: '/activity',
    icon: ClockCounterClockwise,
  },
  {
    label: mobileTabNavigation[2].label,
    route: '/(tabs)/network',
    match: ['/network', '/people', '/groups'],
    icon: UsersThree,
  },
  {
    label: mobileTabNavigation[3].label,
    route: '/(tabs)/profile',
    match: ['/profile', '/settings', '/support', '/report', '/about'],
    icon: User,
  },
] as const;

type NavItem = (typeof navItems)[number];

function NavButton({ item }: { item: NavItem }) {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const matches: readonly string[] = typeof item.match === 'string' ? [item.match] : item.match;
  const active =
    item.match === '/(tabs)'
      ? pathname === '/'
      : matches.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  const Icon = item.icon;
  const color = active ? tokens.primary : tokens.foregroundSubtle;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      onPress={() => router.navigate(item.route as never)}
      style={({ pressed }) => ({
        flex: 1,
        height: TAB_BAR_HEIGHT,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <Icon size={22} color={color} weight={active ? 'bold' : 'regular'} />
      <Text
        numberOfLines={1}
        style={{ color, fontFamily: 'SpaceGrotesk_500Medium', fontSize: 11, lineHeight: 14 }}
      >
        {item.label}
      </Text>
    </Pressable>
  );
}

/** The + button, seated inside the bar like the tabs (nothing pokes out above it). */
function AddButton({ onPress }: { onPress: () => void }) {
  const { tokens } = useTheme();
  return (
    <View style={{ height: TAB_BAR_HEIGHT, paddingHorizontal: 4, justifyContent: 'center' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add"
        onPress={onPress}
        style={({ pressed }) => ({
          width: ADD_SIZE,
          height: ADD_SIZE,
          borderRadius: 18,
          backgroundColor: tokens.primary,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Plus size={24} strokeWidth={2.4} color={tokens.primaryForeground} />
      </Pressable>
    </View>
  );
}

/** A solid bar (nothing shows through it) with four tabs and the + in the middle. */
function BottomBar({ onAdd }: { onAdd: () => void }) {
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: insets.bottom,
        backgroundColor: tokens.background,
        borderTopWidth: 1,
        borderTopColor: tokens.borderSubtle,
        zIndex: 10,
        elevation: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 }}>
        <NavButton item={navItems[0]} />
        <NavButton item={navItems[1]} />
        <AddButton onPress={onAdd} />
        <NavButton item={navItems[2]} />
        <NavButton item={navItems[3]} />
      </View>
    </View>
  );
}

/**
 * Chat-style screens stay full screen (their own header and composer), like the dedicated
 * chat screens on web; auth and onboarding never show the app chrome.
 */
function hidesChrome(segments: string[], pathname: string): boolean {
  if (segments[0] === '(auth)') return true;
  if (pathname.startsWith('/messages/')) return true;
  if (
    pathname.startsWith('/shared-list/') ||
    pathname.startsWith('/list/shared/') ||
    pathname.startsWith('/lists/shared/')
  )
    return true;
  if (/^\/group\/[^/]+\/chat/.test(pathname)) return true;
  if (pathname === '/finai' || pathname.startsWith('/finai/')) return true;
  if (/^\/support\/[^/]+$/.test(pathname) && pathname !== '/support/new') return true;
  // Focused add / edit forms take the whole screen (own header and sticky save button).
  if (/^\/transaction\/(new|[^/]+\/edit)$/.test(pathname)) return true;
  if (pathname === '/split/new' || pathname.startsWith('/settle/')) return true;
  if (/^\/group\/[^/]+\/(new|expense\/[^/]+\/edit)$/.test(pathname)) return true;
  return false;
}

/**
 * The web finance layout at phone width: the finapp app bar on top and the tab bar with the
 * + button at the bottom, on every finance screen, not only the four tabs.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  const pathname = usePathname();
  // The tree stays the same whether or not the chrome shows, so the navigation stack is never
  // remounted when moving between a finance screen and a full-screen chat.
  const chrome = !hidesChrome(segments, pathname);
  const contentInsets = React.useMemo(
    () => (chrome ? { ...insets, top: 0 } : insets),
    [chrome, insets],
  );
  return (
    <>
      <View
        style={{
          flex: 1,
          paddingBottom: chrome ? TAB_BAR_HEIGHT + insets.bottom : 0,
        }}
      >
        {chrome ? <TabAppBar /> : null}
        {/* The app bar owns the top inset, so every screen starts right below it. */}
        <SafeAreaInsetsContext.Provider value={contentInsets}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </View>
      {chrome ? <BottomBar onAdd={() => setOpen(true)} /> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title="Add">
        <View>
          {quickAddActions.map((action, index) => (
            <React.Fragment key={action.label}>
              <Button
                variant="ghost"
                onPress={() => {
                  setOpen(false);
                  router.push(action.route as never);
                }}
                style={{ justifyContent: 'flex-start', minHeight: 68, paddingHorizontal: 4 }}
              >
                <View style={{ gap: 3 }}>
                  <Typography variant="bodyLarge">{action.label}</Typography>
                  <Typography variant="small">{action.description}</Typography>
                </View>
              </Button>
              {index < quickAddActions.length - 1 && <Separator />}
            </React.Fragment>
          ))}
        </View>
      </Sheet>
    </>
  );
}
