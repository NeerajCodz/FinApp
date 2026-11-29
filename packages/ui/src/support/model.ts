/** Support tickets and reports: shared shapes and copy for the web and native screens. */

export type SupportTicketStatus = 'open' | 'pending' | 'resolved' | 'closed';

export type SupportTicketSummary = {
  id: string;
  number: number;
  categoryLabel: string;
  subject: string;
  status: SupportTicketStatus;
  lastMessageAt: number;
  createdAt: number;
  unread: boolean;
};

export type SupportStaffBadge = { name: string; color: string; icon: string | null };

export type SupportMessage = {
  id: string;
  author: 'user' | 'staff' | 'system';
  body: string;
  createdAt: number;
  staffBadge: SupportStaffBadge | null;
};

export type SupportTicketDetail = SupportTicketSummary & { messages: SupportMessage[] };

export type SupportOption = { value: string; label: string };

export type ReportTargetType = 'user' | 'group' | 'message' | 'bug';

export type ReportSubmission = { reason: string; description: string; username?: string };

export const supportStatusCopy: Record<
  SupportTicketStatus,
  { label: string; tone: 'accent' | 'warning' | 'positive' | 'muted' }
> = {
  open: { label: 'Waiting on support', tone: 'accent' },
  pending: { label: 'Waiting on you', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'positive' },
  closed: { label: 'Closed', tone: 'muted' },
};

export const SUPPORT_SUBJECT_MAX = 140;
export const SUPPORT_MESSAGE_MAX = 5000;
export const REPORT_DESCRIPTION_MAX = 2000;

export const supportPrivacyNote =
  'Only what you write here is shared with the Finapp team. Your transactions, balances and chats stay private.';

/** Shown on a ticket opened from a crash screen. */
export const crashTicketNote =
  'A crash report is attached: error details, app version and device type only. Add what you were doing if you can.';

export function reportTitle(type: ReportTargetType): string {
  switch (type) {
    case 'user':
      return 'Report a person';
    case 'group':
      return 'Report a group';
    case 'message':
      return 'Report a message';
    default:
      return 'Report a bug';
  }
}

/** Friendly text for the support/report error codes the backend throws. */
export function supportErrorText(cause: unknown): string {
  const text =
    cause && typeof cause === 'object' && 'data' in cause
      ? JSON.stringify((cause as { data: unknown }).data)
      : cause instanceof Error
        ? cause.message
        : String(cause);
  if (/SUPPORT_TOO_MANY_OPEN/.test(text))
    return 'You have too many open tickets. Close one you no longer need first.';
  if (/SUPPORT_CLOSED/.test(text)) return 'Support isn’t taking new tickets right now.';
  if (/SUPPORT_TICKET_CLOSED/.test(text)) return 'This ticket is closed. Open a new one instead.';
  if (/SUPPORT_TEXT_INVALID|REPORT_TEXT_INVALID/.test(text))
    return 'Add a few words before sending.';
  if (/REPORT_TARGET_NOT_FOUND/.test(text)) return 'We couldn’t find who or what you’re reporting.';
  if (/REPORT_SELF/.test(text)) return 'You can’t report yourself.';
  if (/REPORT_RATE_LIMITED/.test(text)) return 'You’ve sent a lot of reports today. Try tomorrow.';
  if (/ACCOUNT_SUSPENDED/.test(text)) return 'Your account is suspended.';
  return 'Something went wrong. Check your connection and try again.';
}

export function formatSupportTime(value: number): string {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
