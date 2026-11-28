const MAX_PUSH_READ_RETRY_DELAY_MS = 30_000;

/** Back off exhausted retry batches without leaving queued push reads stuck indefinitely. */
export function nextPushReadRetryDelay(previousDelayMs: number): number {
  return Math.min(previousDelayMs > 0 ? previousDelayMs * 2 : 1_000, MAX_PUSH_READ_RETRY_DELAY_MS);
}

export async function retryPushRead(
  markRead: () => Promise<void>,
  isActive: () => boolean,
  wait: (delayMs: number) => Promise<void>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 3 && isActive(); attempt++) {
    try {
      await markRead();
      return true;
    } catch (error) {
      if (!isActive()) return false;
      if (attempt === 2) throw error;
      await wait(500 * 2 ** attempt);
    }
  }
  return false;
}
