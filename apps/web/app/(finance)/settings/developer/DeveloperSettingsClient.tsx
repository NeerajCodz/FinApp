'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from 'convex/react';
import { Activity, ArrowUpRight, KeyRound, Link2, Terminal, Webhook } from 'lucide-react';
import { api } from '@convex/_generated/api';
import {
  AUDIT_KIND_LABELS,
  DEVELOPER_SECTIONS,
  type DeveloperSection,
  formatAuditActor,
  formatDeveloperTimestamp,
  SettingsGroup,
  SettingsLink,
  SettingsShell,
} from '@finapp/ui/finance';
import { AccessibleTable, TableHead, TableHeaderCell } from '@finapp/ui/web';
import { FinanceSignedOut } from '@/components/finance/FinanceSignedOut';
import { useBrowserSync } from '@/lib/offline/BrowserSyncProvider';
import { AppsSection, ConnectedAppsSection } from './AppsSection';
import { TokensSection } from './TokensSection';
import { WebhooksSection } from './WebhooksSection';
import styles from './developer.module.css';

const sectionIcons = {
  keys: KeyRound,
  apps: Terminal,
  connections: Link2,
  webhooks: Webhook,
  activity: Activity,
};

function ActivitySection({ live }: { live: boolean }) {
  const events = useQuery(api.publicApi.audit.list, live ? { limit: 50 } : 'skip');
  return (
    <SettingsGroup
      span
      title="Activity"
      description="Token, app and webhook usage from the last 30 days. Only metadata is kept: no request bodies, tokens or IP addresses."
    >
      {events === undefined ? (
        <SettingsLink title={live ? 'Loading…' : 'Connect to the internet to see activity'} />
      ) : events.length ? (
        <AccessibleTable
          caption="Developer API activity"
          captionHidden
          wrapperClassName={styles.tableWrap}
          className={styles.table}
        >
          <TableHead>
            <tr>
              <TableHeaderCell>When</TableHeaderCell>
              <TableHeaderCell>Event</TableHeaderCell>
              <TableHeaderCell>By</TableHeaderCell>
              <TableHeaderCell>Request</TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>{formatDeveloperTimestamp(event.createdAt)}</td>
                <td>{AUDIT_KIND_LABELS[event.kind] ?? event.kind}</td>
                <td>{formatAuditActor(event)}</td>
                <td>
                  {event.method ? (
                    <code>
                      {event.method} {event.route}
                    </code>
                  ) : null}
                  {event.status ? ` · ${event.status}` : ''}
                  {event.ipFingerprint ? ` · ${event.ipFingerprint}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </AccessibleTable>
      ) : (
        <SettingsLink title="No activity yet" />
      )}
    </SettingsGroup>
  );
}

/** Settings → Developer: tokens, OAuth apps, connected apps, webhooks and API activity. */
export function DeveloperSettingsClient({ docsUrl }: { docsUrl: string }) {
  const router = useRouter();
  const [section, setSection] = useState<DeveloperSection>('keys');
  const { userId, isConnected } = useBrowserSync();
  const live = Boolean(userId && isConnected);
  if (!userId)
    return (
      <FinanceSignedOut
        section="DEVELOPER"
        title="Build on FinApp."
        description="Sign in to create access tokens, register apps and add webhooks."
      />
    );
  return (
    <SettingsShell
      title="API & developer"
      subtitle="Choose what your integrations can do with FinApp data."
      onBack={() => router.push('/settings')}
      wide
    >
      <div data-span className={styles.workspace}>
        <aside className={styles.sidebar} aria-label="Developer tools">
          <div className={styles.apiIntro}>
            <div>
              <Terminal aria-hidden size={17} /> <code>REST /api/v1</code>
            </div>
            <a href={docsUrl} target="_blank" rel="noreferrer">
              API documentation <ArrowUpRight aria-hidden size={14} />
            </a>
          </div>
          <nav className={styles.navigation} aria-label="Developer sections">
            {DEVELOPER_SECTIONS.map(({ value, label }) => {
              const Icon = sectionIcons[value];
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={section === value}
                  aria-controls={`developer-${value}`}
                  onClick={() => setSection(value)}
                >
                  <Icon size={17} aria-hidden />
                  {label}
                </button>
              );
            })}
          </nav>
        </aside>
        <div className={styles.content}>
          <div id="developer-keys" hidden={section !== 'keys'}>
            <TokensSection live={live && section === 'keys'} />
          </div>
          <div id="developer-apps" hidden={section !== 'apps'}>
            <AppsSection live={live && section === 'apps'} />
          </div>
          <div id="developer-connections" hidden={section !== 'connections'}>
            <ConnectedAppsSection live={live && section === 'connections'} />
          </div>
          <div id="developer-webhooks" hidden={section !== 'webhooks'}>
            <WebhooksSection live={live && section === 'webhooks'} />
          </div>
          <div id="developer-activity" hidden={section !== 'activity'}>
            <ActivitySection live={live && section === 'activity'} />
          </div>
        </div>
      </div>
    </SettingsShell>
  );
}
