/**
 * Where the next incremental pull starts. The stored sync cursor holds the highest applied
 * revision (`revision:<n>`). Versions up to 1.12.0 stored Convex's `continueCursor` instead, and
 * once a page reported `isDone` that cursor pointed past the end of the range, so every later
 * change (an archive made on the web, a cron, another device) was silently never pulled. Such a
 * cursor is `legacy`: the device re-reads its snapshot once and continues by revision.
 */
export type PullStart = { kind: 'revision'; afterRevision: bigint } | { kind: 'legacy' };

const PREFIX = 'revision:';

export function revisionCursor(revision: bigint | string): string {
  return `${PREFIX}${BigInt(revision).toString()}`;
}

export function pullStart(cursor: string | null): PullStart {
  if (cursor === null) return { kind: 'revision', afterRevision: 0n };
  if (cursor.startsWith(PREFIX)) {
    const value = cursor.slice(PREFIX.length);
    if (/^\d+$/.test(value)) return { kind: 'revision', afterRevision: BigInt(value) };
  }
  return { kind: 'legacy' };
}
