import { defineSchema, defineTable } from 'convex/server';
import { authTables } from '@convex-dev/auth/server';
import { v } from 'convex/values';
import {
  finaiActionKind,
  finaiActionStatus,
  finaiChatState,
  finaiStep,
  finaiReplyStatus,
  finaiScopeType,
  finaiStage,
} from './ai/validators';

const timestamp = v.number();
const role = v.union(v.literal('owner'), v.literal('admin'), v.literal('member'));
const currency = v.string();
const optionalText = v.optional(v.string());
const optionalTime = v.optional(v.number());

/**
 * A line item (sub-record) embedded on a transaction. Amounts are line totals and add up to
 * the transaction amount; `participantIds` lists who shares the item in an itemized group
 * split (absent or empty: everyone on the expense).
 */
export const lineItemValidator = v.object({
  id: v.string(),
  title: v.string(),
  amountMinor: v.int64(),
  quantity: v.optional(v.number()),
  participantIds: v.optional(v.array(v.id('users'))),
});

export default defineSchema({
  ...authTables,
  users: defineTable({
    name: optionalText,
    image: optionalText,
    email: optionalText,
    emailVerificationTime: optionalTime,
    phone: optionalText,
    phoneVerificationTime: optionalTime,
    isAnonymous: v.optional(v.boolean()),
    identityId: v.optional(v.string()),
    displayName: v.optional(v.string()),
    username: optionalText,
    /** Short public "about me" line (max 160 characters). */
    bio: optionalText,
    accent: optionalText,
    avatarId: optionalText,
    gender: v.optional(v.union(v.literal('neutral'), v.literal('male'), v.literal('female'))),
    avatarStorageId: optionalText,
    defaultCurrency: v.optional(currency),
    defaultAccountId: v.optional(v.id('accounts')),
    defaultExpenseCategoryId: v.optional(v.id('categories')),
    defaultIncomeCategoryId: v.optional(v.id('categories')),
    timezone: v.optional(v.string()),
    createdAt: v.optional(timestamp),
    updatedAt: v.optional(timestamp),
    deletedAt: optionalTime,
    signupTwoFactorEnabled: v.optional(v.boolean()),
  })
    .index('email', ['email'])
    .index('by_identityId', ['identityId'])
    .index('by_username', ['username'])
    .index('by_phone', ['phone'])
    .index('by_avatarStorageId', ['avatarStorageId']),
  userSettings: defineTable({
    userId: v.id('users'),
    currency,
    timezone: v.string(),
    firstDayOfWeek: v.number(),
    financialMonthStart: v.number(),
    language: v.string(),
    appearance: v.union(v.literal('system'), v.literal('light'), v.literal('dark')),
    notificationPreferences: v.any(),
    appLockPreferences: v.any(),
    twoFactorEnabled: v.optional(v.boolean()),
    updatedAt: timestamp,
    showActive: v.optional(v.boolean()),
    showLastSeen: v.optional(v.boolean()),
    /** Appear in people search (exact username/email still finds you). Default true. */
    discoverable: v.optional(v.boolean()),
    /** Who may send you friend requests. Default everyone. */
    friendRequests: v.optional(v.union(v.literal('everyone'), v.literal('nobody'))),
    /** Notify on sign-in from a new device. Default true. */
    signInAlerts: v.optional(v.boolean()),
    /** When the user asked for their account to be deleted (processed by the team; cancellable). */
    deletionRequestedAt: optionalTime,
    /** Days items stay in Trash before they're deleted for good (default 30; 0 = never). */
    trashRetentionDays: v.optional(v.number()),
    /** Workspace focus chosen during onboarding or in Settings. Defaults to 'personal'. */
    usageMode: v.optional(v.union(v.literal('personal'), v.literal('shared'))),
  }).index('by_user', ['userId']),
  devices: defineTable({
    userId: v.id('users'),
    deviceId: v.string(),
    platform: v.string(),
    lastSeenAt: timestamp,
  }).index('by_user', ['userId']),
  authEmailChallenges: defineTable({
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    createdAt: timestamp,
    expiresAt: timestamp,
    attempts: v.number(),
    consumedAt: optionalTime,
    /** When the email code was last sent (unset until asked for, with an authenticator app). */
    emailSentAt: optionalTime,
  })
    .index('by_user', ['userId'])
    .index('by_challenge', ['challengeIdHash']),
  /**
   * Extra sign-in factors per user: an authenticator app (TOTP secret encrypted with the key
   * vault; `totpLastStep` stops code replay) and single-use recovery codes (hashes only).
   */
  mfaFactors: defineTable({
    userId: v.id('users'),
    totpSecret: v.optional(v.string()),
    /** Set while the user is scanning the QR code; becomes `totpSecret` once a code checks out. */
    totpPendingSecret: v.optional(v.string()),
    totpConfirmedAt: optionalTime,
    totpLastStep: v.optional(v.number()),
    recoveryCodes: v.optional(
      v.array(v.object({ hash: v.string(), usedAt: v.optional(v.number()) })),
    ),
    recoveryCreatedAt: optionalTime,
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  appLockResetChallenges: defineTable({
    userId: v.id('users'),
    challengeIdHash: v.string(),
    codeHash: v.string(),
    createdAt: timestamp,
    expiresAt: timestamp,
    attempts: v.number(),
    consumedAt: optionalTime,
  })
    .index('by_user', ['userId'])
    .index('by_challenge', ['challengeIdHash']),
  accounts: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    type: v.union(
      v.literal('cash'),
      v.literal('bank'),
      v.literal('card'),
      v.literal('wallet'),
      v.literal('loan'),
      v.literal('other'),
    ),
    customType: optionalText,
    currency,
    openingBalanceMinor: v.int64(),
    balanceMinor: v.optional(v.int64()),
    /** Version of the reconciled materialized balanceMinor; unset on unreconciled legacy accounts. */
    balanceVersion: v.optional(v.number()),
    /** Bumped when a write touches a large unreconciled account so in-flight paged reconciliation restarts safely. */
    balanceReconcileGeneration: v.optional(v.number()),
    icon: optionalText,
    color: optionalText,
    isIncludedInTotal: v.boolean(),
    notes: optionalText,
    provider: optionalText,
    accountNumber: optionalText,
    openedAt: optionalTime,
    includeInAnalytics: v.optional(v.boolean()),
    archivedAt: optionalTime,
    trashedAt: optionalTime,
    purgingAt: optionalTime,
    restoreDefaultAccount: v.optional(v.boolean()),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner', ['ownerId'])
    .index('by_clientId', ['clientId'])
    .index('by_owner_archivedAt', ['ownerId', 'archivedAt'])
    .index('by_archivedAt', ['archivedAt']),
  accountMembers: defineTable({ accountId: v.id('accounts'), userId: v.id('users'), role })
    .index('by_account', ['accountId'])
    .index('by_user', ['userId']),
  categories: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    kind: v.optional(v.union(v.literal('expense'), v.literal('income'))),
    parentId: optionalText,
    icon: optionalText,
    color: optionalText,
    notes: optionalText,
    includeInBudgets: v.optional(v.boolean()),
    isSystem: v.boolean(),
    archivedAt: optionalTime,
    /** Set only for categories explicitly moved to Trash; older archives are legacy. */
    trashedAt: optionalTime,
    /** Monotonically fences delayed transaction cleanup between archive generations. */
    trashGeneration: v.optional(v.number()),
    /** Category archive has scheduled transaction pages not yet moved to Trash. */
    trashTransactionsPending: v.optional(v.boolean()),
    restoreDefaultExpense: v.optional(v.boolean()),
    restoreDefaultIncome: v.optional(v.boolean()),
    monthlyLimitMinor: v.optional(v.int64()),
    limitCurrency: v.optional(currency),
    /** Notify when this % of the monthly limit is spent (1-100). Default 80. */
    limitAlertPercent: v.optional(v.number()),
    sortOrder: v.number(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner', ['ownerId'])
    .index('by_clientId', ['clientId'])
    .index('by_owner_archivedAt', ['ownerId', 'archivedAt'])
    .index('by_archivedAt', ['archivedAt']),
  transactions: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    accountId: v.optional(v.id('accounts')),
    type: v.union(
      v.literal('expense'),
      v.literal('income'),
      v.literal('transfer'),
      v.literal('refund'),
      v.literal('adjustment'),
    ),
    amountMinor: v.int64(),
    /** Group expense with other payers: the part charged to the owner's account. */
    accountAmountMinor: v.optional(v.int64()),
    currency,
    categoryId: optionalText,
    recurringRuleId: v.optional(v.id('recurringRules')),
    title: v.string(),
    merchant: optionalText,
    note: optionalText,
    groupId: optionalText,
    transferAccountId: optionalText,
    occurredAt: timestamp,
    hasTime: v.optional(v.boolean()),
    receiptId: optionalText,
    items: v.optional(v.array(lineItemValidator)),
    status: v.union(v.literal('pending'), v.literal('posted'), v.literal('voided')),
    // Group expense revision for optimistic concurrency; absent means 1.
    version: v.optional(v.number()),
    updatedBy: v.optional(v.id('users')),
    deletedBy: v.optional(v.id('users')),
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: optionalTime,
    /** Moved to Trash together with this category or account (restored with it). */
    trashedWith: optionalText,
  })
    .index('by_owner_occurredAt', ['ownerId', 'occurredAt'])
    .index('by_owner_deletedAt', ['ownerId', 'deletedAt'])
    .index('by_owner_group_deletedAt', ['ownerId', 'groupId', 'deletedAt'])
    .index('by_deletedAt', ['deletedAt'])
    .index('by_owner_category_occurredAt', ['ownerId', 'categoryId', 'occurredAt'])
    .index('by_owner_recurringRule_occurredAt', ['ownerId', 'recurringRuleId', 'occurredAt'])
    .index('by_owner_trashedWith', ['ownerId', 'trashedWith'])
    .index('by_account', ['accountId'])
    .index('by_transferAccountId', ['transferAccountId'])
    .index('by_account_deletedAt_groupId', ['accountId', 'deletedAt', 'groupId'])
    .index('by_transferAccountId_deletedAt_groupId', ['transferAccountId', 'deletedAt', 'groupId'])
    .index('by_owner_account_deletedAt_status_occurredAt', [
      'ownerId',
      'accountId',
      'deletedAt',
      'status',
      'occurredAt',
    ])
    .index('by_owner_transferAccountId_deletedAt_status_occurredAt', [
      'ownerId',
      'transferAccountId',
      'deletedAt',
      'status',
      'occurredAt',
    ])
    .index('by_group_occurredAt', ['groupId', 'occurredAt'])
    .index('by_clientId', ['clientId']),
  transactionTags: defineTable({ transactionId: v.id('transactions'), tag: v.string() }).index(
    'by_transaction',
    ['transactionId'],
  ),
  receipts: defineTable({
    transactionId: v.id('transactions'),
    ownerId: v.id('users'),
    storageId: v.id('_storage'),
    mimeType: v.string(),
    size: v.number(),
    createdAt: timestamp,
  })
    .index('by_transaction', ['transactionId'])
    .index('by_storage', ['storageId']),
  auditEvents: defineTable({
    actorId: v.id('users'),
    entityType: v.string(),
    entityId: v.string(),
    operation: v.string(),
    beforeHash: optionalText,
    afterHash: optionalText,
    occurredAt: timestamp,
  }).index('by_entity', ['entityType', 'entityId']),
  processedMutations: defineTable({
    actorId: v.id('users'),
    clientMutationId: v.string(),
    operation: v.string(),
    resultEntityId: optionalText,
    resultPayload: v.optional(v.any()),
    revision: v.optional(v.int64()),
    serverUpdatedAt: optionalTime,
    createdAt: timestamp,
  }).index('by_actor_clientMutationId', ['actorId', 'clientMutationId']),
  userSyncState: defineTable({
    userId: v.id('users'),
    revision: v.int64(),
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  syncChanges: defineTable({
    scopeUserId: v.id('users'),
    revision: v.int64(),
    entityType: v.string(),
    documentId: v.string(),
    updatedAt: timestamp,
    deletedAt: optionalTime,
    document: v.optional(v.any()),
    clientMutationId: optionalText,
  })
    .index('by_user_revision', ['scopeUserId', 'revision'])
    .index('by_user_entity_updatedAt', ['scopeUserId', 'entityType', 'updatedAt']),
  groups: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    currency,
    icon: optionalText,
    color: optionalText,
    description: optionalText,
    groupType: optionalText,
    purpose: optionalText,
    location: optionalText,
    startAt: optionalTime,
    endAt: optionalTime,
    messageRetentionMs: optionalTime,
    /** Materialized group balance state; absent on unbackfilled groups until migrated. */
    balancesStatus: v.optional(v.union(v.literal('ready'), v.literal('incomplete'))),
    archivedAt: optionalTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner', ['ownerId'])
    .index('by_clientId', ['clientId']),
  groupMembers: defineTable({
    groupId: v.id('groups'),
    userId: v.id('users'),
    role,
    joinedAt: timestamp,
  })
    .index('by_group', ['groupId'])
    .index('by_user', ['userId'])
    .index('by_group_user', ['groupId', 'userId'])
    .index('by_user_group', ['userId', 'groupId']),
  /** Materialized per-member net balance and live settlement count for a group. */
  groupMemberBalances: defineTable({
    groupId: v.id('groups'),
    userId: v.id('users'),
    balanceMinor: v.int64(),
    settlementCount: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_group_user', ['groupId', 'userId']),
  /** Curated, ordered transaction collections owned by one user. */
  transactionLists: defineTable({
    ownerId: v.id('users'),
    /** Immutable first creator; legacy lists fall back to ownerId until populated. */
    creatorId: v.optional(v.id('users')),
    /** Creator may leave only after another active owner has been established. */
    creatorLeftAt: optionalTime,
    name: v.string(),
    description: optionalText,
    icon: optionalText,
    /** Accent for the filled icon glyph; its tile always follows the current theme. */
    color: optionalText,
    /** Shared category icon/name visibility; missing values default to false. */
    showCategory: v.optional(v.boolean()),
    /** Shared date/time visibility; missing values default to false. */
    showDateTime: v.optional(v.boolean()),
    shareMode: v.union(v.literal('private'), v.literal('link'), v.literal('people')),
    /** Opaque bearer token. Only returned to the owner. Rotated whenever link access is re-enabled. */
    publicToken: optionalText,
    transactionCount: v.number(),
    createdAt: timestamp,
    updatedAt: timestamp,
    /** Trash lifecycle timestamps; new role/link operations must reject trashed lists. */
    deletedAt: optionalTime,
    trashedAt: optionalTime,
    trashedBy: v.optional(v.id('users')),
  })
    .index('by_owner_updatedAt', ['ownerId', 'updatedAt'])
    .index('by_creator_updatedAt', ['creatorId', 'updatedAt'])
    .index('by_owner_trashedAt', ['ownerId', 'trashedAt'])
    .index('by_creator_trashedAt', ['creatorId', 'trashedAt'])
    .index('by_trashedBy_trashedAt', ['trashedBy', 'trashedAt'])
    .index('by_trashedAt', ['trashedAt'])
    .index('by_publicToken', ['publicToken']),
  transactionListItems: defineTable({
    listId: v.id('transactionLists'),
    transactionId: v.id('transactions'),
    position: v.number(),
    /** Legacy rows fall back to the transaction's owner. */
    addedById: v.optional(v.id('users')),
    createdAt: timestamp,
  })
    .index('by_list_position', ['listId', 'position'])
    .index('by_transaction', ['transactionId']),
  /** A grant may be keyed to a Finapp account or a not-yet-registered email address. */
  transactionListShares: defineTable({
    listId: v.id('transactionLists'),
    userId: v.optional(v.id('users')),
    email: optionalText,
    /** Missing role on a legacy grant is interpreted as viewer. */
    role: v.optional(v.union(v.literal('viewer'), v.literal('editor'), v.literal('owner'))),
    createdAt: timestamp,
  })
    .index('by_list', ['listId'])
    .index('by_user', ['userId'])
    .index('by_email', ['email']),
  transactionListLinks: defineTable({
    listId: v.id('transactionLists'),
    /** Plaintext 64-character hex bearer token; only owner queries may return it. */
    token: v.string(),
    role: v.union(v.literal('viewer'), v.literal('editor')),
    expiresAt: optionalTime,
    revokedAt: optionalTime,
    createdBy: v.id('users'),
    createdAt: timestamp,
  })
    .index('by_token', ['token'])
    .index('by_list', ['listId']),
  transactionListUserStates: defineTable({
    listId: v.id('transactionLists'),
    userId: v.id('users'),
    sourceLinkId: v.optional(v.id('transactionListLinks')),
    /** Legacy view-link token for signed-in directory access until that link is revoked. */
    sourceLinkToken: optionalText,
    archivedAt: optionalTime,
    removedAt: optionalTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_list', ['listId'])
    .index('by_user', ['userId'])
    .index('by_list_user', ['listId', 'userId'])
    .index('by_user_list', ['userId', 'listId']),
  // Members who left or were removed; keeps names and join history for the ledger.
  formerGroupMembers: defineTable({
    groupId: v.id('groups'),
    userId: v.id('users'),
    role,
    joinedAt: timestamp,
    leftAt: timestamp,
    removedBy: v.optional(v.id('users')),
  })
    .index('by_group', ['groupId'])
    .index('by_group_user', ['groupId', 'userId']),
  // Append-only audit trail of money-moving group events.
  ledgerEvents: defineTable({
    groupId: v.id('groups'),
    actorId: v.id('users'),
    kind: v.union(
      v.literal('expense.created'),
      v.literal('expense.updated'),
      v.literal('expense.deleted'),
      v.literal('expense.membersAdded'),
      v.literal('settlement.created'),
      v.literal('settlement.deleted'),
      v.literal('member.joined'),
      v.literal('member.left'),
      v.literal('member.removed'),
    ),
    entityType: v.union(v.literal('transaction'), v.literal('settlement'), v.literal('member')),
    entityId: v.string(),
    summary: v.string(),
    // Per-member balance change in minor units, as decimal strings keyed by user id.
    balanceDeltas: v.optional(v.record(v.string(), v.string())),
    version: v.optional(v.number()),
    createdAt: timestamp,
  })
    .index('by_group_createdAt', ['groupId', 'createdAt'])
    .index('by_entity', ['entityType', 'entityId']),
  groupInvites: defineTable({
    groupId: v.id('groups'),
    inviterId: v.id('users'),
    inviteeEmail: v.string(),
    inviteeUsername: optionalText,
    inviteePhone: optionalText,
    inviteeUserId: v.optional(v.id('users')),
    status: v.union(v.literal('pending'), v.literal('accepted'), v.literal('declined')),
    createdAt: timestamp,
  })
    .index('by_group', ['groupId'])
    .index('by_invitee_user_status', ['inviteeUserId', 'status'])
    .index('by_invitee_username', ['inviteeUsername'])
    .index('by_invitee_email', ['inviteeEmail'])
    .index('by_invitee_phone', ['inviteePhone']),
  groupInvitationLinks: defineTable({
    groupId: v.id('groups'),
    creatorId: v.id('users'),
    tokenHash: v.string(),
    expiresAt: timestamp,
    revokedAt: optionalTime,
    createdAt: timestamp,
  })
    .index('by_group', ['groupId'])
    .index('by_token_hash', ['tokenHash']),
  groupMessages: defineTable({
    groupId: v.id('groups'),
    senderId: v.id('users'),
    // `ai`: a FinAI reply to an @finai mention; senderId is the member who asked.
    kind: v.union(v.literal('text'), v.literal('bill'), v.literal('ai'), v.literal('audio')),
    ai: v.optional(finaiChatState),
    text: optionalText,
    storageId: v.optional(v.id('_storage')),
    mimeType: optionalText,
    size: v.optional(v.number()),
    /** Voice messages: clip length. */
    durationMs: v.optional(v.number()),
    createdAt: timestamp,
    expiresAt: optionalTime,
    // Pins live on the message: one optional pair per row, removed with the message, and the
    // index below lists a thread's pins without a join table.
    pinnedAt: optionalTime,
    pinnedBy: v.optional(v.id('users')),
  })
    .index('by_group_createdAt', ['groupId', 'createdAt'])
    .index('by_group_sender_createdAt', ['groupId', 'senderId', 'createdAt'])
    .index('by_group_pinnedAt', ['groupId', 'pinnedAt'])
    .index('by_storage', ['storageId']),
  friendRequests: defineTable({
    requesterId: v.id('users'),
    recipientId: v.id('users'),
    status: v.union(
      v.literal('pending'),
      v.literal('accepted'),
      v.literal('declined'),
      v.literal('canceled'),
    ),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_requester_status', ['requesterId', 'status'])
    .index('by_recipient_status', ['recipientId', 'status'])
    .index('by_pair', ['requesterId', 'recipientId']),
  friendships: defineTable({
    userLowId: v.id('users'),
    userHighId: v.id('users'),
    createdAt: timestamp,
  })
    .index('by_low', ['userLowId'])
    .index('by_high', ['userHighId'])
    .index('by_pair', ['userLowId', 'userHighId']),
  directConversations: defineTable({
    userLowId: v.id('users'),
    userHighId: v.id('users'),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_pair', ['userLowId', 'userHighId'])
    .index('by_low_updatedAt', ['userLowId', 'updatedAt'])
    .index('by_high', ['userHighId'])
    .index('by_high_updatedAt', ['userHighId', 'updatedAt']),
  directMessages: defineTable({
    conversationId: v.id('directConversations'),
    senderId: v.id('users'),
    // `ai`: a FinAI reply to an @finai mention; senderId is the participant who asked.
    kind: v.union(v.literal('text'), v.literal('image'), v.literal('ai'), v.literal('audio')),
    ai: v.optional(finaiChatState),
    text: optionalText,
    storageId: v.optional(v.id('_storage')),
    mimeType: optionalText,
    size: v.optional(v.number()),
    /** Voice messages: clip length. */
    durationMs: v.optional(v.number()),
    createdAt: timestamp,
    pinnedAt: optionalTime,
    pinnedBy: v.optional(v.id('users')),
  })
    .index('by_conversation_createdAt', ['conversationId', 'createdAt'])
    .index('by_conversation_sender_createdAt', ['conversationId', 'senderId', 'createdAt'])
    .index('by_conversation_pinnedAt', ['conversationId', 'pinnedAt'])
    .index('by_storage', ['storageId']),
  directMessageReactions: defineTable({
    messageId: v.id('directMessages'),
    conversationId: v.id('directConversations'),
    userId: v.id('users'),
    emoji: v.union(v.literal('❤️'), v.literal('👍'), v.literal('😂'), v.literal('😮')),
    createdAt: timestamp,
  })
    .index('by_message_user', ['messageId', 'userId'])
    .index('by_conversation', ['conversationId']),
  groupMessageReactions: defineTable({
    messageId: v.id('groupMessages'),
    groupId: v.id('groups'),
    userId: v.id('users'),
    emoji: v.union(v.literal('❤️'), v.literal('👍'), v.literal('😂'), v.literal('😮')),
    createdAt: timestamp,
  })
    .index('by_message_user', ['messageId', 'userId'])
    .index('by_group', ['groupId']),
  // Legacy per-message receipts; read only as a fallback until a reader has a chatReadPointers row.
  groupMessageReads: defineTable({
    messageId: v.id('groupMessages'),
    groupId: v.id('groups'),
    userId: v.id('users'),
    seenAt: timestamp,
  })
    .index('by_message_user', ['messageId', 'userId'])
    .index('by_group_user', ['groupId', 'userId']),
  presence: defineTable({
    userId: v.id('users'),
    activeUntil: timestamp,
    lastSeenAt: timestamp,
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  typingIndicators: defineTable({
    scopeType: v.union(v.literal('group'), v.literal('direct')),
    scopeId: v.union(v.id('groups'), v.id('directConversations')),
    userId: v.id('users'),
    typingUntil: timestamp,
    updatedAt: timestamp,
  })
    .index('by_scope_user', ['scopeType', 'scopeId', 'userId'])
    .index('by_scope', ['scopeType', 'scopeId']),
  directUploadTickets: defineTable({
    ticket: v.string(),
    userId: v.id('users'),
    conversationId: v.id('directConversations'),
    createdAt: timestamp,
    usedAt: optionalTime,
  }).index('by_ticket', ['ticket']),
  directMessageReads: defineTable({
    messageId: v.id('directMessages'),
    conversationId: v.id('directConversations'),
    userId: v.id('users'),
    seenAt: timestamp,
  })
    .index('by_message_user', ['messageId', 'userId'])
    .index('by_conversation_user', ['conversationId', 'userId']),
  // One row per reader per thread: every message created at or before lastReadAt counts as seen.
  chatReadPointers: defineTable({
    scopeType: v.union(v.literal('group'), v.literal('direct')),
    scopeId: v.union(v.id('groups'), v.id('directConversations')),
    userId: v.id('users'),
    lastReadAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_scope_user', ['scopeType', 'scopeId', 'userId'])
    .index('by_scope', ['scopeType', 'scopeId']),
  expensePayers: defineTable({
    transactionId: v.id('transactions'),
    userId: v.id('users'),
    amountMinor: v.int64(),
  })
    .index('by_transaction', ['transactionId'])
    .index('by_user', ['userId']),
  expenseParticipants: defineTable({
    transactionId: v.id('transactions'),
    userId: v.id('users'),
    amountMinor: v.int64(),
    method: v.string(),
    basisValue: optionalText,
  })
    .index('by_transaction', ['transactionId'])
    .index('by_user', ['userId']),
  settlements: defineTable({
    clientId: optionalText,
    groupId: v.id('groups'),
    fromUserId: v.id('users'),
    toUserId: v.id('users'),
    amountMinor: v.int64(),
    currency,
    accountId: v.id('accounts'),
    occurredAt: timestamp,
    note: optionalText,
    createdBy: v.optional(v.id('users')),
    createdAt: timestamp,
    deletedAt: optionalTime,
    deletedBy: v.optional(v.id('users')),
  })
    .index('by_group', ['groupId'])
    .index('by_from_user', ['fromUserId'])
    .index('by_to_user', ['toUserId'])
    .index('by_group_occurredAt', ['groupId', 'occurredAt'])
    .index('by_from_user_occurredAt', ['fromUserId', 'occurredAt'])
    .index('by_to_user_occurredAt', ['toUserId', 'occurredAt'])
    .index('by_clientId', ['clientId']),
  budgets: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    amountMinor: v.int64(),
    currency,
    period: v.union(
      v.literal('monthly'),
      v.literal('category'),
      v.literal('account'),
      v.literal('custom'),
    ),
    categoryId: optionalText,
    accountId: optionalText,
    accountIds: v.optional(v.array(v.string())),
    icon: optionalText,
    alertThreshold: v.optional(v.number()),
    notes: optionalText,
    includeInAnalytics: v.optional(v.boolean()),
    startAt: timestamp,
    endAt: timestamp,
    archivedAt: optionalTime,
    trashedAt: optionalTime,
    /**
     * Budgets were folded into category limits (migrations.foldBudgetsIntoCategoryLimits).
     * Set once a budget has been converted or retired; the app no longer reads this table.
     */
    migratedAt: optionalTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner_period', ['ownerId', 'startAt'])
    .index('by_clientId', ['clientId'])
    .index('by_owner_archivedAt', ['ownerId', 'archivedAt'])
    .index('by_archivedAt', ['archivedAt']),
  goals: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    icon: optionalText,
    color: optionalText,
    targetAmountMinor: v.int64(),
    currency,
    targetDate: optionalTime,
    accountId: optionalText,
    goalType: optionalText,
    monthlyContributionMinor: v.optional(v.int64()),
    priority: v.optional(v.union(v.literal('low'), v.literal('medium'), v.literal('high'))),
    notes: optionalText,
    reminderFrequency: v.optional(
      v.union(v.literal('none'), v.literal('weekly'), v.literal('monthly')),
    ),
    completedAt: optionalTime,
    archivedAt: optionalTime,
    trashedAt: optionalTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner', ['ownerId'])
    .index('by_clientId', ['clientId'])
    .index('by_owner_archivedAt', ['ownerId', 'archivedAt'])
    .index('by_archivedAt', ['archivedAt']),
  goalContributions: defineTable({
    goalId: v.id('goals'),
    ownerId: v.id('users'),
    clientId: optionalText,
    amountMinor: v.int64(),
    currency,
    accountId: optionalText,
    occurredAt: timestamp,
    createdAt: timestamp,
  })
    .index('by_goal', ['goalId'])
    .index('by_owner_occurredAt', ['ownerId', 'occurredAt'])
    .index('by_goal_occurredAt', ['goalId', 'occurredAt'])
    .index('by_clientId', ['clientId']),
  recurringRules: defineTable({
    ownerId: v.id('users'),
    clientId: optionalText,
    name: v.string(),
    template: v.any(),
    frequency: v.union(
      v.literal('daily'),
      v.literal('weekly'),
      v.literal('monthly'),
      v.literal('yearly'),
      v.literal('custom'),
    ),
    interval: v.number(),
    nextOccurrence: timestamp,
    endDate: optionalTime,
    autoCreate: v.boolean(),
    reminderSettings: v.any(),
    enabled: v.boolean(),
    /** In Trash: disabled while there; `enabledBeforeTrash` is restored with it. */
    archivedAt: optionalTime,
    trashedAt: optionalTime,
    enabledBeforeTrash: v.optional(v.boolean()),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_owner_nextOccurrence', ['ownerId', 'nextOccurrence'])
    .index('by_owner_archivedAt', ['ownerId', 'archivedAt'])
    .index('by_archivedAt', ['archivedAt'])
    .index('by_enabled_nextOccurrence', ['enabled', 'nextOccurrence'])
    .index('by_clientId', ['clientId']),
  notifications: defineTable({
    recipientId: v.id('users'),
    type: v.string(),
    eventKey: optionalText,
    actorId: optionalText,
    entityType: optionalText,
    entityId: optionalText,
    title: v.string(),
    body: v.string(),
    readAt: optionalTime,
    createdAt: timestamp,
  })
    .index('by_recipient_createdAt', ['recipientId', 'createdAt'])
    .index('by_recipient_eventKey', ['recipientId', 'eventKey']),
  mcpOAuthClients: defineTable({
    /** 64-hex id we issued, or the HTTPS URL of a Client ID Metadata Document. */
    clientId: v.string(),
    clientName: v.string(),
    redirectUris: v.array(v.string()),
    createdAt: timestamp,
    /** How the client came to exist; missing on early DCR clients. */
    registration: v.optional(v.union(v.literal('dcr'), v.literal('static'), v.literal('cimd'))),
    /** Missing means `none` (public client with PKCE). */
    tokenEndpointAuthMethod: v.optional(
      v.union(
        v.literal('none'),
        v.literal('client_secret_basic'),
        v.literal('client_secret_post'),
        v.literal('private_key_jwt'),
      ),
    ),
    clientSecretHash: v.optional(v.string()),
    jwksUri: v.optional(v.string()),
    /** Dashboard-created ("your own credentials") clients. */
    ownerId: v.optional(v.id('users')),
    /** Owner-disabled clients are rejected while their grants are reaped. */
    disabledAt: optionalTime,
    /** CIMD clients: when the metadata document was last fetched and validated. */
    metadataFetchedAt: optionalTime,
  })
    .index('by_client_id', ['clientId'])
    .index('by_owner', ['ownerId'])
    .index('by_owner_disabledAt', ['ownerId', 'disabledAt'])
    .index('by_registration_createdAt', ['registration', 'createdAt']),
  mcpOAuthCodes: defineTable({
    codeHash: v.string(),
    clientId: v.string(),
    userId: v.id('users'),
    redirectUri: v.string(),
    codeChallenge: v.string(),
    scopes: v.array(v.string()),
    expiresAt: timestamp,
    consumedAt: optionalTime,
    createdAt: timestamp,
  })
    .index('by_code_hash', ['codeHash'])
    .index('by_client_expiresAt', ['clientId', 'expiresAt']),
  mcpOAuthGrants: defineTable({
    clientId: v.string(),
    userId: v.id('users'),
    scopes: v.array(v.string()),
    createdAt: timestamp,
    revokedAt: optionalTime,
    /** Current (rotating) refresh token, hashed. */
    refreshTokenHash: v.optional(v.string()),
    refreshExpiresAt: optionalTime,
  })
    .index('by_user_createdAt', ['userId', 'createdAt'])
    .index('by_user_client', ['userId', 'clientId'])
    .index('by_client', ['clientId'])
    .index('by_refresh_hash', ['refreshTokenHash']),
  /** Used `private_key_jwt` assertion ids, kept until the assertion would have expired. */
  mcpOAuthAssertionJtis: defineTable({
    key: v.string(),
    expiresAt: timestamp,
  })
    .index('by_key', ['key'])
    .index('by_expiresAt', ['expiresAt']),
  /** MCP access control (Settings → AI → MCP connections), one row per user. */
  mcpSettings: defineTable({
    userId: v.id('users'),
    /** Master switch: off refuses every MCP tool call. */
    enabled: v.boolean(),
    /** Only read tools are available. */
    readOnly: v.boolean(),
    /** Delete / remove / archive tools are available (they still need confirm: true). */
    allowDestructive: v.boolean(),
    /** Tool names that are never available. */
    blockedTools: v.array(v.string()),
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  mcpOAuthActivity: defineTable({
    userId: v.id('users'),
    grantId: v.id('mcpOAuthGrants'),
    toolName: v.string(),
    succeeded: v.boolean(),
    createdAt: timestamp,
  }).index('by_user_createdAt', ['userId', 'createdAt']),
  pushDevices: defineTable({
    userId: v.id('users'),
    token: v.string(),
    platform: v.string(),
    deviceId: v.string(),
    lastSeenAt: timestamp,
    disabledAt: optionalTime,
  })
    .index('by_user', ['userId'])
    .index('by_token', ['token']),
  /** Per-user AI requests and token usage per UTC day, for rate limits. */
  aiUsage: defineTable({
    userId: v.id('users'),
    kind: v.union(v.literal('ocr'), v.literal('chat'), v.literal('decision'), v.literal('utility')),
    windowStart: timestamp,
    count: v.number(),
    promptTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    updatedAt: timestamp,
  }).index('by_user_kind_window', ['userId', 'kind', 'windowStart']),
  /** Bring-your-own-key model credentials (encrypted; see convex/ai/keyVault.ts). */
  aiProviderKeys: defineTable({
    userId: v.id('users'),
    provider: v.string(),
    label: v.string(),
    model: v.string(),
    baseUrl: v.optional(v.string()),
    /** AES-GCM ciphertext; never returned to clients. */
    encryptedKey: v.string(),
    keyHint: v.string(),
    /** The key FinAI uses (at most one per user); none means Finapp's built-in model. */
    active: v.boolean(),
    status: v.union(v.literal('ok'), v.literal('invalid'), v.literal('unreachable')),
    lastCheckedAt: timestamp,
    createdAt: timestamp,
  }).index('by_user', ['userId']),
  /** FinAI preferences, one row per user (see convex/shared/finaiSettings.ts). */
  /** A label and last-active time for each Convex Auth session (Settings → Security → Devices). */
  sessionDevices: defineTable({
    sessionId: v.id('authSessions'),
    userId: v.id('users'),
    platform: v.union(v.literal('web'), v.literal('ios'), v.literal('android')),
    label: v.string(),
    createdAt: timestamp,
    lastSeenAt: timestamp,
  })
    .index('by_session', ['sessionId'])
    .index('by_user', ['userId']),
  finaiSettings: defineTable({
    userId: v.id('users'),
    /** Partial FinaiSettings; resolved over the defaults on read. */
    settings: v.any(),
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  /** In-app FinAI assistant threads, one owner each. */
  finaiConversations: defineTable({
    userId: v.id('users'),
    title: optionalText,
    preview: optionalText,
    /** A reply is being written (set by `begin`, cleared when it finishes or fails). */
    working: v.optional(v.boolean()),
    /** When a reply finished that the user hasn't seen yet (cleared by `markRead`). */
    unreadAt: v.optional(timestamp),
    /** The newest finished reply, for "FinAI replied" toasts. */
    lastReplyId: v.optional(v.id('finaiMessages')),
    /** Whether that reply failed (the toast says so instead of "replied"). */
    lastReplyFailed: v.optional(v.boolean()),
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_user_updatedAt', ['userId', 'updatedAt']),
  /**
   * Files attached to FinAI chats (images, PDFs, spreadsheets, text). The file is deleted from
   * storage at `expiresAt` (FinAI setting, default 24h; unsent uploads after 1h); the row stays so
   * the chat still shows the name.
   */
  finaiAttachments: defineTable({
    userId: v.id('users'),
    conversationId: v.optional(v.id('finaiConversations')),
    /** The user message it was sent with (unset while it waits in the composer). */
    messageId: v.optional(v.id('finaiMessages')),
    /** Cleared once the file is deleted. */
    storageId: v.optional(v.id('_storage')),
    name: v.string(),
    mimeType: v.string(),
    kind: v.union(
      v.literal('image'),
      v.literal('pdf'),
      v.literal('spreadsheet'),
      v.literal('text'),
    ),
    size: v.number(),
    createdAt: timestamp,
    expiresAt: v.optional(timestamp),
    deletedAt: v.optional(timestamp),
  })
    .index('by_message', ['messageId'])
    .index('by_conversation', ['conversationId'])
    .index('by_storage', ['storageId'])
    .index('by_expiresAt', ['expiresAt']),
  /** Single-use tickets for FinAI uploads, cleaned up after the registration window. */
  finaiAttachmentUploads: defineTable({
    ticket: v.string(),
    userId: v.id('users'),
    createdAt: timestamp,
    storageId: v.optional(v.id('_storage')),
  })
    .index('by_ticket', ['ticket'])
    .index('by_createdAt', ['createdAt'])
    .index('by_storage', ['storageId']),
  finaiMessages: defineTable({
    conversationId: v.id('finaiConversations'),
    userId: v.id('users'),
    role: v.union(v.literal('user'), v.literal('assistant')),
    text: v.string(),
    status: finaiReplyStatus,
    stage: v.optional(finaiStage),
    stageLabel: optionalText,
    /** A2UI v0.9 messages (JSON) for the reply's cards. */
    a2ui: optionalText,
    errorCode: optionalText,
    toolsUsed: v.optional(v.array(v.string())),
    /** Tool calls made for this reply, in order. */
    steps: v.optional(v.array(finaiStep)),
    /** Files sent with a user message (details in `finaiAttachments`). */
    attachments: v.optional(v.array(v.id('finaiAttachments'))),
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_conversation_createdAt', ['conversationId', 'createdAt']),
  /**
   * Writes FinAI proposed and the user must confirm (or cancel) before they run. Payload is
   * JSON with amounts as integer strings in minor units.
   */
  finaiActions: defineTable({
    userId: v.id('users'),
    scopeType: finaiScopeType,
    scopeId: v.string(),
    messageId: v.string(),
    kind: finaiActionKind,
    payload: v.string(),
    title: v.string(),
    status: finaiActionStatus,
    resultId: optionalText,
    errorCode: optionalText,
    createdAt: timestamp,
    expiresAt: timestamp,
    decidedAt: optionalTime,
  })
    .index('by_message', ['messageId'])
    .index('by_user_status', ['userId', 'status']),
  /** Single-use tickets for receipt images uploaded for AI parsing (deleted after parsing). */
  aiReceiptUploads: defineTable({
    ticket: v.string(),
    userId: v.id('users'),
    createdAt: timestamp,
    usedAt: optionalTime,
    /** The uploaded image, reported by the client right after the upload, for cleanup. */
    storageId: v.optional(v.id('_storage')),
  })
    .index('by_ticket', ['ticket'])
    .index('by_user_createdAt', ['userId', 'createdAt'])
    .index('by_storage', ['storageId']),
  avatars: defineTable({
    avatarId: v.string(),
    gender: v.union(v.literal('neutral'), v.literal('male'), v.literal('female')),
    storageId: v.optional(v.id('_storage')),
    url: optionalText,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_avatarId', ['avatarId'])
    .index('by_gender_avatarId', ['gender', 'avatarId'])
    .index('by_storage', ['storageId']),
  // ---- Public API ----
  /** Personal access tokens (`fa_pat_…`): only a SHA-256 digest and a short prefix are kept. */
  personalAccessTokens: defineTable({
    userId: v.id('users'),
    name: v.string(),
    tokenPrefix: v.string(),
    tokenHash: v.string(),
    scopes: v.array(v.string()),
    /** Absent: never expires. */
    expiresAt: optionalTime,
    /** Lifetime in days used for `expiresAt`, reapplied when the token is regenerated. */
    expiryDays: v.optional(v.number()),
    lastUsedAt: optionalTime,
    /** Salted hash fingerprint of the last caller IP (never the address). */
    lastUsedIpHash: optionalText,
    createdAt: timestamp,
    regeneratedAt: optionalTime,
    revokedAt: optionalTime,
  })
    .index('by_token_hash', ['tokenHash'])
    .index('by_user_createdAt', ['userId', 'createdAt']),
  /** Third-party OAuth apps registered by developers (OAuth 2.1 code + PKCE). */
  developerApps: defineTable({
    ownerId: v.id('users'),
    clientId: v.string(),
    name: v.string(),
    description: optionalText,
    logoUrl: optionalText,
    homepageUrl: optionalText,
    redirectUris: v.array(v.string()),
    /** The most an authorization may grant. */
    scopes: v.array(v.string()),
    clientType: v.union(v.literal('confidential'), v.literal('public')),
    clientSecretHash: optionalText,
    clientSecretPrefix: optionalText,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_client_id', ['clientId'])
    .index('by_owner', ['ownerId']),
  developerAppCodes: defineTable({
    codeHash: v.string(),
    appId: v.id('developerApps'),
    userId: v.id('users'),
    redirectUri: v.string(),
    codeChallenge: v.string(),
    scopes: v.array(v.string()),
    expiresAt: timestamp,
    consumedAt: optionalTime,
    createdAt: timestamp,
  })
    .index('by_code_hash', ['codeHash'])
    .index('by_expiresAt', ['expiresAt']),
  /** A user's authorization of an app; holds digests of its current access and refresh tokens. */
  developerAppGrants: defineTable({
    appId: v.id('developerApps'),
    userId: v.id('users'),
    scopes: v.array(v.string()),
    accessTokenHash: optionalText,
    accessExpiresAt: optionalTime,
    refreshTokenHash: optionalText,
    /** The refresh token rotated out last; presenting it again revokes the grant. */
    previousRefreshTokenHash: optionalText,
    refreshExpiresAt: optionalTime,
    lastUsedAt: optionalTime,
    lastUsedIpHash: optionalText,
    createdAt: timestamp,
    revokedAt: optionalTime,
  })
    .index('by_access_hash', ['accessTokenHash'])
    .index('by_refresh_hash', ['refreshTokenHash'])
    .index('by_previous_refresh_hash', ['previousRefreshTokenHash'])
    .index('by_user_createdAt', ['userId', 'createdAt'])
    .index('by_app_revokedAt_user', ['appId', 'revokedAt', 'userId']),
  /** Token buckets for API rate limiting, one per credential. */
  apiRateLimits: defineTable({
    key: v.string(),
    tokens: v.number(),
    updatedAt: timestamp,
  })
    .index('by_key', ['key'])
    .index('by_updatedAt', ['updatedAt']),
  /** Stored responses for `Idempotency-Key` replays (24 hours). */
  apiIdempotencyKeys: defineTable({
    principal: v.string(),
    key: v.string(),
    requestHash: v.string(),
    status: v.number(),
    body: v.string(),
    createdAt: timestamp,
    expiresAt: timestamp,
  })
    .index('by_principal_key', ['principal', 'key'])
    .index('by_expiresAt', ['expiresAt']),
  webhookEndpoints: defineTable({
    userId: v.id('users'),
    /** Set when an OAuth app created the endpoint through the API. */
    appId: v.optional(v.id('developerApps')),
    url: v.string(),
    description: optionalText,
    events: v.array(v.string()),
    enabled: v.boolean(),
    /** The signing secret is derived from this salt and WEBHOOK_SECRET_KEY; it is never stored. */
    secretSalt: v.string(),
    secretPrefix: v.string(),
    previousSecretSalt: optionalText,
    previousSecretExpiresAt: optionalTime,
    consecutiveFailures: v.number(),
    disabledReason: optionalText,
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_user', ['userId']),
  webhookEvents: defineTable({
    userId: v.id('users'),
    type: v.string(),
    /** JSON body sent to endpoints. */
    payload: v.string(),
    createdAt: timestamp,
  }).index('by_createdAt', ['createdAt']),
  /** Delivery log: status codes and timings only, never response bodies. */
  webhookDeliveries: defineTable({
    endpointId: v.id('webhookEndpoints'),
    eventId: v.id('webhookEvents'),
    userId: v.id('users'),
    eventType: v.string(),
    attempt: v.number(),
    status: v.union(
      v.literal('pending'),
      v.literal('succeeded'),
      v.literal('retrying'),
      v.literal('failed'),
    ),
    responseStatus: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    errorCode: optionalText,
    nextAttemptAt: optionalTime,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
    .index('by_endpoint_createdAt', ['endpointId', 'createdAt'])
    .index('by_createdAt', ['createdAt']),
  /** Developer audit log: usage metadata for tokens, apps and webhooks (no request data). */
  developerAuditEvents: defineTable({
    userId: v.id('users'),
    kind: v.string(),
    actorType: v.union(v.literal('user'), v.literal('pat'), v.literal('app')),
    tokenId: v.optional(v.id('personalAccessTokens')),
    appId: v.optional(v.id('developerApps')),
    grantId: v.optional(v.id('developerAppGrants')),
    label: optionalText,
    method: optionalText,
    route: optionalText,
    status: v.optional(v.number()),
    ipHash: optionalText,
    createdAt: timestamp,
  })
    .index('by_user_createdAt', ['userId', 'createdAt'])
    .index('by_createdAt', ['createdAt']),

  // ---- Admin console ----
  // Staff roles, moderation, usage counters, support tickets and reports. Nothing here holds
  // finance content: usage rows carry event kinds and counts only, and free text people write
  // to staff (tickets, report descriptions, staff notes) is AES-GCM encrypted
  // (convex/admin/crypto.ts).
  /** Discord-style staff roles. Higher `position` ranks higher; `system: 'owner'` tops all. */
  adminRoles: defineTable({
    name: v.string(),
    color: v.string(),
    /** Badge: an emoji or an icon key shown next to the name. */
    icon: optionalText,
    position: v.number(),
    permissions: v.array(v.string()),
    /** Shown as a staff badge on public profiles. */
    hoist: v.boolean(),
    mentionable: v.boolean(),
    system: v.optional(v.literal('owner')),
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_position', ['position']),
  adminMembers: defineTable({
    userId: v.id('users'),
    roleIds: v.array(v.id('adminRoles')),
    addedBy: v.optional(v.id('users')),
    addedAt: timestamp,
  }).index('by_user', ['userId']),
  /** Every admin action (who did what to which target); `detail` never holds user content. */
  adminAuditLog: defineTable({
    actorId: v.id('users'),
    action: v.string(),
    targetType: v.string(),
    targetId: optionalText,
    detail: optionalText,
    createdAt: timestamp,
  })
    .index('by_createdAt', ['createdAt'])
    .index('by_actor_createdAt', ['actorId', 'createdAt'])
    .index('by_target', ['targetType', 'targetId']),
  /** Bans and temporary suspensions. Active while `liftedAt` is unset and `expiresAt` is ahead. */
  accountRestrictions: defineTable({
    userId: v.id('users'),
    kind: v.union(v.literal('ban'), v.literal('suspension')),
    /** Encrypted reason (shown to the user and staff). */
    reason: v.string(),
    expiresAt: optionalTime,
    createdBy: v.id('users'),
    createdAt: timestamp,
    liftedAt: optionalTime,
    liftedBy: v.optional(v.id('users')),
  })
    .index('by_user_createdAt', ['userId', 'createdAt'])
    .index('by_createdAt', ['createdAt']),
  /** Staff-only notes about a user (encrypted). */
  adminNotes: defineTable({
    userId: v.id('users'),
    authorId: v.id('users'),
    body: v.string(),
    createdAt: timestamp,
  }).index('by_user_createdAt', ['userId', 'createdAt']),
  /** Daily event counts per whitelisted metric, sharded to spread writes (sum over shards). */
  usageDaily: defineTable({
    day: timestamp,
    metric: v.string(),
    shard: v.number(),
    count: v.number(),
    updatedAt: timestamp,
  })
    .index('by_metric_day_shard', ['metric', 'day', 'shard'])
    .index('by_day', ['day']),
  /** Per-user daily counts per metric (event kinds only). Pruned after 120 days. */
  userUsageDaily: defineTable({
    userId: v.id('users'),
    day: timestamp,
    metric: v.string(),
    count: v.number(),
  })
    .index('by_user_metric_day', ['userId', 'metric', 'day'])
    .index('by_user_day', ['userId', 'day'])
    .index('by_day', ['day']),
  /** Last activity and platform per user (for DAU/WAU/MAU and the users table). */
  userActivity: defineTable({
    userId: v.id('users'),
    firstSeenAt: timestamp,
    lastActiveAt: timestamp,
    lastActiveDay: timestamp,
    lastPlatform: optionalText,
  })
    .index('by_user', ['userId'])
    .index('by_lastActiveAt', ['lastActiveAt']),
  /** Daily activity counts per group (messages and ledger events; never their content). */
  groupActivityDaily: defineTable({
    groupId: v.id('groups'),
    day: timestamp,
    count: v.number(),
  })
    .index('by_group_day', ['groupId', 'day'])
    .index('by_day', ['day']),
  /** Sign-ins, failed sign-ins, MFA changes, bans and admin access. Identifiers are hashed. */
  securityEvents: defineTable({
    kind: v.string(),
    userId: v.optional(v.id('users')),
    actorId: v.optional(v.id('users')),
    identifierHash: optionalText,
    platform: optionalText,
    createdAt: timestamp,
  })
    .index('by_createdAt', ['createdAt'])
    .index('by_kind_createdAt', ['kind', 'createdAt'])
    .index('by_user_createdAt', ['userId', 'createdAt']),
  supportTickets: defineTable({
    number: v.number(),
    userId: v.id('users'),
    category: v.string(),
    /** Encrypted. */
    subject: v.string(),
    status: v.union(
      v.literal('open'),
      v.literal('pending'),
      v.literal('resolved'),
      v.literal('closed'),
    ),
    priority: v.union(
      v.literal('low'),
      v.literal('normal'),
      v.literal('high'),
      v.literal('urgent'),
    ),
    assigneeId: v.optional(v.id('users')),
    /** AI triage (the summary is encrypted). */
    aiCategory: optionalText,
    aiPriority: optionalText,
    aiSummary: optionalText,
    aiTriagedAt: optionalTime,
    duplicateOf: v.optional(v.id('supportTickets')),
    messageCount: v.number(),
    lastMessageAt: timestamp,
    lastAuthor: v.union(v.literal('user'), v.literal('staff')),
    /** Staff replied since the user last opened the ticket. */
    userUnread: v.boolean(),
    createdAt: timestamp,
    updatedAt: timestamp,
    closedAt: optionalTime,
    /** A crash this ticket was opened from (`crashReports.clientId`) and its group. */
    crashClientId: optionalText,
    crashGroupId: v.optional(v.id('crashGroups')),
  })
    .index('by_user_updatedAt', ['userId', 'updatedAt'])
    .index('by_crashClientId', ['crashClientId'])
    .index('by_crashGroup', ['crashGroupId'])
    .index('by_status_updatedAt', ['status', 'updatedAt'])
    .index('by_assignee_updatedAt', ['assigneeId', 'updatedAt'])
    .index('by_updatedAt', ['updatedAt'])
    .index('by_number', ['number']),
  /** Ticket thread. `internal` notes are staff-only. Bodies are encrypted. */
  supportMessages: defineTable({
    ticketId: v.id('supportTickets'),
    authorId: v.id('users'),
    author: v.union(v.literal('user'), v.literal('staff'), v.literal('system')),
    internal: v.boolean(),
    body: v.string(),
    createdAt: timestamp,
  }).index('by_ticket_createdAt', ['ticketId', 'createdAt']),
  /** Staff reply templates. */
  cannedReplies: defineTable({
    title: v.string(),
    body: v.string(),
    createdBy: v.id('users'),
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_updatedAt', ['updatedAt']),
  /** User reports. The description is encrypted; reported messages are referenced, not copied. */
  reports: defineTable({
    reporterId: v.id('users'),
    targetType: v.union(
      v.literal('user'),
      v.literal('group'),
      v.literal('message'),
      v.literal('bug'),
    ),
    targetUserId: v.optional(v.id('users')),
    targetGroupId: v.optional(v.id('groups')),
    targetMessageId: optionalText,
    reason: v.string(),
    description: v.string(),
    status: v.union(v.literal('open'), v.literal('dismissed'), v.literal('actioned')),
    resolution: optionalText,
    handledBy: v.optional(v.id('users')),
    handledAt: optionalTime,
    createdAt: timestamp,
  })
    .index('by_status_createdAt', ['status', 'createdAt'])
    .index('by_reporter_createdAt', ['reporterId', 'createdAt'])
    .index('by_targetUser', ['targetUserId']),
  /** System notices shown to every user while active. */
  announcements: defineTable({
    title: v.string(),
    body: v.string(),
    severity: v.union(v.literal('info'), v.literal('warning'), v.literal('critical')),
    active: v.boolean(),
    startsAt: timestamp,
    endsAt: optionalTime,
    createdBy: v.id('users'),
    createdAt: timestamp,
    updatedAt: timestamp,
  }).index('by_active_startsAt', ['active', 'startsAt']),
  /** Console settings and counters (key/value). */
  adminSettings: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: timestamp,
    updatedBy: v.optional(v.id('users')),
  }).index('by_key', ['key']),
  /**
   * Crash occurrences reported by the apps. Diagnostics only: scrubbed error name and title,
   * versions, platform and device class. Stack, component stack, breadcrumbs and the scrubbed
   * message are encrypted in `details`. The install id is a salted hash. Pruned after 30 days.
   */
  crashReports: defineTable({
    groupId: v.id('crashGroups'),
    /** Client-generated id, so a support ticket can link to a report that is still queued. */
    clientId: v.string(),
    userId: v.optional(v.id('users')),
    installHash: v.string(),
    kind: v.string(),
    platform: v.string(),
    appVersion: v.string(),
    /** The backend version that received the report (authoritative). */
    backendVersion: v.string(),
    /** The backend version the client last saw (from `system.info`). */
    clientBackendVersion: optionalText,
    channel: optionalText,
    osVersion: optionalText,
    deviceModel: optionalText,
    jsEngine: optionalText,
    route: optionalText,
    convexCode: optionalText,
    online: v.boolean(),
    skew: optionalText,
    /** Encrypted JSON: message, stack, componentStack, breadcrumbs. */
    details: v.string(),
    occurredAt: timestamp,
    receivedAt: timestamp,
  })
    .index('by_group_receivedAt', ['groupId', 'receivedAt'])
    .index('by_receivedAt', ['receivedAt'])
    .index('by_install_receivedAt', ['installHash', 'receivedAt'])
    .index('by_clientId', ['clientId']),
  /** Crashes grouped by fingerprint (error name, normalized message, top stack frames). */
  crashGroups: defineTable({
    fingerprint: v.string(),
    name: v.string(),
    /** Scrubbed, normalized message. */
    title: v.string(),
    topFrame: optionalText,
    status: v.union(
      v.literal('new'),
      v.literal('investigating'),
      v.literal('resolved'),
      v.literal('regressed'),
    ),
    resolvedInVersion: optionalText,
    count: v.number(),
    userCount: v.number(),
    /** Capped list of affected users (for counting distinct users). */
    affectedUserIds: v.array(v.id('users')),
    versions: v.array(v.object({ version: v.string(), count: v.number() })),
    platforms: v.array(v.object({ platform: v.string(), count: v.number() })),
    lastVersion: v.string(),
    skewCount: v.number(),
    firstSeen: timestamp,
    lastSeen: timestamp,
    lastSpikeAlertAt: optionalTime,
    /** Encrypted JSON from the AI diagnosis. */
    aiDiagnosis: optionalText,
    aiDiagnosedAt: optionalTime,
  })
    .index('by_fingerprint', ['fingerprint'])
    .index('by_lastSeen', ['lastSeen'])
    .index('by_status_lastSeen', ['status', 'lastSeen']),
  /** Alerts for staff with VIEW_CRASHES: new groups, spikes, regressions, version skew. */
  crashAlerts: defineTable({
    kind: v.union(v.literal('new'), v.literal('spike'), v.literal('regression'), v.literal('skew')),
    groupId: v.optional(v.id('crashGroups')),
    /** Dedupe key ("skew:1.11.2>1.10.1:2026-11-29"). */
    key: v.string(),
    detail: v.string(),
    createdAt: timestamp,
    acknowledgedAt: optionalTime,
    acknowledgedBy: v.optional(v.id('users')),
  })
    .index('by_createdAt', ['createdAt'])
    .index('by_key', ['key'])
    .index('by_acknowledgedAt', ['acknowledgedAt', 'createdAt']),
});
