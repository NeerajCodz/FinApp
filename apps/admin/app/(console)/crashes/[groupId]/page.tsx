'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAction, useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { ArrowLeft, Sparkles } from 'lucide-react';
import {
  AccessibleTable,
  Button,
  Input,
  InteractiveTableRow,
  InteractiveTableRowAction,
  TableHead,
  TableHeaderCell,
  useDocumentTitle,
} from '@finapp/ui/web';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import type { StackFrame } from '@convex/admin/crashDomain';
import { RankBars, TimeChart } from '@/components/charts';
import {
  crashTone,
  Empty,
  Kpi,
  Loading,
  Panel,
  Pill,
  RequirePermission,
  Select,
  statusTone,
  UserCell,
} from '@/components/ui';
import { useCan } from '@/lib/admin';
import { errorText, formatDate, formatNumber, timeAgo } from '@/lib/format';

type Status = 'new' | 'investigating' | 'resolved' | 'regressed';

/** A "symbolicated-ish" stack: function, normalized file and position; in-app frames first-class. */
function StackView({
  frames,
  raw,
  componentStack,
  breadcrumbs,
  message,
}: {
  frames: StackFrame[];
  raw: string;
  componentStack: string;
  breadcrumbs: string[];
  message: string;
}) {
  const [showRaw, setShowRaw] = useState(false);
  return (
    <div className="admin-form">
      {message ? (
        <div className="admin-message">
          <header>Message (scrubbed)</header>
          <p>{message}</p>
        </div>
      ) : null}
      {frames.length ? (
        <AccessibleTable
          caption="Stack frames"
          captionHidden
          wrapperClassName="admin-table-wrap"
          className="admin-table"
          style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }}
        >
          <TableHead>
            <tr>
              <TableHeaderCell style={{ width: 28 }}>#</TableHeaderCell>
              <TableHeaderCell>Function</TableHeaderCell>
              <TableHeaderCell>Location</TableHeaderCell>
              <TableHeaderCell>Origin</TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {frames.map((frame, index) => (
              <tr key={index} style={frame.inApp ? undefined : { opacity: 0.55 }}>
                <td style={{ width: 28 }} className="admin-muted">
                  {index}
                </td>
                <td>
                  <strong>{frame.fn}</strong>
                </td>
                <td>
                  {frame.file}
                  {frame.line !== null ? `:${frame.line}` : ''}
                  {frame.column !== null ? `:${frame.column}` : ''}
                </td>
                <td>{frame.inApp ? <Pill tone="accent">app</Pill> : <Pill>library</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </AccessibleTable>
      ) : (
        <Empty>No stack frames.</Empty>
      )}
      <div className="admin-actions">
        <Button size="sm" variant="ghost" onPress={() => setShowRaw((value) => !value)}>
          {showRaw ? 'Hide raw stack' : 'Show raw stack'}
        </Button>
      </div>
      {showRaw ? (
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: 0 }}>{raw || '(none)'}</pre>
      ) : null}
      {componentStack ? (
        <div className="admin-message">
          <header>React component stack</header>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: 0 }}>
            {componentStack.trim()}
          </pre>
        </div>
      ) : null}
      <div className="admin-message">
        <header>Breadcrumbs (oldest first, event kinds only)</header>
        <p>{breadcrumbs.length ? breadcrumbs.join('  →  ') : 'None recorded.'}</p>
      </div>
    </div>
  );
}

function StatusControls({
  groupId,
  status,
  resolvedInVersion,
  lastVersion,
}: {
  groupId: Id<'crashGroups'>;
  status: Status;
  resolvedInVersion: string | null;
  lastVersion: string;
}) {
  const update = useMutation(api.admin.crashes.updateGroup);
  const [next, setNext] = useState<Status>(status);
  const [version, setVersion] = useState(resolvedInVersion ?? '');
  useEffect(() => setNext(status), [status]);
  return (
    <div className="admin-toolbar">
      <Select
        label="Status"
        value={next}
        onChange={(value) => setNext(value as Status)}
        options={[
          { value: 'new', label: 'New' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'resolved', label: 'Resolved' },
          { value: 'regressed', label: 'Regressed' },
        ]}
      />
      {next === 'resolved' ? (
        <Input
          aria-label="Resolved in version"
          placeholder={`Fixed in (e.g. ${lastVersion})`}
          value={version}
          onChangeText={setVersion}
          style={{ maxWidth: 180 }}
        />
      ) : null}
      <Button
        size="sm"
        onPress={async () => {
          try {
            await update({
              groupId,
              status: next,
              ...(next === 'resolved' && version.trim()
                ? { resolvedInVersion: version.trim() }
                : {}),
            });
            toast.success('Crash updated');
          } catch (cause) {
            toast.error(errorText(cause));
          }
        }}
      >
        Save
      </Button>
    </div>
  );
}

function Diagnosis({
  groupId,
  diagnosis,
  diagnosedAt,
}: {
  groupId: Id<'crashGroups'>;
  diagnosis: {
    likelyCause: string;
    suspectedFiles: string[];
    suggestedFix: string;
    confidence: string;
  } | null;
  diagnosedAt: number | null;
}) {
  const diagnose = useAction(api.admin.crashes.diagnose);
  const [busy, setBusy] = useState(false);
  return (
    <Panel
      title="AI diagnosis"
      description="From the stack, breadcrumbs and version info only."
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await diagnose({ groupId });
            } catch (cause) {
              toast.error(errorText(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Sparkles size={15} aria-hidden />{' '}
          {busy ? 'Diagnosing…' : diagnosis ? 'Re-run' : 'Diagnose'}
        </Button>
      }
    >
      {!diagnosis ? (
        <Empty>No diagnosis yet.</Empty>
      ) : (
        <div className="admin-form">
          <div className="admin-actions">
            <Pill
              tone={
                diagnosis.confidence === 'high'
                  ? 'good'
                  : diagnosis.confidence === 'medium'
                    ? 'warn'
                    : undefined
              }
            >
              {diagnosis.confidence} confidence
            </Pill>
            {diagnosedAt ? <span className="admin-muted">{timeAgo(diagnosedAt)}</span> : null}
          </div>
          <div className="admin-message">
            <header>Likely cause</header>
            <p>{diagnosis.likelyCause}</p>
          </div>
          <div className="admin-message">
            <header>Suspected files</header>
            <p>
              {diagnosis.suspectedFiles.length
                ? diagnosis.suspectedFiles.map((file) => (
                    <code key={file} style={{ display: 'block' }}>
                      {file}
                    </code>
                  ))
                : '—'}
            </p>
          </div>
          <div className="admin-message">
            <header>Suggested fix</header>
            <p>{diagnosis.suggestedFix}</p>
          </div>
        </div>
      )}
    </Panel>
  );
}

function CrashGroup({ groupId }: { groupId: Id<'crashGroups'> }) {
  const group = useQuery(api.admin.crashes.groupDetail, { groupId });
  useDocumentTitle(group?.name, 'Finapp Admin');
  const can = useCan();
  const [selected, setSelected] = useState<Id<'crashReports'> | null>(null);
  const occurrence = useQuery(
    api.admin.crashes.occurrence,
    selected ? { reportId: selected } : 'skip',
  );
  if (group === undefined) return <Loading />;
  if (group === null) return <Empty>Crash group not found.</Empty>;
  const stack = selected && occurrence ? occurrence : group.sample;
  return (
    <>
      <Link href="/crashes" className="admin-muted" style={{ display: 'inline-flex', gap: 6 }}>
        <ArrowLeft size={16} aria-hidden /> Crashes
      </Link>
      <header className="admin-page-header">
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: 24 }}>
            {group.name} <span className="admin-muted">{group.title}</span>
          </h1>
          <div className="admin-actions" style={{ marginTop: 6 }}>
            <Pill tone={crashTone(group.status)}>{group.status}</Pill>
            {group.resolvedInVersion ? (
              <Pill tone="good">fixed in {group.resolvedInVersion}</Pill>
            ) : null}
            {group.skewCount ? <Pill tone="bad">version skew ×{group.skewCount}</Pill> : null}
            {group.topFrame ? <code className="admin-muted">{group.topFrame}</code> : null}
          </div>
        </div>
        {group.canManage ? (
          <StatusControls
            groupId={groupId}
            status={group.status}
            resolvedInVersion={group.resolvedInVersion}
            lastVersion={group.lastVersion}
          />
        ) : null}
      </header>
      <div className="admin-kpis">
        <Kpi label="Events" value={formatNumber(group.count)} />
        <Kpi label="Users" value={formatNumber(group.userCount)} />
        <Kpi label="First seen" value={formatDate(group.firstSeen)} />
        <Kpi label="Last seen" value={timeAgo(group.lastSeen)} />
        <Kpi label="Latest version" value={group.lastVersion} />
      </div>
      <Panel title="Occurrences per day" description="Last 30 days">
        <TimeChart
          caption={`Daily crash occurrences for ${group.name} over the last 30 days`}
          kind="bar"
          data={group.series}
          series={[{ key: 'count', label: 'Crashes' }]}
        />
      </Panel>
      <div className="admin-two">
        <Panel title="Versions">
          <RankBars
            rows={group.versions.map((row) => ({ label: row.version, value: row.count }))}
          />
        </Panel>
        <Panel title="Platforms and devices" description="Recent occurrences">
          <RankBars
            rows={[
              ...group.platforms.map((row) => ({ label: row.platform, value: row.count })),
              ...group.os.map((row) => ({ label: row.label, value: row.count })),
              ...group.devices.slice(0, 5).map((row) => ({ label: row.label, value: row.count })),
            ]}
          />
        </Panel>
      </div>
      <div className="admin-two">
        <Panel
          title="Stack"
          description={selected ? 'Selected occurrence' : 'Latest occurrence'}
          actions={
            selected ? (
              <Button size="sm" variant="ghost" onPress={() => setSelected(null)}>
                Show latest
              </Button>
            ) : null
          }
        >
          {stack ? (
            <StackView
              frames={stack.frames}
              raw={stack.stack}
              componentStack={stack.componentStack}
              breadcrumbs={stack.breadcrumbs}
              message={stack.message}
            />
          ) : (
            <Empty>No occurrences kept (older than 30 days).</Empty>
          )}
        </Panel>
        <Diagnosis groupId={groupId} diagnosis={group.diagnosis} diagnosedAt={group.diagnosedAt} />
      </div>
      <Panel title="Occurrences" description="Most recent 25. Click one to see its stack.">
        <AccessibleTable
          caption="Crash occurrences"
          captionHidden
          wrapperClassName="admin-table-wrap"
          className="admin-table"
        >
          <TableHead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">User</th>
              <th scope="col">Platform</th>
              <th scope="col">App</th>
              <th scope="col">Backend</th>
              <th scope="col">Device</th>
              <th scope="col">Screen</th>
              <th scope="col">Notes</th>
            </tr>
          </TableHead>
          <tbody>
            {group.occurrences.map((row) => {
              const whenLabel = formatDate(row.receivedAt, true);
              return (
                <InteractiveTableRow
                  key={row.id}
                  selected={selected === row.id}
                  onActivate={() => setSelected(row.id)}
                  style={
                    selected === row.id ? { background: 'var(--finapp-surface-raised)' } : undefined
                  }
                >
                  <td>
                    <InteractiveTableRowAction
                      aria-pressed={selected === row.id}
                      aria-label={`Inspect occurrence from ${whenLabel}`}
                      onClick={() => setSelected(row.id)}
                    >
                      {whenLabel}
                    </InteractiveTableRowAction>
                  </td>
                  <td>
                    {row.user ? (
                      <UserCell user={row.user} link={can('VIEW_USERS')} />
                    ) : (
                      <span className="admin-muted">signed out</span>
                    )}
                  </td>
                  <td>
                    {row.platform}
                    {row.osVersion ? <div className="admin-muted">{row.osVersion}</div> : null}
                  </td>
                  <td>
                    {row.appVersion}
                    {row.channel ? <div className="admin-muted">{row.channel}</div> : null}
                  </td>
                  <td>
                    {row.backendVersion}
                    {row.clientBackendVersion && row.clientBackendVersion !== row.backendVersion ? (
                      <div className="admin-muted">client saw {row.clientBackendVersion}</div>
                    ) : null}
                  </td>
                  <td>
                    {row.deviceModel ?? '—'}
                    {row.jsEngine ? <div className="admin-muted">{row.jsEngine}</div> : null}
                  </td>
                  <td>
                    <code>{row.route ?? '—'}</code>
                  </td>
                  <td>
                    <span className="admin-actions">
                      <Pill>{row.kind}</Pill>
                      {row.convexCode ? <Pill tone="warn">{row.convexCode}</Pill> : null}
                      {!row.online ? <Pill>offline</Pill> : null}
                      {row.skew ? <Pill tone="bad">{row.skew.split(':', 1)[0]}</Pill> : null}
                    </span>
                  </td>
                </InteractiveTableRow>
              );
            })}
          </tbody>
        </AccessibleTable>
      </Panel>
      <Panel
        title="Support tickets"
        description="Opened from this crash's “Report this problem” button"
      >
        {group.tickets.length === 0 ? (
          <Empty>No linked tickets.</Empty>
        ) : (
          <div className="admin-actions">
            {group.tickets.map((ticket) =>
              can('VIEW_TICKETS') ? (
                <Link key={ticket.id} href={`/tickets/${ticket.id}`}>
                  <Pill tone={statusTone(ticket.status)}>
                    #{ticket.number} · {ticket.status}
                  </Pill>
                </Link>
              ) : (
                <Pill key={ticket.id}>#{ticket.number}</Pill>
              ),
            )}
          </div>
        )}
      </Panel>
    </>
  );
}

export default function CrashGroupPage() {
  const params = useParams<{ groupId: string }>();
  return (
    <RequirePermission any={['VIEW_CRASHES']}>
      <CrashGroup groupId={params.groupId as Id<'crashGroups'>} />
    </RequirePermission>
  );
}
