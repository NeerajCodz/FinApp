/**
 * Turns Convex error codes (which arrive wrapped in request metadata, e.g.
 * "[CONVEX M(groups/mutations:updateExpense)] ... Uncaught Error: TRANSACTION_CHANGED") and
 * structured `ConvexError({ code, message })` objects into plain sentences people can act on.
 * Pure, so the sync engines and screens on both platforms share it.
 */
const messages = {
  // Core sync & group ledger errors (keep exact copy for conflict & default handling)
  TRANSACTION_CHANGED:
    'Someone else changed this expense. Review the latest version and try again.',
  INSUFFICIENT_PERMISSION: 'You no longer have permission to make this change.',
  SETTLEMENT_EXCEEDS_BALANCE: 'This payment is more than what is currently owed.',
  OUTSTANDING_BALANCE: 'Settle the outstanding balance in this group first.',
  NOT_MEMBER: 'You are no longer a member of this group.',
  INVALID_SPLIT: 'The split no longer adds up to the total.',
  ITEMS_TOTAL_MISMATCH: 'The line items no longer add up to the total.',
  INVALID_ITEMS: 'One of the line items is not valid.',
  GROUP_ARCHIVED: 'This group was archived, so it can no longer change.',
  GROUP_UNAVAILABLE: 'This group is no longer available.',
  CURRENCY_MISMATCH: 'The account currency does not match the group currency.',
  INVALID_CATEGORY: 'That category is no longer available.',
  INVALID_ACCOUNT: 'That account is no longer available.',
  AUTH_REQUIRED: 'Sign in again to sync this change.',

  // Client offline sync & device errors
  SYNC_FAILED: 'Could not sync your changes right now. Check your connection and try again.',
  LOCAL_STORAGE_FAILED: 'Could not read local offline data on this device. Refresh or try again.',
  SYNC_OFFLINE: 'You are offline. Reconnect to the internet and try again.',
  SYNC_PARENT_PENDING:
    'This item is still waiting for its parent record to sync. Try again in a moment.',
  RANGE_SYNC_FAILED: 'Could not load older history right now. Check your connection and try again.',
  UPLOAD_FAILED: 'The upload did not finish. Check your connection and try again.',
  CAMERA_PERMISSION:
    'Camera access is turned off. Allow camera permission in settings to continue.',

  // AI & BYOK errors (aligned with convex/ai/errors.ts)
  AI_NOT_CONFIGURED: 'AI features are not set up on this server yet.',
  AI_DISABLED: 'FinAI is turned off. Turn it on in Settings → AI → FinAI.',
  AI_KEY_INVALID:
    'Your API key was rejected by the provider. Check it in Settings → AI → API keys.',
  AI_KEYS_NOT_CONFIGURED: 'API key storage is not set up on this server yet.',
  AI_KEY_CORRUPT: 'This saved API key could not be read. Remove it and add it again.',
  AI_RATE_LIMITED: 'You have reached today’s limit for this AI feature. Try again tomorrow.',
  AI_BUSY: 'The AI service is busy right now. Try again in a moment.',
  AI_UNAVAILABLE: 'The AI service is unavailable right now. Try again in a moment.',
  AI_TIMEOUT: 'The AI service took too long to answer. Try again.',
  AI_BLOCKED: 'The AI service declined to process this request.',
  AI_TRUNCATED: 'The AI answer was cut short. Try again.',
  AI_BAD_RESPONSE: 'The AI service returned something unexpected. Try again.',
  AI_REQUEST_REJECTED: 'The AI service rejected the request.',
  INVALID_IMAGE: 'Choose a JPEG, PNG, WebP, or HEIC image up to 8 MB.',
  INVALID_UPLOAD_TICKET: 'This upload expired. Choose the image again.',
  RECEIPT_UNREADABLE: 'We couldn’t find a total on this image. Try a clearer photo.',
  INVALID_KEY: 'Paste the full API key without extra spaces.',
  INVALID_MODEL: 'Enter a valid model ID and try again.',
  INVALID_BASE_URL: 'Enter a valid HTTPS base URL and try again.',
  TOO_MANY_KEYS: 'You can save up to 10 API keys. Remove one before adding another.',
  UNKNOWN_PROVIDER: 'Choose a supported AI provider and try again.',

  // Accounts, categories, transactions, goals, recurring, trash
  ACCOUNT_ARCHIVED: 'This account is archived. Restore it before making changes.',
  ACCOUNT_CURRENCY_IN_USE: 'This account currency cannot be changed while transactions use it.',
  ACCOUNT_EXISTS: 'An account with those details already exists.',
  ACCOUNT_IN_TRASH: 'Restore this account from Trash first.',
  ACCOUNT_IN_USE_BY_GROUP_EXPENSE:
    'This account is linked to a group expense and cannot be removed yet.',
  ACCOUNT_SUSPENDED: 'This account is suspended. Contact support for help.',
  ACCOUNT_UNAVAILABLE: 'That account is no longer available. Choose another account.',
  CATEGORY_REQUIRED_FOR_TYPE_CHANGE:
    'Choose a matching category before changing this transaction type.',
  CATEGORY_TRASH_IN_PROGRESS: 'This category is being moved to Trash. Try again shortly.',
  DEFAULT_CURRENCY_REQUIRED: 'Set a default currency before continuing.',
  INVALID_AMOUNT: 'Enter a valid amount greater than zero.',
  INVALID_CURRENCY: 'Choose a valid currency code and try again.',
  INVALID_DATE: 'Choose a valid date and try again.',
  INVALID_DATE_RANGE: 'Check the start and end dates and try again.',
  INVALID_GOAL: 'Check the goal name, target amount, and dates, then try again.',
  INVALID_RECURRENCE: 'Choose a valid repeat schedule and try again.',
  INVALID_RECURRING_RULE: 'Check the recurring schedule details and try again.',
  INVALID_TRANSACTION: 'Check the transaction details and try again.',
  MISSING_AMOUNT: 'Enter an amount before saving.',
  NO_ACCOUNT_IN_CURRENCY: 'Create an account in this currency before recording this transaction.',
  NOTE_TOO_LONG: 'That note is too long. Shorten it and try again.',
  NOTHING_OWED: 'There is no remaining balance to settle.',
  MANUAL_SPLIT_REQUIRED: 'Enter the split amounts manually before saving.',
  SYSTEM_CATEGORY: 'Built-in categories cannot be deleted.',
  TRANSACTION_UNAVAILABLE: 'This transaction is no longer available.',
  NOT_FOUND: 'That item could not be found. It may have already been removed.',
  IN_TRASH: 'This item is in Trash. Restore it before editing.',
  NOT_IN_TRASH: 'That item is no longer in Trash.',
  PURGE_IN_PROGRESS: 'Permanent deletion is already in progress. Try again shortly.',
  TRASH_EMPTY_IN_PROGRESS: 'Trash is still being emptied. Try again shortly.',
  INCOMPLETE_GROUP_SPLITS: 'Some group expenses have not finished loading yet. Sync and try again.',
  INCOMPLETE_GROUP_SETTLEMENTS:
    'Some group settlements have not finished loading yet. Sync and try again.',

  // Groups, social, invites, messaging
  ALREADY_FRIENDS: 'You are already connected with this person.',
  ALREADY_MEMBER: 'This person is already a member of the group.',
  CANNOT_CHANGE_OWN_OWNER_ROLE: 'Transfer group ownership before changing your own role.',
  CANNOT_FRIEND_SELF: 'You cannot send a friend request to yourself.',
  CANNOT_MESSAGE_SELF: 'You cannot start a direct message with yourself.',
  CANNOT_REMOVE_OWNER: 'Transfer group ownership before removing the owner.',
  CONVERSATION_NOT_FOUND: 'This conversation could not be found.',
  CONVERSATION_UNAVAILABLE: 'This conversation is no longer available.',
  FRIENDSHIP_REQUIRED: 'Connect as friends first to do that.',
  FRIEND_REQUESTS_OFF: 'This person is not accepting friend requests right now.',
  GROUP_NOT_FOUND: 'This group could not be found.',
  INVALID_CHAT_TEXT: 'Enter a message before sending.',
  INVALID_GROUP: 'Enter a valid group name and try again.',
  INVALID_GROUP_COLOR: 'Choose a valid group color and try again.',
  INVALID_GROUP_ICON: 'Choose a valid group icon and try again.',
  INVALID_MESSAGE_RETENTION: 'Choose a valid message retention period.',
  INVALID_NUDGE_TARGET: 'Choose a valid group member to nudge.',
  INVALID_OWNER: 'Choose another group member to transfer ownership to.',
  INVALID_VOICE_MESSAGE: 'This voice message could not be sent. Record it again.',
  INVITATION_NOT_FOUND: 'This invitation link is invalid or has expired.',
  MESSAGE_UNAVAILABLE: 'This message is no longer available.',
  NOT_FRIENDS: 'You must be friends with this person to do that.',
  OWNER_CANNOT_LEAVE: 'Transfer group ownership before leaving this group.',
  PIN_LIMIT_REACHED: 'You have reached the pin limit. Unpin a message first.',
  SELF_INVITE: 'You cannot invite yourself to a group.',
  TEXT_TOO_LONG: 'That text is too long. Shorten it and try again.',
  USER_UNAVAILABLE: 'That person could not be found.',
  ATTACHMENTS_DISABLED: 'Attachments are turned off for this conversation.',
  ATTACHMENT_NOT_FOUND: 'That attachment is no longer available.',
  TOO_MANY_ATTACHMENTS: 'You have reached the attachment limit for this message.',
  BILL_IMAGE_ALREADY_ATTACHED: 'This bill photo is already attached.',
  IMAGE_ALREADY_ATTACHED: 'This image is already attached.',
  VOICE_ALREADY_ATTACHED: 'This voice recording is already attached.',

  // Auth, profile, security, MFA, sessions
  AVATAR_GENDER_MISMATCH: 'That avatar does not match the selected profile style.',
  AVATAR_TOO_LARGE: 'That image is too large. Choose a smaller photo and try again.',
  AVATAR_UNSUPPORTED_TYPE: 'Choose a JPEG, PNG, or WebP image for your profile photo.',
  AVATAR_UPLOAD_MISSING: 'Your uploaded photo could not be found. Try uploading it again.',
  CHALLENGE_EXPIRED: 'That verification code expired. Request a new one and try again.',
  CURRENT_SESSION: 'You cannot sign out your current session from here. Use Sign out instead.',
  EMAIL_NOT_VERIFIED: 'Verify your email address before continuing.',
  EMAIL_UNAVAILABLE: 'That email address is not available.',
  INVALID_ACCENT: 'Choose a valid accent color and try again.',
  INVALID_AVATAR: 'Choose a valid profile photo and try again.',
  INVALID_BIO: 'Shorten your bio and try again.',
  INVALID_CODE: 'That code didn’t work. Check it and try again.',
  INVALID_CREDENTIALS: 'Check your email and password and try again.',
  INVALID_EMAIL: 'Enter a valid email address and try again.',
  INVALID_GENDER: 'Choose a valid option and try again.',
  INVALID_PHONE: 'Enter a valid phone number and try again.',
  INVALID_PROFILE: 'Check your profile details and try again.',
  INVALID_TIMEZONE: 'Choose a valid time zone and try again.',
  INVALID_USERNAME: 'Usernames must be 3–32 lowercase letters, numbers, or underscores.',
  MFA_UNAVAILABLE: 'Two-factor authentication is unavailable right now. Try again shortly.',
  PASSWORD_TOO_SHORT: 'Choose a longer password and try again.',
  PHONE_UNVERIFIED: 'Verify your phone number before continuing.',
  SESSION_NOT_FOUND: 'That session has already ended.',
  TOTP_ALREADY_ON: 'Authenticator app protection is already turned on.',
  TOTP_ENROLLMENT_CHANGED: 'Your authenticator setup changed. Start setup again.',
  TOTP_NOT_STARTED: 'Start authenticator setup first before verifying a code.',
  TWO_FACTOR_RATE_LIMITED: 'Too many verification attempts. Wait a moment and try again.',
  TWO_FACTOR_VERIFICATION_REQUIRED:
    'Verify with a security code before turning off two-factor sign-in.',
  USERNAME_RESERVED: 'That username is reserved. Choose a different one.',
  USERNAME_TAKEN: 'That username is already taken. Try another one.',
  USERNAME_UNAVAILABLE: 'That username is not available.',
  VERIFIED_EMAIL_REQUIRED: 'Verify your email address before enabling this setting.',

  // Developer, MCP, API tokens, lists, support, imports
  APP_NOT_FOUND: 'That connected app could not be found.',
  CLIENT_NOT_FOUND: 'That OAuth client could not be found.',
  GRANT_NOT_FOUND: 'That connection has already been revoked.',
  INVALID_APP_NAME: 'Enter a valid app name and try again.',
  INVALID_REDIRECT_URI: 'Enter a valid redirect URI and try again.',
  INVALID_REDIRECT_URIS: 'Check the redirect URIs and try again.',
  INVALID_SCOPE: 'One of the requested permissions is not valid.',
  INVALID_TOKEN_NAME: 'Enter a valid token name and try again.',
  LIMIT_EXCEEDED: 'You have reached the limit for this action. Try again later.',
  SCOPE_UNAVAILABLE: 'That permission scope is not available.',
  TOKEN_NOT_FOUND: 'That API token could not be found.',
  TOKEN_REVOKED: 'That API token has already been revoked.',
  TOKEN_NOT_ACTIVE: 'This API key is expired or revoked.',
  TOO_MANY_APPS: 'You have reached the maximum number of apps. Remove one first.',
  TOO_MANY_CLIENTS: 'You have reached the maximum number of clients. Remove one first.',
  TOO_MANY_TOKENS: 'You have reached the maximum number of API tokens. Revoke one first.',
  WEBHOOKS_NOT_CONFIGURED: 'Webhooks are not configured on this server yet.',
  LIST_NAME_REQUIRED: 'Enter a name for this list before saving.',
  LIST_DESCRIPTION_TOO_LONG:
    'Shorten the list description to 240 characters or fewer and try again.',
  INVALID_LIST_ICON: 'Choose a valid list icon and try again.',
  INVALID_LIST_COLOR: 'Choose a valid list color and try again.',
  INVALID_LINK_EXPIRY: 'Choose a future expiration date for this link and try again.',
  LIST_NOT_FOUND_OR_ACCESS_DENIED: 'This list could not be found or you do not have access.',
  LIST_LINK_INVALID: 'This shared list link is no longer valid.',
  LIST_LINK_NOT_FOUND: 'This shared list link could not be found.',
  LIST_MUST_HAVE_AN_OWNER: 'Assign another owner before removing the last owner.',
  LIST_TOO_MANY_RECIPIENTS: 'This list has reached its recipient limit.',
  LIST_TOO_MANY_TRANSACTIONS: 'This list has reached its transaction limit.',
  DUPLICATE_LIST_TRANSACTION: 'That transaction is already in this list.',
  INVALID_LIST_RECIPIENT: 'Enter a valid email address or username and try again.',
  LIST_RECIPIENT_NOT_FOUND: 'That person could not be found. Check the username and try again.',
  LIST_TRANSACTION_UNAVAILABLE:
    'One of the selected transactions is no longer available. Refresh and try again.',
  INVALID_LIST_TRANSACTION: 'One of the selected transactions is not valid. Refresh and try again.',
  LIST_ITEM_NOT_FOUND: 'That transaction is no longer in this list.',
  OWNER_MUST_LEAVE_LIST_TO_REMOVE: 'List owners must leave the list or move it to Trash instead.',
  CREATOR_ROLE_LOCKED: 'The list creator’s owner role cannot be changed or removed.',
  USE_LIST_LEAVE_ACTION: 'Use Leave list to remove yourself from this list.',
  SUPPORT_TICKET_NOT_FOUND: 'This support ticket could not be found.',
  SPREADSHEET_TOO_LARGE: 'That spreadsheet is too large to import. Split it into smaller files.',
  INVALID_SPREADSHEET: 'We could not read that spreadsheet. Check the file format and try again.',
} as const;

export type KnownSyncErrorCode = keyof typeof messages;

const knownCodes = Object.keys(messages) as KnownSyncErrorCode[];
const codePatterns = new Map<KnownSyncErrorCode, RegExp>(
  knownCodes.map((code) => [code, new RegExp(`\\b${code}\\b`)]),
);
const messageToCode = new Map<string, KnownSyncErrorCode>(
  knownCodes.map((code) => [messages[code], code]),
);

const RAW_BACKEND_PATTERN =
  /\[CONVEX\b|\[Request ID:|Uncaught Error:|Server Error\b|\bat\s+\S+\s*\(/i;
const SCREAMING_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,}$/;

function extractErrorData(error: unknown): unknown {
  if (!error || typeof error !== 'object' || !('data' in error)) return undefined;
  return (error as { data?: unknown }).data;
}

function isSafeHumanMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (SCREAMING_CODE_PATTERN.test(trimmed)) return false;
  if (RAW_BACKEND_PATTERN.test(trimmed)) return false;
  return true;
}

function matchCodeInText(text: string): KnownSyncErrorCode | null {
  const exact = messageToCode.get(text);
  if (exact) return exact;
  for (const code of knownCodes) {
    if (codePatterns.get(code)!.test(text)) return code;
  }
  return null;
}

/**
 * Finds a known error code anywhere in an error, structured `ConvexError({ code, message })`
 * payload, or message string. Already-readable messages (as stored on outbox entries) map back
 * to their code too.
 */
export function syncErrorCode(error: unknown): KnownSyncErrorCode | null {
  const data = extractErrorData(error);
  if (typeof data === 'string') {
    const fromData = matchCodeInText(data);
    if (fromData) return fromData;
  } else if (data && typeof data === 'object') {
    const candidate = (data as { code?: unknown }).code;
    if (typeof candidate === 'string' && candidate in messages) {
      return candidate as KnownSyncErrorCode;
    }
    const dataMessage = (data as { message?: unknown }).message;
    if (typeof dataMessage === 'string') {
      const fromDataMessage = matchCodeInText(dataMessage);
      if (fromDataMessage) return fromDataMessage;
    }
  }

  const text =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  return matchCodeInText(text);
}

/**
 * A readable sentence for a sync, mutation, or structured ConvexError failure, or `fallback`
 * for unknown errors. Never returns raw Convex request metadata or uppercase error codes.
 */
export function describeSyncError(
  error: unknown,
  fallback = 'This change could not sync.',
): string {
  const code = syncErrorCode(error);
  if (code) return messages[code];

  const data = extractErrorData(error);
  if (data && typeof data === 'object') {
    const structuredMessage = (data as { message?: unknown }).message;
    if (typeof structuredMessage === 'string' && isSafeHumanMessage(structuredMessage)) {
      return structuredMessage.trim();
    }
  }

  return fallback;
}

/**
 * The text stored as an outbox entry's lastError: readable for known codes and structured
 * ConvexError messages, otherwise a safe plain fallback so raw backend errors never reach UI.
 */
export function outboxErrorText(
  error: unknown,
  fallback = 'This change could not sync. Try again.',
): string {
  return describeSyncError(error, fallback);
}

/** The profile fields a queued `user.defaultAccount` / `user.defaultCategory` write sets. */
export type ProfileDefaultField =
  'defaultAccountId' | 'defaultExpenseCategoryId' | 'defaultIncomeCategoryId';

/**
 * A default account or category the server refuses because that record is archived or gone.
 * Retrying can never succeed, so sync engines drop the entry and forget the local default.
 * Returns the profile field and the rejected id, or null when the failure is anything else.
 */
export function rejectedDefault(
  entry: { operation: string; payload: Record<string, unknown> },
  error: unknown,
): { field: ProfileDefaultField; id: string } | null {
  const code = syncErrorCode(error);
  const { operation, payload } = entry;
  if (operation === 'user.defaultAccount') {
    if (code !== 'INVALID_ACCOUNT' || typeof payload.accountId !== 'string') return null;
    return { field: 'defaultAccountId', id: payload.accountId };
  }
  if (operation !== 'user.defaultCategory') return null;
  if (code !== 'INVALID_CATEGORY' || typeof payload.categoryId !== 'string') return null;
  if (payload.transactionType === 'expense')
    return { field: 'defaultExpenseCategoryId', id: payload.categoryId };
  if (payload.transactionType === 'income')
    return { field: 'defaultIncomeCategoryId', id: payload.categoryId };
  return null;
}
