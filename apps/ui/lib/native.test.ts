import { describe, expect, it } from 'vitest';
import { NATIVE_ONLY } from './native';
import { readRepoFile, valueExports } from './testing/source';

const webExports = valueExports(readRepoFile('packages/ui/src/web/index.tsx'));
const nativeExports = valueExports(readRepoFile('packages/ui/src/native/index.tsx'));

/** Helpers covered by another entry's description (ToastViewport). */
const COVERED_ELSEWHERE = new Set(['dismissToast', 'hasToastViewport']);

describe('native docs', () => {
  it('documents every native-only export of @finapp/ui/native', () => {
    const documented = new Set(NATIVE_ONLY.map((entry) => entry.name));
    const missing = [...nativeExports].filter(
      (name) => !webExports.has(name) && !documented.has(name) && !COVERED_ELSEWHERE.has(name),
    );
    expect(missing).toEqual([]);
  });

  it('points every native-only entry at a source file that exports it', () => {
    for (const entry of NATIVE_ONLY) {
      expect(nativeExports.has(entry.name), entry.name).toBe(true);
      expect(readRepoFile(entry.source), entry.name).toContain(entry.name);
    }
  });
});
