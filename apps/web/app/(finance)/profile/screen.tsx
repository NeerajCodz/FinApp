'use client';

import { useAuthActions } from '@convex-dev/auth/react';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  AtSign,
  CalendarClock,
  ChartNoAxesCombined,
  ChevronRight,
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
} from 'lucide-react';
import { Avatar, Button, Text } from '@finapp/ui/web';
import { SettingsGroup, SettingsIconButton, SettingsLink, SettingsShell } from '@finapp/ui/finance';
import { profileWorkspaceItems } from '@finapp/ui/navigation';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { useLocalRecords } from '@/lib/offline/hooks';
import { clearLocalData, type LocalRecord } from '@/lib/offline/repository';
import { signOutAndClearLocalData } from '@/lib/offline/signOut';
import { toast } from 'sonner';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';

type Profile = LocalRecord & {
  displayName?: string;
  email?: string;
  username?: string;
  phone?: string;
  phoneVerificationTime?: number;
  defaultCurrency?: string;
  avatarId?: string;
  avatarUrl?: string | null;
  bio?: string;
};

type WorkspaceItem = (typeof profileWorkspaceItems)[number];

const workspaceIcons = {
  wallet: Wallet,
  tags: Tags,
  target: Target,
  calendarClock: CalendarClock,
  list: List,
  users: UsersRound,
  chart: ChartNoAxesCombined,
  trash: Trash2,
};

const workspaceGroups = {
  'Plan & manage': [] as WorkspaceItem[],
  'Lists & sharing': [] as WorkspaceItem[],
  'Review & recovery': [] as WorkspaceItem[],
};
const workspaceGroupById: Record<WorkspaceItem['id'], keyof typeof workspaceGroups> = {
  accounts: 'Plan & manage',
  categories: 'Plan & manage',
  goals: 'Plan & manage',
  recurring: 'Plan & manage',
  lists: 'Lists & sharing',
  people: 'Lists & sharing',
  groups: 'Lists & sharing',
  analytics: 'Review & recovery',
  trash: 'Review & recovery',
};
for (const item of profileWorkspaceItems) {
  workspaceGroups[workspaceGroupById[item.id]].push(item);
}
const workspaceSections = Object.entries(workspaceGroups);

export default function ProfilePage() {
  const { signOut } = useAuthActions();
  const router = useRouter();
  const { userId, stopSyncBeforeSignOut, resumeSyncAfterSignOutFailure } = useBrowserSync();
  const { records, loading, error } = useLocalRecords<Profile>('profile');
  const profile = records[0];
  const [message, setMessage] = React.useState('');
  if (!userId)
    return (
      <FinanceSignedOut
        section="PROFILE"
        title="Your money, in your hands."
        description="Sign in to view your profile and edit the details used across your private ledger."
      />
    );
  async function leave() {
    setMessage('');
    try {
      if (!userId) throw new Error('AUTH_REQUIRED');
      const cleanupError = await signOutAndClearLocalData(
        userId,
        stopSyncBeforeSignOut,
        clearLocalData,
        signOut,
        resumeSyncAfterSignOutFailure,
      );
      if (cleanupError) {
        const detail = describeSyncError(
          cleanupError,
          'Could not clear this browser’s saved data.',
        );
        setMessage(detail);
        toast.error(`Signed out, but local data cleanup failed: ${detail}`);
      }
      router.replace('/sign-in');
    } catch (cause) {
      setMessage(describeSyncError(cause, 'Could not sign out.'));
    }
  }
  const name = profile?.displayName ?? 'Your profile';
  return (
    <SettingsShell
      title="Profile"
      subtitle="Identity, workspace and help"
      wide
      actions={
        <SettingsIconButton label="Settings" onPress={() => router.push('/settings')}>
          <Settings size={20} aria-hidden="true" />
        </SettingsIconButton>
      }
    >
      <section className="me-hero" data-span>
        <div className="me-cover" aria-hidden />
        <div className="me-hero-body">
          <span className="me-avatar">
            <Avatar
              initials={name.slice(0, 2).toUpperCase()}
              label="Your profile"
              size={92}
              imageUrl={profile?.avatarUrl}
              avatarId={profile?.avatarId}
            />
          </span>
          <div className="me-identity">
            <h2>{name}</h2>
            <p>
              {profile?.username ? (
                <span>
                  <AtSign size={14} aria-hidden />
                  {profile.username}
                </span>
              ) : (
                <span>Username not set</span>
              )}
              {profile?.email ? (
                <span>
                  <Mail size={14} aria-hidden />
                  {profile.email}
                </span>
              ) : null}
            </p>
            {profile?.bio ? <p className="me-bio">{profile.bio}</p> : null}
          </div>
          <div className="me-actions">
            <Button variant="outline" onPress={() => router.push('/profile/edit')}>
              <PencilLine size={16} aria-hidden="true" /> Edit profile
            </Button>
            {profile?.username ? (
              <Button
                variant="ghost"
                onPress={() => router.push(`/profile/${encodeURIComponent(profile.username!)}`)}
              >
                Public profile <ArrowRight size={16} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      {(loading || error) && (
        <div style={{ display: 'grid', gap: 10, gridColumn: '1 / -1' }}>
          {loading && <Text role="status">Loading your local profile…</Text>}
          {error && <Text role="alert">Profile could not be loaded from this browser.</Text>}
        </div>
      )}

      <nav className="me-workspace" data-span aria-label="Money workspace">
        <div className="me-workspace-grid">
          {workspaceSections.map(([title, items]) => (
            <div className="me-workspace-group" key={title}>
              <h2>{title}</h2>
              <ul role="list">
                {items.map(({ id, label, description, href, icon }) => {
                  const Icon = workspaceIcons[icon];
                  return (
                    <li key={id}>
                      <Link
                        href={href}
                        className="me-workspace-link"
                        aria-description={description}
                      >
                        <Icon className="me-workspace-icon" size={16} aria-hidden />
                        <span>{label}</span>
                        <ChevronRight className="me-workspace-chevron" size={14} aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      <SettingsGroup span>
        <SettingsLink
          icon={<Settings size={19} />}
          tone="primary"
          title="Settings"
          description="Currency, appearance, defaults, security, privacy and AI"
          onPress={() => router.push('/settings')}
        />
      </SettingsGroup>

      <SettingsGroup title="Help">
        <SettingsLink
          icon={<LifeBuoy size={19} />}
          tone="info"
          title="Support"
          description="Open a ticket and talk to the Finapp team"
          onPress={() => router.push('/profile/support')}
        />
        <SettingsLink
          icon={<Flag size={19} />}
          tone="warning"
          title="Report a problem"
          description="Report a person, a group or a bug"
          onPress={() => router.push('/profile/report')}
        />
      </SettingsGroup>

      <SettingsGroup>
        <SettingsLink
          icon={<LogOut size={19} />}
          danger
          title="Sign out"
          description="Sign out of Finapp on this browser"
          onPress={() => void leave()}
        />
      </SettingsGroup>
      {!!message && <Text role="status">{message}</Text>}
    </SettingsShell>
  );
}
