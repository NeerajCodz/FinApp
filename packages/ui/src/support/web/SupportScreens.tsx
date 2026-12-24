'use client';

import React from 'react';
import { CheckCircle2, Flag, LifeBuoy, Plus } from 'lucide-react';
import { Button, Input } from '../../web';
import { SettingsShell } from '../../finance/web/SettingsKit';
import {
  formatSupportTime,
  REPORT_DESCRIPTION_MAX,
  reportTitle,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_SUBJECT_MAX,
  supportErrorText,
  supportPrivacyNote,
  crashTicketNote,
  supportStatusCopy,
  type ReportSubmission,
  type ReportTargetType,
  type SupportOption,
  type SupportStaffBadge,
  type SupportTicketDetail,
  type SupportTicketSummary,
} from '../model';
import styles from './Support.module.css';

function StatusPill({ status }: { status: SupportTicketSummary['status'] }) {
  const copy = supportStatusCopy[status];
  return (
    <span className={styles.status} data-tone={copy.tone}>
      {copy.label}
    </span>
  );
}

function StaffBadge({ badge }: { badge: SupportStaffBadge }) {
  return (
    <span className={styles.badge} style={{ color: badge.color }}>
      {badge.icon ? <span aria-hidden>{badge.icon}</span> : null}
      {badge.name}
    </span>
  );
}

/** Your support tickets, with entry points to open a ticket or file a report. */
export function SupportHomeScreen({
  tickets,
  onBack,
  onNewTicket,
  onOpenTicket,
  onReport,
}: {
  tickets: SupportTicketSummary[] | undefined;
  onBack?: () => void;
  onNewTicket: () => void;
  onOpenTicket: (id: string) => void;
  onReport: () => void;
}) {
  return (
    <SettingsShell
      title="Support"
      subtitle="Talk to the Finapp team"
      onBack={onBack}
      actions={
        <Button size="sm" onPress={onNewTicket}>
          <Plus size={16} aria-hidden /> New ticket
        </Button>
      }
    >
      <div className={styles.stack}>
        <p className={styles.note}>{supportPrivacyNote}</p>
        {tickets === undefined ? (
          <div className={styles.empty} role="status">
            Loading…
          </div>
        ) : tickets.length === 0 ? (
          <div className={styles.card}>
            <div className={styles.done}>
              <LifeBuoy size={32} aria-hidden />
              <strong>No tickets yet</strong>
              <p className={styles.note}>
                Questions, problems or ideas: open a ticket and we’ll reply here.
              </p>
              <Button onPress={onNewTicket}>Open a ticket</Button>
            </div>
          </div>
        ) : (
          <ul className={styles.list}>
            {tickets.map((ticket) => (
              <li key={ticket.id}>
                <button
                  type="button"
                  className={styles.ticket}
                  onClick={() => onOpenTicket(ticket.id)}
                >
                  <strong>
                    {ticket.unread ? (
                      <>
                        <span className={styles.unread} aria-hidden="true" />
                        <span className={styles.srOnly}>New reply: </span>
                      </>
                    ) : null}
                    {ticket.subject}
                  </strong>
                  <StatusPill status={ticket.status} />
                  <small>
                    #{ticket.number} · {ticket.categoryLabel} ·{' '}
                    {formatSupportTime(ticket.lastMessageAt)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className={styles.card}>
          <div className={styles.actions}>
            <Flag size={18} aria-hidden />
            <strong>Something wrong?</strong>
          </div>
          <p className={styles.note}>
            Report a person, a group or a bug. Reports go to our moderators.
          </p>
          <div>
            <Button variant="outline" size="sm" onPress={onReport}>
              Report a problem
            </Button>
          </div>
        </div>
      </div>
    </SettingsShell>
  );
}

/** Open a ticket: category, subject and the first message. */
export function SupportNewTicketScreen({
  categories,
  onBack,
  onSubmit,
  initialCategory = '',
  initialSubject = '',
  linkedCrash = false,
}: {
  categories: SupportOption[] | undefined;
  /** Prefill (a ticket opened from a crash screen: category `bug`). */
  initialCategory?: string;
  initialSubject?: string;
  /** The ticket carries a crash report; say so. */
  linkedCrash?: boolean;
  onBack?: () => void;
  onSubmit: (input: { category: string; subject: string; message: string }) => Promise<unknown>;
}) {
  const [category, setCategory] = React.useState(initialCategory);
  const [subject, setSubject] = React.useState(initialSubject);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const ready = category && subject.trim() && message.trim();
  return (
    <SettingsShell title="New ticket" subtitle="We usually reply within a day" onBack={onBack}>
      <form
        className={styles.card}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setError('');
          try {
            await onSubmit({ category, subject: subject.trim(), message: message.trim() });
          } catch (cause) {
            setError(supportErrorText(cause));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className={styles.field}>
          <span>Topic</span>
          <select
            className={styles.select}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">Choose a topic</option>
            {(categories ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Subject</span>
          <Input
            value={subject}
            maxLength={SUPPORT_SUBJECT_MAX}
            placeholder="A short summary"
            onChangeText={setSubject}
          />
        </label>
        <label className={styles.field}>
          <span>What’s going on?</span>
          <textarea
            className={styles.textarea}
            value={message}
            maxLength={SUPPORT_MESSAGE_MAX}
            placeholder="Steps, what you expected, what happened. Please don’t include passwords or card numbers."
            onChange={(event) => setMessage(event.target.value)}
          />
          <small className={styles.counter}>
            {message.length}/{SUPPORT_MESSAGE_MAX}
          </small>
        </label>
        {linkedCrash ? <p className={styles.note}>{crashTicketNote}</p> : null}
        <p className={styles.note}>{supportPrivacyNote}</p>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" disabled={!ready || busy}>
            {busy ? 'Sending…' : 'Send to support'}
          </Button>
        </div>
      </form>
    </SettingsShell>
  );
}

/** A ticket thread: messages with staff role badges, a reply box and close. */
export function SupportTicketScreen({
  ticket,
  onBack,
  onReply,
  onCloseTicket,
}: {
  ticket: SupportTicketDetail | null | undefined;
  onBack?: () => void;
  onReply: (message: string) => Promise<unknown>;
  onCloseTicket: () => Promise<unknown>;
}) {
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (ticket === undefined)
    return (
      <SettingsShell title="Ticket" onBack={onBack}>
        <div className={styles.empty} role="status">
          Loading…
        </div>
      </SettingsShell>
    );
  if (ticket === null)
    return (
      <SettingsShell title="Ticket" onBack={onBack}>
        <div className={styles.empty}>This ticket doesn’t exist or isn’t yours.</div>
      </SettingsShell>
    );
  const closed = ticket.status === 'closed';
  return (
    <SettingsShell
      title={ticket.subject}
      subtitle={`#${ticket.number} · ${ticket.categoryLabel}`}
      onBack={onBack}
      actions={<StatusPill status={ticket.status} />}
    >
      <div className={styles.stack}>
        <div className={styles.thread}>
          {ticket.messages.map((message) => (
            <article key={message.id} className={styles.message} data-author={message.author}>
              <header>
                {message.author === 'staff' && message.staffBadge ? (
                  <StaffBadge badge={message.staffBadge} />
                ) : message.author === 'user' ? (
                  <span>You</span>
                ) : null}
                <span>{formatSupportTime(message.createdAt)}</span>
              </header>
              <p>{message.body}</p>
            </article>
          ))}
        </div>
        {closed ? (
          <p className={styles.note}>
            This ticket is closed. Open a new one if you need more help.
          </p>
        ) : (
          <form
            className={styles.card}
            onSubmit={async (event) => {
              event.preventDefault();
              if (!text.trim() || busy) return;
              setBusy(true);
              setError('');
              try {
                await onReply(text.trim());
                setText('');
              } catch (cause) {
                setError(supportErrorText(cause));
              } finally {
                setBusy(false);
              }
            }}
          >
            <textarea
              className={styles.textarea}
              style={{ minHeight: 100 }}
              aria-label="Your reply"
              placeholder="Write a reply"
              value={text}
              maxLength={SUPPORT_MESSAGE_MAX}
              onChange={(event) => setText(event.target.value)}
            />
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
            <div className={styles.actions}>
              <Button type="submit" disabled={!text.trim() || busy}>
                {busy ? 'Sending…' : 'Reply'}
              </Button>
              <Button
                variant="ghost"
                onPress={async () => {
                  try {
                    await onCloseTicket();
                  } catch (cause) {
                    setError(supportErrorText(cause));
                  }
                }}
              >
                Close ticket
              </Button>
            </div>
          </form>
        )}
      </div>
    </SettingsShell>
  );
}

/** Report a person, a group, a message or a bug. */
export function ReportScreen({
  targetType,
  targetLabel,
  askUsername = false,
  reasons,
  onBack,
  onChangeType,
  onSubmit,
  onDone,
}: {
  targetType: ReportTargetType;
  /** Who or what is being reported ("@sam", "Trip to Goa"), when known. */
  targetLabel?: string;
  /** Ask for the username (reporting a person from the support page). */
  askUsername?: boolean;
  reasons: SupportOption[] | undefined;
  onBack?: () => void;
  /** Lets the person switch between person/group/bug when nothing is preselected. */
  onChangeType?: (type: ReportTargetType) => void;
  onSubmit: (input: ReportSubmission) => Promise<unknown>;
  onDone?: () => void;
}) {
  const [reason, setReason] = React.useState(targetType === 'bug' ? 'bug' : '');
  const [description, setDescription] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  React.useEffect(() => setReason(targetType === 'bug' ? 'bug' : ''), [targetType]);
  const ready = reason && description.trim() && (!askUsername || username.trim());
  if (sent)
    return (
      <SettingsShell title={reportTitle(targetType)} onBack={onBack}>
        <div className={styles.card}>
          <div className={styles.done}>
            <CheckCircle2 size={36} aria-hidden />
            <strong>Thanks for letting us know</strong>
            <p className={styles.note}>
              Our moderators will review it. We may follow up by notification.
            </p>
            {onDone ? <Button onPress={onDone}>Done</Button> : null}
          </div>
        </div>
      </SettingsShell>
    );
  return (
    <SettingsShell
      title={reportTitle(targetType)}
      subtitle={targetLabel ? `Reporting ${targetLabel}` : undefined}
      onBack={onBack}
    >
      <form
        className={styles.card}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!ready || busy) return;
          setBusy(true);
          setError('');
          try {
            await onSubmit({
              reason,
              description: description.trim(),
              ...(askUsername ? { username: username.trim().replace(/^@+/, '') } : {}),
            });
            setSent(true);
          } catch (cause) {
            setError(supportErrorText(cause));
          } finally {
            setBusy(false);
          }
        }}
      >
        {onChangeType ? (
          <label className={styles.field}>
            <span>What are you reporting?</span>
            <select
              className={styles.select}
              value={targetType}
              onChange={(event) => onChangeType(event.target.value as ReportTargetType)}
            >
              <option value="user">A person</option>
              <option value="bug">A bug</option>
            </select>
          </label>
        ) : null}
        {askUsername ? (
          <label className={styles.field}>
            <span>Their username</span>
            <Input value={username} placeholder="@username" onChangeText={setUsername} />
          </label>
        ) : null}
        <label className={styles.field}>
          <span>Reason</span>
          <select
            className={styles.select}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            <option value="">Choose a reason</option>
            {(reasons ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>{targetType === 'bug' ? 'What happened?' : 'Tell us more'}</span>
          <textarea
            className={styles.textarea}
            value={description}
            maxLength={REPORT_DESCRIPTION_MAX}
            onChange={(event) => setDescription(event.target.value)}
          />
          <small className={styles.counter}>
            {description.length}/{REPORT_DESCRIPTION_MAX}
          </small>
        </label>
        <p className={styles.note}>
          Your report is private and stored encrypted. The person you report isn’t told who sent it.
        </p>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" variant="destructive" disabled={!ready || busy}>
            {busy ? 'Sending…' : 'Send report'}
          </Button>
        </div>
      </form>
    </SettingsShell>
  );
}

/** A staff role badge for public profiles. */
export function StaffRoleBadge({ badge }: { badge: SupportStaffBadge }) {
  return (
    <span
      className={styles.badge}
      style={{ color: badge.color, fontSize: 12 }}
      title="Finapp staff"
    >
      {badge.icon ? <span aria-hidden>{badge.icon}</span> : null}
      {badge.name}
    </span>
  );
}
