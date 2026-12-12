'use client';
import React from 'react';
import {
  AlertDialog,
  AvatarStack,
  Button,
  HeroCard,
  IconTile,
  ListSkeleton,
  StatusPill,
  useTheme,
  type VisualTone,
} from '@finapp/ui/web';
import { Illustration } from '@finapp/ui/illustrations';
import { formatMinorSafe } from '../money';
import {
  formatHistoryChangePill,
  formatHistoryEventView,
  useGroupExpenseDetailViewModel,
  type ExpenseHistoryState,
  type GroupExpenseDetailScreenProps,
} from '../useGroupExpenseDetailViewModel';
import { EntityIcon } from './EntityIconPicker';
import { Crumb, GroupPage, PersonAvatar } from './GroupUI';
import f from './SplitFlow.module.css';
import { LineItemsReceipt } from './LineItems';

export type {
  ExpenseHistoryEvent,
  ExpenseHistoryState,
  ExpensePerson,
  ExpenseShareView,
  GroupExpenseDetailScreenProps,
} from '../useGroupExpenseDetailViewModel';

function useToneColor() {
  const { tokens } = useTheme();
  return (tone: VisualTone) =>
    tone === 'accent' ? tokens.primary : tone === 'neutral' ? tokens.foregroundMuted : tokens[tone];
}

export function GroupExpenseDetailScreen(p: GroupExpenseDetailScreenProps) {
  const { tokens } = useTheme();
  const {
    avatarPeople,
    sharedByLabel,
    receiptItems,
    deleteDescription,
    shareStatusOf,
    confirming,
    setConfirming,
  } = useGroupExpenseDetailViewModel(p);
  return (
    <GroupPage>
      <Crumb onBack={p.onBack} name={p.groupName} current="Shared expense" />
      {p.loading ? (
        <ListSkeleton rows={4} />
      ) : p.unavailable ? (
        <section className={`${f.panel} ${f.center}`}>
          <Illustration scene="error" size={180} />
          <p role="alert">{p.unavailable}</p>
          <Button variant="outline" onPress={p.onBack}>
            Back
          </Button>
        </section>
      ) : (
        <div className={f.layout}>
          <div className={f.stack}>
            <HeroCard tone="split">
              <div className={f.hero}>
                <div className={f.heroCopy}>
                  <span className={f.overline}>{p.category ?? 'Split expense'}</span>
                  <h1 style={{ margin: 0 }}>{p.title}</h1>
                  <p className={f.total}>{formatMinorSafe(p.amountMinor, p.currency)}</p>
                  <p className={f.muted}>
                    {p.date}
                    {p.merchant ? ` · ${p.merchant}` : ''}
                  </p>
                </div>
                <Illustration scene="splitBill" size={150} backdrop={false} />
              </div>
              <div className={f.stepTitle}>
                <AvatarStack people={avatarPeople} />
                <span className={f.muted} style={{ flex: 1 }}>
                  {sharedByLabel}
                </span>
                {p.pendingSync && <StatusPill label="Waiting to sync" tone="warning" />}
              </div>
            </HeroCard>

            <section className={f.panel}>
              <SectionTitle icon="phosphor:HandCoins" tone="income" title="Who paid" />
              <div className={f.rows}>
                {p.payers.map((payer) => (
                  <div className={f.row} key={payer.userId}>
                    <PersonAvatar
                      name={payer.name}
                      url={payer.avatarUrl}
                      avatarId={payer.avatarId}
                      size={36}
                    />
                    <span className={f.rowCopy}>
                      <strong>{payer.name}</strong>
                      <small className={f.muted}>Paid</small>
                    </span>
                    <span className={f.amount}>
                      {formatMinorSafe(payer.amountMinor, p.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className={f.panel}>
              <SectionTitle
                icon="phosphor:ChartPieSlice"
                tone="split"
                title="Each person's share"
              />
              <div className={f.rows}>
                {p.shares.map((share) => {
                  const status = shareStatusOf(share);
                  return (
                    <div className={f.row} key={share.userId}>
                      <PersonAvatar
                        name={share.name}
                        url={share.avatarUrl}
                        avatarId={share.avatarId}
                        size={36}
                      />
                      <span className={f.rowCopy}>
                        <strong>{share.name}</strong>
                        {status && <StatusPill label={status.label} tone={status.tone} />}
                      </span>
                      <span className={f.amount}>
                        {formatMinorSafe(share.amountMinor, p.currency)}
                      </span>
                    </div>
                  );
                })}
              </div>
              {p.note && (
                <p className={f.notice} data-tone="warning">
                  <EntityIcon value="phosphor:Note" size={18} color={tokens.foregroundMuted} />
                  {p.note}
                </p>
              )}
            </section>
            {!!p.items?.length && (
              <LineItemsReceipt
                title={p.itemized ? 'Who had what' : 'Items'}
                currency={p.currency}
                items={receiptItems}
                people={p.itemized ? p.shares : undefined}
              />
            )}

            {p.canManage ? (
              <div className={f.actions}>
                <Button onPress={p.onEdit} disabled={p.deleting}>
                  Edit
                </Button>
                <Button
                  variant="destructive"
                  disabled={p.deleting}
                  onPress={() => setConfirming(true)}
                >
                  {p.deleting ? 'Deleting…' : 'Delete'}
                </Button>
              </div>
            ) : p.manageHint ? (
              <p className={f.muted}>
                <EntityIcon value="phosphor:Lock" size={14} color={tokens.foregroundMuted} />{' '}
                {p.manageHint}
              </p>
            ) : null}
          </div>
          <aside className={f.stack}>
            <section className={f.panel}>
              <SectionTitle icon="phosphor:ClockCounterClockwise" tone="accent" title="History" />
              <HistoryTimeline history={p.history} currency={p.currency} />
            </section>
            {p.onOpenGroup && (
              <Button variant="outline" onPress={p.onOpenGroup}>
                Open group
              </Button>
            )}
          </aside>
        </div>
      )}
      <AlertDialog
        visible={confirming}
        onClose={() => setConfirming(false)}
        title="Delete this expense?"
        description={deleteDescription}
        confirmLabel="Delete expense"
        destructive
        onConfirm={p.onDelete}
      />
    </GroupPage>
  );
}

function SectionTitle({ icon, tone, title }: { icon: string; tone: VisualTone; title: string }) {
  const color = useToneColor();
  return (
    <div className={f.stepTitle}>
      <IconTile tone={tone} size={34}>
        <EntityIcon value={icon} size={18} color={color(tone)} />
      </IconTile>
      <h2>{title}</h2>
    </div>
  );
}

function HistoryTimeline({
  history,
  currency,
}: {
  history: ExpenseHistoryState;
  currency: string;
}) {
  const color = useToneColor();
  if (history.status === 'loading') return <ListSkeleton rows={2} />;
  if (history.status === 'offline' || !history.events.length)
    return (
      <div className={f.center}>
        <Illustration scene={history.status === 'offline' ? 'offline' : 'history'} size={150} />
        <p className={f.muted}>
          {history.status === 'offline'
            ? 'History appears when you are back online.'
            : 'No changes recorded yet.'}
        </p>
      </div>
    );
  return (
    <ol className={f.timeline}>
      {history.events.map((event) => {
        const view = formatHistoryEventView(event.kind);
        return (
          <li className={f.event} key={event.id}>
            <span className={f.rail}>
              <IconTile tone={view.tone} size={32}>
                <EntityIcon value={view.icon} size={16} color={color(view.tone)} />
              </IconTile>
            </span>
            <div className={f.eventBody}>
              <strong>
                {event.actorName} {view.verb}
              </strong>
              <small className={f.muted}>
                <time dateTime={new Date(event.createdAt).toISOString()}>
                  {new Date(event.createdAt).toLocaleString()}
                </time>{' '}
                · {event.summary}
              </small>
              <div className={f.pills}>
                {event.changes.map((change) => {
                  const pill = formatHistoryChangePill(change, currency);
                  return <StatusPill key={change.name} label={pill.label} tone={pill.tone} />;
                })}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
