import { describe, expect, it } from 'vitest';
import { nextBackgroundAt } from '../../apps/mobile/lib/security/app-lock-lifecycle';

describe('app lock background lifecycle', () => {
  it('clears stale background time after sign-out and preserves inactive resumes', () => {
    const startedAt = 1_000;

    expect(nextBackgroundAt('active', 'background', null, true, startedAt)).toBe(startedAt);
    expect(nextBackgroundAt('background', 'inactive', startedAt, true, 2_000)).toBe(startedAt);
    expect(nextBackgroundAt('inactive', 'active', startedAt, true, 3_000)).toBeNull();
    expect(nextBackgroundAt('background', 'inactive', startedAt, false, 2_000)).toBeNull();
  });
});
