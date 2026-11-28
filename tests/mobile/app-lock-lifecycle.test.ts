import { describe, expect, it } from 'vitest';
import { nextBackgroundAt } from '../../apps/mobile/lib/security/app-lock-lifecycle';
import { shouldRelockAfterResume } from '../../apps/mobile/lib/security/appLockLifecycle';

describe('app lock lifecycle', () => {
  it('clears stale background time after sign-out and preserves inactive resumes', () => {
    const startedAt = 1_000;

    expect(nextBackgroundAt('active', 'background', null, true, startedAt)).toBe(startedAt);
    expect(nextBackgroundAt('background', 'inactive', startedAt, true, 2_000)).toBe(startedAt);
    expect(nextBackgroundAt('inactive', 'active', startedAt, true, 3_000)).toBeNull();
    expect(nextBackgroundAt('background', 'inactive', startedAt, false, 2_000)).toBeNull();
  });

  it('honors an elapsed timeout when iOS resumes through inactive', () => {
    const backgroundAt = 10_000;

    expect(shouldRelockAfterResume('inactive', backgroundAt, backgroundAt + 5 * 60_000, 5)).toBe(
      true,
    );
    expect(
      shouldRelockAfterResume('inactive', backgroundAt, backgroundAt + 5 * 60_000 - 1, 5),
    ).toBe(false);
  });

  it('does not lock without a recorded background interval', () => {
    expect(shouldRelockAfterResume('inactive', null, 60 * 60_000, 5)).toBe(false);
  });
});
