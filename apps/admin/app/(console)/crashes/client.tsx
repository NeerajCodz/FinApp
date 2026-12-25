'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePaginatedQuery, useQuery } from 'convex/react';
import { AccessibleTable, Button, TableHead, TableHeaderCell, Tabs } from '@finapp/ui/web';
import { api } from '@convex/_generated/api';
import { SplitChart, TimeChart } from '@/components/charts';
import {
  Empty,
  Kpi,
  Loading,
  PageHeader,
  Panel,
  crashTone,
  Pill,
  RequirePermission,
} from '@/components/ui';
import { formatDate, formatNumber, timeAgo } from '@/lib/format';

type Status = 'new' | 'investigating' | 'resolved' | 'regressed';

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <span
      aria-label={`Last 7 days: ${values.join(', ')}`}
      style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 22 }}
    >
      {values.map((value, index) => (
        <span
          key={index}
          style={{
            width: 5,
            height: Math.max(2, (value / max) * 22),
            borderRadius: 2,
            background: value ? 'var(--finapp-destructive)' : 'var(--finapp-border-subtle)',
          }}
        />
      ))}
    </span>
  );
}

const SKEW_LABEL: Record<string, string> = {
  'client-ahead': 'Client newer than backend',
  'client-too-old': 'Client below minimum',
  'api-version': 'API version differs',
  'api-mismatch': 'Function missing / validation',
};

function Overview() {
  const overview = useQuery(api.admin.crashes.overview, { days: 14 });
  if (!overview) return <Loading />;
  const { totals, skew } = overview;
  return (
    <>
      <div className="admin-kpis">
        <Kpi label="Crashes (14d)" value={formatNumber(totals.crashes)} />
        <Kpi label="Affected users" value={formatNumber(totals.affectedUsers)} />
        <Kpi label="Affected installs" value={formatNumber(totals.affectedInstalls)} />
        <Kpi label="New groups" value={formatNumber(totals.new)} />
        <Kpi label="Regressed" value={formatNumber(totals.regressed)} />
        <Kpi label="Investigating" value={formatNumber(totals.investigating)} />
      </div>
      <div className="admin-two">
        <Panel title="Crash trend" description="Reports per day; skew-related in the second series">
          <TimeChart
            kind="bar"
            data={overview.series}
            series={[
              { key: 'crashes', label: 'Crashes' },
              { key: 'skew', label: 'Version skew' },
            ]}
          />
        </Panel>
        <Panel
          title="Version skew"
          description={`Backend ${skew.backendVersion} · API v${skew.apiVersion} · minimum web ${skew.minimumWebVersion}, mobile ${skew.minimumMobileVersion}`}
        >
          {skew.pairs.length === 0 ? (
            <Empty>No client/backend skew in crash reports. 🎉</Empty>
          ) : (
            <AccessibleTable
              caption="Version skew pairs"
              captionHidden
              wrapperClassName="admin-table-wrap"
              className="admin-table"
            >
              <TableHead>
                <tr>
                  <TableHeaderCell>Client</TableHeaderCell>
                  <TableHeaderCell>Backend</TableHeaderCell>
                  <TableHeaderCell>Kind</TableHeaderCell>
                  <TableHeaderCell>Crashes</TableHeaderCell>
                  <TableHeaderCell>Last</TableHeaderCell>
                </tr>
              </TableHead>
              <tbody>
                {skew.pairs.map((pair) => (
                  <tr key={`${pair.platform}${pair.appVersion}${pair.backendVersion}${pair.kind}`}>
                    <td>
                      {pair.platform} {pair.appVersion}
                    </td>
                    <td>{pair.backendVersion}</td>
                    <td>
                      <Pill tone="bad">{SKEW_LABEL[pair.kind] ?? pair.kind}</Pill>
                    </td>
                    <td>{pair.count}</td>
                    <td>{timeAgo(pair.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </AccessibleTable>
          )}
        </Panel>
      </div>
      {overview.platforms.length ? (
        <Panel title="By platform" description="Crash reports in the last 14 days">
          <SplitChart
            data={overview.platforms.map((row) => ({ label: row.platform, value: row.count }))}
          />
        </Panel>
      ) : null}
    </>
  );
}

function Groups() {
  const [status, setStatus] = useState<Status | 'all'>('all');
  const {
    results,
    status: loadStatus,
    loadMore,
  } = usePaginatedQuery(api.admin.crashes.listGroups, status === 'all' ? {} : { status }, {
    initialNumItems: 25,
  });
  return (
    <Panel title="Crash groups" description="Grouped by error, normalized message and top frames">
      <Tabs
        label="Crash status"
        value={status}
        onChange={(value) => setStatus(value as Status | 'all')}
        tabs={[
          { value: 'all', label: 'All' },
          { value: 'new', label: 'New' },
          { value: 'regressed', label: 'Regressed' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      <div style={{ marginTop: 12 }}>
        {loadStatus === 'LoadingFirstPage' ? (
          <Loading />
        ) : results.length === 0 ? (
          <Empty>No crashes here.</Empty>
        ) : (
          <AccessibleTable
            caption="Crash groups"
            captionHidden
            wrapperClassName="admin-table-wrap"
            className="admin-table"
          >
            <TableHead>
              <tr>
                <TableHeaderCell>Error</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>7 days</TableHeaderCell>
                <TableHeaderCell>Events</TableHeaderCell>
                <TableHeaderCell>Users</TableHeaderCell>
                <TableHeaderCell>Platforms</TableHeaderCell>
                <TableHeaderCell>Latest version</TableHeaderCell>
                <TableHeaderCell>Last seen</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {results.map((group) => (
                <tr key={group.id}>
                  <td style={{ maxWidth: 420 }}>
                    <Link href={`/crashes/${group.id}`}>
                      <strong>{group.name}</strong>{' '}
                      <span className="admin-muted">{group.title}</span>
                    </Link>
                    {group.topFrame ? (
                      <div className="admin-muted" style={{ fontSize: 12 }}>
                        <code>{group.topFrame}</code>
                      </div>
                    ) : null}
                    {group.skewCount ? <Pill tone="bad">skew ×{group.skewCount}</Pill> : null}
                  </td>
                  <td>
                    <Pill tone={crashTone(group.status)}>{group.status}</Pill>
                    {group.resolvedInVersion ? (
                      <div className="admin-muted" style={{ fontSize: 12 }}>
                        fixed in {group.resolvedInVersion}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <Sparkline values={group.trend} />
                  </td>
                  <td>{formatNumber(group.count)}</td>
                  <td>{formatNumber(group.userCount)}</td>
                  <td>{group.platforms.map((row) => row.platform).join(', ')}</td>
                  <td>{group.lastVersion}</td>
                  <td title={formatDate(group.lastSeen, true)}>{timeAgo(group.lastSeen)}</td>
                </tr>
              ))}
            </tbody>
          </AccessibleTable>
        )}
        {loadStatus === 'CanLoadMore' ? (
          <Button
            variant="outline"
            size="sm"
            onPress={() => loadMore(25)}
            style={{ marginTop: 12 }}
          >
            Load more
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}

export default function CrashesPage() {
  return (
    <RequirePermission any={['VIEW_CRASHES']}>
      <PageHeader
        title="Crashes"
        description="App crashes from web, Android, iOS and this console. Diagnostics only: no amounts, notes, messages or form values."
      />
      <Overview />
      <Groups />
    </RequirePermission>
  );
}
