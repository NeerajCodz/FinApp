import { describe, expect, it } from 'vitest';
import type { FinaiLatestReply } from '../../packages/ui/src/ai/finai';
import { collectUnseenReplies, type FinaiActivityTracker } from '../../packages/ui/src/ai/hooks';

const reply = (replyId: string): FinaiLatestReply => ({
  conversationId: `conversation-${replyId}`,
  replyId,
  title: `Reply ${replyId}`,
  preview: '',
  failed: false,
  at: 1,
});

describe('FinAI activity tracking', () => {
  it('preserves seen replies across temporary query unavailability', () => {
    const tracker: FinaiActivityTracker = { userId: undefined, seenReplyIds: null };
    const existing = reply('existing');
    const completedDuringDisconnect = reply('completed-during-disconnect');

    expect(collectUnseenReplies(tracker, 'alice', { replies: [existing] })).toEqual([]);
    expect(collectUnseenReplies(tracker, 'alice', undefined)).toEqual([]);
    expect(
      collectUnseenReplies(tracker, 'alice', {
        replies: [existing, completedDuringDisconnect],
      }),
    ).toEqual([completedDuringDisconnect]);
    expect(
      collectUnseenReplies(tracker, 'alice', {
        replies: [existing, completedDuringDisconnect],
      }),
    ).toEqual([]);
  });

  it('returns no replies while userId is undefined without corrupting the baseline', () => {
    const tracker: FinaiActivityTracker = { userId: undefined, seenReplyIds: null };
    const existing = reply('existing');
    const fresh = reply('fresh');

    expect(collectUnseenReplies(tracker, undefined, { replies: [existing] })).toEqual([]);
    expect(tracker).toEqual({ userId: undefined, seenReplyIds: null });

    expect(collectUnseenReplies(tracker, 'alice', { replies: [existing] })).toEqual([]);
    expect(collectUnseenReplies(tracker, undefined, { replies: [existing, fresh] })).toEqual([]);
    expect(
      collectUnseenReplies(tracker, 'alice', { replies: [existing, fresh] }).map(
        ({ replyId }) => replyId,
      ),
    ).toEqual(['fresh']);
  });

  it('seeds a fresh baseline when the signed-in user changes', () => {
    const tracker: FinaiActivityTracker = { userId: undefined, seenReplyIds: null };
    expect(collectUnseenReplies(tracker, 'alice', { replies: [reply('alice-reply')] })).toEqual([]);

    const existingForBob = reply('bob-existing');
    expect(collectUnseenReplies(tracker, 'bob', { replies: [existingForBob] })).toEqual([]);
    expect(
      collectUnseenReplies(tracker, 'bob', {
        replies: [existingForBob, reply('bob-new')],
      }).map(({ replyId }) => replyId),
    ).toEqual(['bob-new']);
  });

  it('handles user switch when activity is temporarily unavailable before the new baseline loads', () => {
    const tracker: FinaiActivityTracker = { userId: 'alice', seenReplyIds: new Set(['alice-1']) };

    expect(collectUnseenReplies(tracker, 'bob', undefined)).toEqual([]);
    expect(collectUnseenReplies(tracker, 'bob', { replies: [reply('bob-baseline')] })).toEqual([]);
    expect(
      collectUnseenReplies(tracker, 'bob', {
        replies: [reply('bob-baseline'), reply('bob-after')],
      }).map(({ replyId }) => replyId),
    ).toEqual(['bob-after']);
  });
});
