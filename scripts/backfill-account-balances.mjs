import { execFileSync } from 'node:child_process';
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const FUNCTION_NAME = 'migrations:backfillAccountBalances';

/**
 * Parses the JSON object returned by `convex run migrations:backfillAccountBalances`.
 * `convex run` may emit log lines before the final JSON payload; scan from the last
 * opening brace if direct parsing fails.
 */
export function parseBackfillPageOutput(rawOutput) {
  const trimmed = String(rawOutput ?? '').trim();
  if (!trimmed) {
    throw new Error('EMPTY_BACKFILL_OUTPUT');
  }
  try {
    return validateBackfillPage(JSON.parse(trimmed));
  } catch {
    const start = trimmed.lastIndexOf('{');
    if (start >= 0) {
      return validateBackfillPage(JSON.parse(trimmed.slice(start)));
    }
    throw new Error(`INVALID_BACKFILL_OUTPUT: ${trimmed}`);
  }
}

function validateBackfillPage(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.done !== 'boolean' ||
    typeof value.updated !== 'number' ||
    typeof value.skipped !== 'number' ||
    (value.cursor !== null && typeof value.cursor !== 'string')
  ) {
    throw new Error(`UNEXPECTED_BACKFILL_PAGE: ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * Drives `migrations:backfillAccountBalances` in bounded pages until `done: true`.
 * Safe to re-run: already-reconciled accounts are skipped with 0 transaction reads.
 */
export async function runAccountBalanceBackfill(invoke, options = {}) {
  const maxSteps = options.maxSteps ?? 10_000;
  const log = options.log ?? (() => {});
  let cursor = null;
  let steps = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  const seenCursors = new Set();

  while (true) {
    steps += 1;
    if (steps > maxSteps) {
      throw new Error(`BACKFILL_MAX_STEPS_EXCEEDED:${maxSteps}`);
    }
    const page = validateBackfillPage(await invoke({ cursor }));
    totalUpdated += page.updated;
    totalSkipped += page.skipped;
    log(
      `[backfillAccountBalances] step=${steps} updated=${page.updated} skipped=${page.skipped} done=${page.done}`,
    );
    if (page.done) {
      return { steps, updated: totalUpdated, skipped: totalSkipped };
    }
    if (page.cursor === null) {
      throw new Error('BACKFILL_MISSING_CURSOR');
    }
    if (seenCursors.has(page.cursor)) {
      throw new Error('BACKFILL_CURSOR_LOOP');
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
  }
}

function invokeConvexRun(args, extraFlags) {
  const cliArgs = [
    'x',
    'convex',
    'run',
    '--typecheck',
    'disable',
    '--codegen',
    'disable',
    ...extraFlags,
    FUNCTION_NAME,
    JSON.stringify(args),
  ];
  const stdout = execFileSync('bun', cliArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return parseBackfillPageOutput(stdout);
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const extraFlags = process.argv.slice(2);
  runAccountBalanceBackfill((args) => invokeConvexRun(args, extraFlags), {
    log: (line) => console.log(line),
  })
    .then((summary) => {
      console.log(
        `[backfillAccountBalances] complete: steps=${summary.steps} updated=${summary.updated} skipped=${summary.skipped}`,
      );
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
