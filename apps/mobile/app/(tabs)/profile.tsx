import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useAuthActions } from '@convex-dev/auth/react';
import { useConvex } from 'convex/react';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import {
  ArrowRight,
  AtSign,
  CalendarClock,
  ChartNoAxesCombined,
  Flag,
  LifeBuoy,
  List,
  LogOut,
  Mail,
  PencilLine,
  Settings,
  Tags,
  Target,
  Trash2,
  UsersRound,
  Wallet,
} from 'lucide-react-native';
import { unregisterPush } from '@/lib/push';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { type LocalRecord } from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Button, Pressable, Text, useTheme } from '@finapp/ui/native';
import {
  SettingsGroup,
  SettingsIconButton,
  SettingsLink,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import { profileWorkspaceItems, type NavigationIconName } from '@finapp/ui/navigation';
import { layoutTokens } from '@finapp/ui/tokens';
import { clearValidatedLocalUserId } from '@/local/identity';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type ProfileRecord = LocalRecord & {
  displayName?: string;
  username?: string;
  email?: string;
  phone?: string;
  phoneVerificationTime?: number;
  defaultCurrency?: string;
  avatarId?: string;
  gender?: 'neutral' | 'male' | 'female';
  avatarUrl?: string | null;
  bio?: string;
};

type TileIcon = React.ComponentType<{ size?: number; color?: string }>;

const workspaceIcons: Partial<Record<NavigationIconName, TileIcon>> = {
  wallet: Wallet,
  tags: Tags,
  target: Target,
  calendarClock: CalendarClock,
  list: List,
  users: UsersRound,
  chart: ChartNoAxesCombined,
  trash: Trash2,
};

/** Same workspace tiles as the web profile, in the same order. */
const workspaceLinks: { label: string; description: string; href: string; icon: TileIcon }[] =
  profileWorkspaceItems.map((item) => ({
    label: item.label,
    description: item.description,
    href: item.href,
    icon: workspaceIcons[item.icon] ?? Wallet,
  }));

function WorkspaceTile({
  icon: Icon,
  label,
  description,
  onPress,
}: {
  icon: TileIcon;
  label: string;
  description: string;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${description}`}
      onPress={onPress}
      style={({ pressed }) => ({
        width: '48.5%',
        minHeight: 60,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: tokens.card,
        borderWidth: 1,
        borderColor: pressed ? tokens.primary : tokens.borderSubtle,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 11,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: `${tokens.primary}24`,
        }}
      >
        <Icon size={19} color={tokens.primary} />
      </View>
      <Text
        numberOfLines={1}
        style={{ flex: 1, color: tokens.foreground, fontSize: 15, fontWeight: '600' }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** The hero cover band: lime glow top-left, violet glow bottom-right, like the web `.me-cover`. */
function HeroCover() {
  const { tokens } = useTheme();
  return (
    <View style={{ height: 96, backgroundColor: tokens.surfaceSubtle }}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="me-lime" cx="12%" cy="0%" rx="70%" ry="110%">
            <Stop offset="0" stopColor={tokens.primary} stopOpacity={0.38} />
            <Stop offset="1" stopColor={tokens.primary} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="me-violet" cx="92%" cy="100%" rx="65%" ry="100%">
            <Stop offset="0" stopColor={tokens.chart.violet} stopOpacity={0.3} />
            <Stop offset="1" stopColor={tokens.chart.violet} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#me-lime)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#me-violet)" />
      </Svg>
    </View>
  );
}

export default function ProfileScreen() {
  const { signOut } = useAuthActions();
  const convex = useConvex();
  const { userId } = useLocalSync();
  const tone = useSettingsToneColor();
  const profileState = useLocalRecords<ProfileRecord>(userId, 'profile');
  const profile = profileState.data?.[0];
  const name = profile?.displayName ?? 'Your profile';
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState('');

  async function leave() {
    setMessage('');
    try {
      // Stop pushes to this device while the session can still authorise the call.
      await unregisterPush(convex).catch(() => undefined);
      await clearValidatedLocalUserId();
      await signOut();
      router.replace('/(auth)/sign-in');
    } catch (cause) {
      setMessage(describeSyncError(cause, 'Could not sign out.'));
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.background }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: insets.top + 16,
        paddingBottom: layoutTokens.sectionGap,
        gap: 16,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{
              color: tokens.foreground,
              fontSize: 28,
              lineHeight: 34,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              letterSpacing: -0.8,
            }}
          >
            Profile
          </Text>
          <Text numberOfLines={2} style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
            Identity, workspace and help
          </Text>
        </View>
        <SettingsIconButton label="Settings" onPress={() => router.push('/settings' as never)}>
          <Settings size={20} color={tokens.foreground} />
        </SettingsIconButton>
      </View>

      <View
        style={{
          overflow: 'hidden',
          borderRadius: 22,
          borderWidth: 1,
          borderColor: tokens.borderSubtle,
          backgroundColor: tokens.card,
        }}
      >
        <HeroCover />
        <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 14 }}>
          <View
            style={{
              alignSelf: 'flex-start',
              marginTop: -46,
              borderRadius: 999,
              borderWidth: 4,
              borderColor: tokens.background,
              backgroundColor: tokens.background,
            }}
          >
            <Avatar
              initials={name.slice(0, 2).toUpperCase()}
              label="Your profile"
              size={92}
              imageUrl={profile?.avatarUrl}
              avatarId={profile?.avatarId}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text
              numberOfLines={2}
              style={{
                color: tokens.foreground,
                fontSize: 26,
                fontFamily: 'SpaceGrotesk_600SemiBold',
                letterSpacing: -1,
              }}
            >
              {name}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                {profile?.username ? <AtSign size={14} color={tokens.foregroundMuted} /> : null}
                <Text style={{ color: tokens.foregroundMuted, fontSize: 14 }}>
                  {profile?.username ?? 'Username not set'}
                </Text>
              </View>
              {profile?.email ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Mail size={14} color={tokens.foregroundMuted} />
                  <Text style={{ color: tokens.foregroundMuted, fontSize: 14 }}>
                    {profile.email}
                  </Text>
                </View>
              ) : null}
            </View>
            {profile?.bio ? (
              <Text style={{ color: tokens.foreground, fontSize: 14, lineHeight: 20 }}>
                {profile.bio}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="outline" onPress={() => router.push('/profile/edit' as never)}>
              <PencilLine size={16} color={tokens.foreground} />
              <Text
                style={{
                  marginLeft: 8,
                  color: tokens.foreground,
                  fontFamily: 'SpaceGrotesk_600SemiBold',
                  fontSize: 15,
                }}
              >
                Edit profile
              </Text>
            </Button>
            {profile?.username ? (
              <Button
                variant="ghost"
                onPress={() => router.push(`/@${encodeURIComponent(profile.username!)}` as never)}
              >
                <Text
                  style={{
                    marginRight: 8,
                    color: tokens.foreground,
                    fontFamily: 'SpaceGrotesk_600SemiBold',
                    fontSize: 15,
                  }}
                >
                  Public profile
                </Text>
                <ArrowRight size={16} color={tokens.foreground} />
              </Button>
            ) : null}
          </View>
        </View>
      </View>

      {profileState.error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
          Profile could not be loaded from this device.
        </Text>
      ) : null}

      <View
        accessibilityLabel="Money workspace"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          rowGap: 12,
        }}
      >
        {workspaceLinks.map((link) => (
          <WorkspaceTile
            key={link.label}
            icon={link.icon}
            label={link.label}
            description={link.description}
            onPress={() => router.push(link.href as never)}
          />
        ))}
      </View>

      <SettingsGroup>
        <SettingsLink
          icon={<Settings size={19} color={tone('primary')} />}
          tone="primary"
          title="Settings"
          description="Currency, appearance, defaults, security, privacy and AI"
          onPress={() => router.push('/settings' as never)}
        />
      </SettingsGroup>

      <SettingsGroup title="Help">
        <SettingsLink
          icon={<LifeBuoy size={19} color={tone('info')} />}
          tone="info"
          title="Support"
          description="Open a ticket and talk to the Finapp team"
          onPress={() => router.push('/support' as never)}
        />
        <SettingsLink
          icon={<Flag size={19} color={tone('warning')} />}
          tone="warning"
          title="Report a problem"
          description="Report a person, a group or a bug"
          onPress={() => router.push('/report' as never)}
        />
      </SettingsGroup>

      <SettingsGroup>
        <SettingsLink
          icon={<LogOut size={19} color={tone('danger')} />}
          danger
          title="Sign out"
          description="Sign out of Finapp on this device"
          onPress={() => void leave()}
        />
      </SettingsGroup>
      {!!message && (
        <Text accessibilityRole="alert" style={{ color: tokens.expense }}>
          {message}
        </Text>
      )}
    </ScrollView>
  );
}
