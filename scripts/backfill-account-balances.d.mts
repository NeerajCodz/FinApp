export interface BackfillPage {
  cursor: string | null;
  done: boolean;
  updated: number;
  skipped: number;
}

export interface BackfillOptions {
  maxSteps?: number;
  log?: (line: string) => void;
}

export interface BackfillSummary {
  steps: number;
  updated: number;
  skipped: number;
}

export function parseBackfillPageOutput(rawOutput: unknown): BackfillPage;

export function runAccountBalanceBackfill(
  invoke: (args: { cursor: string | null }) => BackfillPage | Promise<BackfillPage>,
  options?: BackfillOptions,
): Promise<BackfillSummary>;
