import { ArrowRight } from '@finapp/ui/icons/native';
import { currencies } from '@convex/shared/validators';
import React, { useMemo, useState } from 'react';
import { ScrollView, TouchableOpacity, View, Linking } from 'react-native';
import { router } from 'expo-router';
import { useAuthActions } from '@convex-dev/auth/react';
import { useConvex, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import {
  Bot,
  Flag,
  KeyRound,
  LifeBuoy,
  PlugZap,
  Trash2 as Trash,
  LayoutDashboard,
} from 'lucide-react-native';
import { unregisterPush } from '@/lib/push';
import { useLocalRecords } from '@/hooks/useLocalRecords';
import { commitLocalWrite } from '@/local/commands';
import { type LocalRecord } from '@/local/repository';
import { useLocalSync } from '@/providers/LocalSyncProvider';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Button, Sheet, Text, Typography } from '@finapp/ui/native';
import {
  resolveDefaultCurrency,
  SettingsGroup,
  SettingsIconButton,
  SettingsLink,
  useSettingsToneColor,
} from '@finapp/ui/finance';
import {
  Info,
  Bell,
  CaretRight,
  ChartLineUp,
  CurrencyDollar,
  Gear,
  NotePencil,
  Palette,
  ReceiptText,
  ShieldCheck,
  UsersThree,
  Wallet,
} from '@finapp/ui/icons/native';
import { useTheme } from '@finapp/ui/native';
import { layoutTokens } from '@finapp/ui/tokens';
import { clearValidatedLocalUserId } from '@/local/identity';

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
};

type ActionIcon = React.ComponentType<{ size?: number; color?: string }>;

function ProfileTile({
  icon: Icon,
  label,
  description,
  onPress,
}: {
  icon: ActionIcon;
  label: string;
  description: string;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${description}`}
      activeOpacity={0.74}
      onPress={onPress}
      style={{
        width: '48.5%',
        minHeight: 58,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: tokens.surfaceSubtle,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 11,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: `${tokens.primary}1F`,
        }}
      >
        <Icon size={18} color={tokens.primary} />
      </View>
      <Typography variant="bodyLarge" numberOfLines={1} style={{ flex: 1, fontSize: 15 }}>
        {label}
      </Typography>
    </TouchableOpacity>
  );
}

function ProfileActionRow({
  icon: Icon,
  label,
  value,
  onPress,
  last = false,
}: {
  icon: ActionIcon;
  label: string;
  value?: string;
  onPress: () => void;
  last?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      activeOpacity={0.72}
      onPress={onPress}
      style={{
        minHeight: 68,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: tokens.borderSubtle,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tokens.surfaceRaised,
        }}
      >
        <Icon size={19} color={tokens.foreground} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="bodyLarge" style={{ fontSize: 15 }}>
          {label}
        </Typography>
        {!!value && <Typography variant="small">{value}</Typography>}
      </View>
      <CaretRight size={18} color={tokens.foregroundSubtle} />
    </TouchableOpacity>
  );
}

export default function ProfileScreen() {
  const { signOut } = useAuthActions();
  const convex = useConvex();
  const { userId, isConnected } = useLocalSync();
  const live = Boolean(userId && isConnected);
  const finai = useQuery(api.ai.settings.get, live ? {} : 'skip');
  const grants = useQuery(api.mcpOAuth.listGrants, live ? { limit: 50 } : 'skip');
  const activeConnections = grants?.filter((grant) => grant.revokedAt === undefined).length ?? 0;
  const tone = useSettingsToneColor();
  const profileState = useLocalRecords<ProfileRecord>(userId, 'profile');
  const settingsState = useLocalRecords<LocalRecord>(userId, 'settings');
  const defaultCurrency =
    resolveDefaultCurrency(profileState.data ?? [], settingsState.data ?? []) ?? 'INR';
  const profile = profileState.data?.[0];
  const { tokens, appearance } = useTheme();
  const insets = useSafeAreaInsets();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const currencyOptions = useMemo(() => [...currencies], []);

  const [saveError, setSaveError] = useState('');
  async function saveProfile(update: Partial<ProfileRecord>) {
    if (!userId) throw new Error('AUTH_REQUIRED');
    const currentProfile = profile ?? { id: userId, displayName: 'Your profile' };
    const nextProfile: ProfileRecord = { ...currentProfile, ...update };
    await commitLocalWrite(userId, 'profile', 'user.update', nextProfile, update, {
      recordId: String(currentProfile.id ?? currentProfile._id ?? userId),
    });
  }

  async function leave() {
    // Stop pushes to this device while the session can still authorise the call.
    await unregisterPush(convex).catch(() => undefined);
    await clearValidatedLocalUserId();
    await signOut();
    router.replace('/(auth)/sign-in');
  }

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: tokens.background }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: insets.top + 16,
          paddingBottom: layoutTokens.sectionGap,
          gap: 28,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Typography variant="title">Profile</Typography>
          </View>
          <SettingsIconButton label="Settings" onPress={() => router.push('/settings' as never)}>
            <Gear size={20} color={tokens.foreground} />
          </SettingsIconButton>
        </View>

        <View
          style={{
            padding: 20,
            gap: 18,
            borderRadius: 24,
            backgroundColor: tokens.surfaceSubtle,
            borderWidth: 1,
            borderColor: tokens.borderSubtle,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar
              initials={(profile?.displayName ?? 'NS').slice(0, 2)}
              label="Your profile"
              size={68}
              imageUrl={profile?.avatarUrl}
              avatarId={profile?.avatarId}
            />
            <View style={{ flex: 1, gap: 3 }}>
              <Typography variant="heading">{profile?.displayName ?? 'Your profile'}</Typography>
              <Typography variant="small" numberOfLines={1}>
                {profile?.email ?? 'Private ledger'}
              </Typography>
            </View>
          </View>

          <View
            style={{
              paddingTop: 16,
              borderTopWidth: 1,
              borderTopColor: tokens.borderSubtle,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 13,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: tokens.controlDisabledBackground,
              }}
            >
              <UsersThree size={20} color={tokens.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Typography variant="caption">YOUR SHARE TAG</Typography>
              <Typography
                variant="bodyLarge"
                style={{ color: profile?.username ? tokens.primary : tokens.foreground }}
              >
                {profile?.username ? `@${profile.username}` : 'Set username'}
              </Typography>
            </View>
          </View>
          <Button size="lg" variant="outline" onPress={() => router.push('/profile/edit' as never)}>
            <Text>Edit profile</Text>
          </Button>
        </View>

        <View style={{ gap: 12 }}>
          <Typography variant="label">Money workspace</Typography>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              rowGap: 10,
            }}
          >
            <ProfileTile
              icon={Wallet}
              label="Accounts"
              description="Balances and activity"
              onPress={() => router.push('/accounts' as never)}
            />
            <ProfileTile
              icon={ChartLineUp}
              label="Goals"
              description="Savings progress"
              onPress={() => router.push('/goals' as never)}
            />
            <ProfileTile
              icon={ReceiptText}
              label="Categories"
              description="Spending structure"
              onPress={() => router.push('/categories' as never)}
            />
            <ProfileTile
              icon={Trash}
              label="Trash"
              description="Deleted items you can restore"
              onPress={() => router.push('/trash' as never)}
            />
            <ProfileTile
              icon={ChartLineUp}
              label="Analytics"
              description="Patterns over time"
              onPress={() => router.push('/analytics' as never)}
            />
          </View>
        </View>

        <SettingsGroup title="AI">
          <SettingsLink
            icon={<Bot size={19} color={tone('violet')} />}
            tone="violet"
            title="FinAI"
            description="Personality, data access, actions and chats"
            value={finai ? (finai.enabled ? 'On' : 'Off') : undefined}
            onPress={() => router.push('/settings/ai/finai' as never)}
          />
          <SettingsLink
            icon={<KeyRound size={19} color={tone('warning')} />}
            tone="warning"
            title="API keys"
            description="Bring your own model key"
            onPress={() => router.push('/settings/ai/keys' as never)}
          />
          <SettingsLink
            icon={<PlugZap size={19} color={tone('info')} />}
            tone="info"
            title="MCP connections"
            description="ChatGPT, Claude and other AI apps"
            value={grants ? `${activeConnections} active` : undefined}
            onPress={() => router.push('/settings/ai/mcp' as never)}
          />
          <SettingsLink
            icon={<LayoutDashboard size={19} color={tone('primary')} />}
            tone="primary"
            title="MCP dashboard"
            description="Tools, activity and OAuth setup (opens the web)"
            onPress={() => void Linking.openURL('https://fin.neeraj.fyi/mcp/dashboard')}
          />
        </SettingsGroup>

        <View>
          <Typography variant="label" style={{ marginBottom: 4 }}>
            Profile details
          </Typography>
          <ProfileActionRow
            icon={CurrencyDollar}
            label="Default currency"
            value={defaultCurrency}
            onPress={() => setCurrencyOpen(true)}
            last
          />
        </View>

        <View>
          <Typography variant="label" style={{ marginBottom: 4 }}>
            Preferences
          </Typography>
          <ProfileActionRow
            icon={Palette}
            label="Appearance"
            value={`${appearance.charAt(0).toUpperCase()}${appearance.slice(1)}`}
            onPress={() => router.push('/settings/appearance' as never)}
          />
          <ProfileActionRow
            icon={Bell}
            label="Notifications"
            onPress={() => router.push('/settings/notifications' as never)}
          />
          <ProfileActionRow
            icon={ShieldCheck}
            label="Security"
            onPress={() => router.push('/settings/security' as never)}
            last
          />
        </View>

        <View>
          <Typography variant="label" style={{ marginBottom: 4 }}>
            Data and privacy
          </Typography>
          <ProfileActionRow
            icon={NotePencil}
            label="Export data"
            onPress={() => router.push('/settings/privacy' as never)}
          />
          <ProfileActionRow
            icon={ShieldCheck}
            label="Privacy"
            onPress={() => router.push('/settings/privacy' as never)}
            last
          />
        </View>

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

        <ProfileActionRow
          icon={Info}
          label="About"
          onPress={() => router.push('/about' as never)}
          last
        />

        <Button variant="destructive" size="lg" onPress={leave}>
          <Text
            style={{
              color: tokens.destructive,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 15,
            }}
          >
            Sign out
          </Text>
          <ArrowRight size={18} color={tokens.destructive} style={{ marginLeft: 8 }} />
        </Button>
      </ScrollView>

      <Sheet visible={currencyOpen} onClose={() => setCurrencyOpen(false)} title="Default currency">
        <ScrollView
          style={{ maxHeight: 420 }}
          contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
        >
          {currencyOptions.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={defaultCurrency === option ? 'primary' : 'outline'}
              onPress={async () => {
                setSaveError('');
                try {
                  await saveProfile({ defaultCurrency: option });
                  setCurrencyOpen(false);
                } catch (cause) {
                  setSaveError(cause instanceof Error ? cause.message : 'Could not save currency.');
                }
              }}
              style={{ width: '31%' }}
            >
              {option}
            </Button>
          ))}
        </ScrollView>
        {!!saveError && <Text accessibilityRole="alert">{saveError}</Text>}
      </Sheet>
    </>
  );
}
