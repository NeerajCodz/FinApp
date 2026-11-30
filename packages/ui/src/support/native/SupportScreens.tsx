import React from 'react';
import { View } from 'react-native';
import { CheckCircle2, Flag, LifeBuoy, Plus } from 'lucide-react-native';
import { NativeSelect } from '../../native/NativeSelect';
import { Pressable } from '../../native/Pressable';
import { Button, Input, Text, Textarea, useTheme } from '../../native';
import { SettingsScreen } from '../../finance/native/SettingsKit';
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

function useToneColors() {
  const { tokens } = useTheme();
  return {
    accent: tokens.primary,
    warning: tokens.warning,
    positive: tokens.positive,
    muted: tokens.foregroundMuted,
  } as const;
}

function StatusPill({ status }: { status: SupportTicketSummary['status'] }) {
  const tones = useToneColors();
  const copy = supportStatusCopy[status];
  return (
    <Text style={{ color: tones[copy.tone], fontWeight: '700', fontSize: 12 }}>{copy.label}</Text>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>{children}</Text>;
}

function ErrorText({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Text accessibilityRole="alert" style={{ color: tokens.destructive, fontSize: 14 }}>
      {children}
    </Text>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        borderRadius: 18,
        borderWidth: 1,
        borderColor: tokens.borderSubtle,
        backgroundColor: tokens.card,
        padding: 16,
        gap: 12,
      }}
    >
      {children}
    </View>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Text style={{ color: tokens.foregroundMuted, fontSize: 13, fontWeight: '600' }}>
      {children}
    </Text>
  );
}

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
  const { tokens } = useTheme();
  return (
    <SettingsScreen
      title="Support"
      subtitle="Talk to the Finapp team"
      onBack={onBack}
      actions={
        <Button size="sm" onPress={onNewTicket}>
          <Plus size={16} color={tokens.primaryForeground} />
          <Text
            style={{
              marginLeft: 6,
              color: tokens.primaryForeground,
              fontFamily: 'SpaceGrotesk_600SemiBold',
              fontSize: 13,
            }}
          >
            New ticket
          </Text>
        </Button>
      }
    >
      <Note>{supportPrivacyNote}</Note>
      {tickets === undefined ? (
        <View accessibilityRole="progressbar" style={{ paddingVertical: 24, alignItems: 'center' }}>
          <Note>Loading…</Note>
        </View>
      ) : tickets.length === 0 ? (
        <Card>
          <View style={{ alignItems: 'center', gap: 8, paddingVertical: 8 }}>
            <LifeBuoy size={32} color={tokens.foregroundMuted} />
            <Text style={{ color: tokens.foreground, fontWeight: '700' }}>No tickets yet</Text>
            <Text style={{ color: tokens.foregroundMuted, fontSize: 13, textAlign: 'center' }}>
              Questions, problems or ideas: open a ticket and we’ll reply here.
            </Text>
            <Button onPress={onNewTicket}>Open a ticket</Button>
          </View>
        </Card>
      ) : (
        <View style={{ gap: 8 }}>
          {tickets.map((ticket) => (
            <Pressable
              key={ticket.id}
              accessibilityRole="button"
              accessibilityLabel={`${ticket.subject}, ${supportStatusCopy[ticket.status].label}`}
              onPress={() => onOpenTicket(ticket.id)}
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: tokens.borderSubtle,
                backgroundColor: tokens.card,
                padding: 14,
                gap: 4,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text
                  numberOfLines={1}
                  style={{ color: tokens.foreground, fontWeight: '700', flex: 1 }}
                >
                  {ticket.unread ? '● ' : ''}
                  {ticket.subject}
                </Text>
                <StatusPill status={ticket.status} />
              </View>
              <Note>
                #{ticket.number} · {ticket.categoryLabel} ·{' '}
                {formatSupportTime(ticket.lastMessageAt)}
              </Note>
            </Pressable>
          ))}
        </View>
      )}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Flag size={18} color={tokens.foreground} />
          <Text style={{ color: tokens.foreground, fontWeight: '700' }}>Something wrong?</Text>
        </View>
        <Note>Report a person, a group or a bug. Reports go to our moderators.</Note>
        <Button variant="outline" size="sm" onPress={onReport} style={{ alignSelf: 'flex-start' }}>
          Report a problem
        </Button>
      </Card>
    </SettingsScreen>
  );
}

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
  const { tokens } = useTheme();
  const ready = Boolean(category && subject.trim() && message.trim());
  return (
    <SettingsScreen title="New ticket" subtitle="We usually reply within a day" onBack={onBack}>
      <Card>
        <FieldLabel>Topic</FieldLabel>
        <NativeSelect
          hideLabel
          label="Topic"
          value={category}
          options={(categories ?? []).map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          onChange={setCategory}
        />
        <FieldLabel>Subject</FieldLabel>
        <Input
          value={subject}
          maxLength={SUPPORT_SUBJECT_MAX}
          placeholder="A short summary"
          onChangeText={setSubject}
        />
        <FieldLabel>What’s going on?</FieldLabel>
        <Textarea
          value={message}
          maxLength={SUPPORT_MESSAGE_MAX}
          placeholder="Steps, what you expected, what happened. Please don’t include passwords or card numbers."
          onChangeText={setMessage}
          style={{ minHeight: 160 }}
        />
        <Text style={{ alignSelf: 'flex-end', color: tokens.foregroundMuted, fontSize: 12 }}>
          {message.length}/{SUPPORT_MESSAGE_MAX}
        </Text>
        {linkedCrash ? <Note>{crashTicketNote}</Note> : null}
        <Note>{supportPrivacyNote}</Note>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          disabled={!ready || busy}
          style={{ alignSelf: 'flex-start' }}
          onPress={async () => {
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
          {busy ? 'Sending…' : 'Send to support'}
        </Button>
      </Card>
    </SettingsScreen>
  );
}

function Badge({ badge }: { badge: SupportStaffBadge }) {
  return (
    <Text style={{ color: badge.color, fontWeight: '700', fontSize: 12 }}>
      {badge.icon ? `${badge.icon} ` : ''}
      {badge.name}
    </Text>
  );
}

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
  const { tokens } = useTheme();
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  if (!ticket)
    return (
      <SettingsScreen title="Ticket" onBack={onBack}>
        <Note>
          {ticket === undefined ? 'Loading…' : 'This ticket doesn’t exist or isn’t yours.'}
        </Note>
      </SettingsScreen>
    );
  return (
    <SettingsScreen
      title={ticket.subject}
      subtitle={`#${ticket.number} · ${ticket.categoryLabel}`}
      onBack={onBack}
      actions={<StatusPill status={ticket.status} />}
    >
      <View style={{ gap: 10 }}>
        {ticket.messages.map((message) => (
          <View
            key={message.id}
            style={{
              alignSelf:
                message.author === 'user'
                  ? 'flex-end'
                  : message.author === 'system'
                    ? 'center'
                    : 'flex-start',
              maxWidth: '92%',
              borderRadius: 16,
              padding: 12,
              gap: 4,
              backgroundColor:
                message.author === 'user'
                  ? tokens.surfaceRaised
                  : message.author === 'system'
                    ? 'transparent'
                    : tokens.card,
              borderWidth: 1,
              borderColor: tokens.borderSubtle,
            }}
          >
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {message.author === 'staff' && message.staffBadge ? (
                <Badge badge={message.staffBadge} />
              ) : message.author === 'user' ? (
                <Note>You</Note>
              ) : null}
              <Note>{formatSupportTime(message.createdAt)}</Note>
            </View>
            <Text style={{ color: tokens.foreground }}>{message.body}</Text>
          </View>
        ))}
      </View>
      {ticket.status === 'closed' ? (
        <Note>This ticket is closed. Open a new one if you need more help.</Note>
      ) : (
        <Card>
          <Textarea
            value={text}
            maxLength={SUPPORT_MESSAGE_MAX}
            placeholder="Write a reply"
            accessibilityLabel="Your reply"
            onChangeText={setText}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button
              disabled={!text.trim() || busy}
              onPress={async () => {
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
          </View>
        </Card>
      )}
    </SettingsScreen>
  );
}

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
  targetLabel?: string;
  askUsername?: boolean;
  reasons: SupportOption[] | undefined;
  onBack?: () => void;
  onChangeType?: (type: ReportTargetType) => void;
  onSubmit: (input: ReportSubmission) => Promise<unknown>;
  onDone?: () => void;
}) {
  const { tokens } = useTheme();
  const [reason, setReason] = React.useState(targetType === 'bug' ? 'bug' : '');
  const [description, setDescription] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  React.useEffect(() => setReason(targetType === 'bug' ? 'bug' : ''), [targetType]);
  const ready = Boolean(reason && description.trim() && (!askUsername || username.trim()));
  if (sent)
    return (
      <SettingsScreen title={reportTitle(targetType)} onBack={onBack}>
        <Card>
          <View style={{ alignItems: 'center', gap: 8, paddingVertical: 8 }}>
            <CheckCircle2 size={36} color={tokens.positive} />
            <Text style={{ color: tokens.foreground, fontWeight: '700' }}>
              Thanks for letting us know
            </Text>
            <Text style={{ color: tokens.foregroundMuted, fontSize: 13, textAlign: 'center' }}>
              Our moderators will review it. We may follow up by notification.
            </Text>
            {onDone ? <Button onPress={onDone}>Done</Button> : null}
          </View>
        </Card>
      </SettingsScreen>
    );
  return (
    <SettingsScreen
      title={reportTitle(targetType)}
      subtitle={targetLabel ? `Reporting ${targetLabel}` : undefined}
      onBack={onBack}
    >
      <Card>
        {onChangeType ? (
          <View style={{ gap: 6 }}>
            <FieldLabel>What are you reporting?</FieldLabel>
            <NativeSelect
              hideLabel
              label="What are you reporting?"
              value={targetType}
              options={[
                { value: 'user', label: 'A person' },
                { value: 'bug', label: 'A bug' },
              ]}
              onChange={(next) => onChangeType(next as ReportTargetType)}
            />
          </View>
        ) : null}
        {askUsername ? (
          <View style={{ gap: 6 }}>
            <FieldLabel>Their username</FieldLabel>
            <Input
              value={username}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="@username"
              onChangeText={setUsername}
            />
          </View>
        ) : null}
        <View style={{ gap: 6 }}>
          <FieldLabel>Reason</FieldLabel>
          <NativeSelect
            hideLabel
            label="Reason"
            value={reason}
            options={(reasons ?? []).map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            onChange={setReason}
          />
        </View>
        <View style={{ gap: 6 }}>
          <FieldLabel>{targetType === 'bug' ? 'What happened?' : 'Tell us more'}</FieldLabel>
          <Textarea
            value={description}
            maxLength={REPORT_DESCRIPTION_MAX}
            onChangeText={setDescription}
            style={{ minHeight: 160 }}
          />
          <Text style={{ alignSelf: 'flex-end', color: tokens.foregroundMuted, fontSize: 12 }}>
            {description.length}/{REPORT_DESCRIPTION_MAX}
          </Text>
        </View>
        <Note>
          Your report is private and stored encrypted. The person you report isn’t told who sent it.
        </Note>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          variant="destructive"
          disabled={!ready || busy}
          style={{ alignSelf: 'flex-start' }}
          onPress={async () => {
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
          {busy ? 'Sending…' : 'Send report'}
        </Button>
      </Card>
    </SettingsScreen>
  );
}

export function StaffRoleBadge({ badge }: { badge: SupportStaffBadge }) {
  return <Badge badge={badge} />;
}
