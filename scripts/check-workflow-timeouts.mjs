#!/usr/bin/env node
/**
 * Verifies that every GitHub Actions runner job (declaring `runs-on`) under `.github/workflows/`
 * defines a positive integer `timeout-minutes` value, while skipping reusable workflow caller jobs
 * (declaring `uses` without `runs-on`) and rejecting `timeout-minutes` on caller jobs.
 *
 * Usage:
 *   node scripts/check-workflow-timeouts.mjs [workflows-dir]
 */
import console from 'node:console';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const defaultWorkflowsDir = join(root, '.github', 'workflows');

const POSITIVE_INT = /^[1-9]\d*$/;
const BLOCK_SCALAR_HEADER = /(?::|-)\s*[|>][+-]?\d*(?:\s+#.*)?$/;

function getIndent(line) {
  let indent = 0;
  while (indent < line.length && line[indent] === ' ') {
    indent += 1;
  }
  return indent;
}

function stripInlineComment(value) {
  const commentIndex = value.search(/\s+#/);
  const withoutComment = commentIndex === -1 ? value : value.slice(0, commentIndex);
  return withoutComment.trim();
}

/**
 * Parses top-level `jobs:` definitions from a GitHub Actions workflow YAML string.
 * Returns an array of `{ id, hasRunsOn, hasUses, hasTimeout, timeoutRaw }`.
 */
export function parseWorkflowJobs(content) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const jobs = [];

  let inJobs = false;
  let jobIndent = null;
  let currentJob = null;
  let propIndent = null;
  let blockScalarIndent = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    const indent = getIndent(line);

    if (blockScalarIndent !== null) {
      if (indent > blockScalarIndent) {
        continue;
      }
      blockScalarIndent = null;
    }

    if (trimmed.startsWith('#')) {
      continue;
    }

    if (!inJobs) {
      if (indent === 0 && /^jobs\s*:(?:\s*(?:#.*)?)?$/.test(trimmed)) {
        inJobs = true;
      }
      continue;
    }

    if (indent === 0) {
      break;
    }

    if (jobIndent === null) {
      jobIndent = indent;
    }

    if (indent === jobIndent) {
      const jobMatch = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:/.exec(trimmed);
      if (jobMatch) {
        const rawId = jobMatch[1];
        const id =
          (rawId.startsWith('"') && rawId.endsWith('"')) ||
          (rawId.startsWith("'") && rawId.endsWith("'"))
            ? rawId.slice(1, -1)
            : rawId;
        currentJob = {
          id,
          hasRunsOn: false,
          hasUses: false,
          hasTimeout: false,
          timeoutRaw: null,
        };
        jobs.push(currentJob);
        propIndent = null;
      }
      if (BLOCK_SCALAR_HEADER.test(trimmed)) {
        blockScalarIndent = indent;
      }
      continue;
    }

    if (currentJob && indent > jobIndent) {
      if (propIndent === null) {
        propIndent = indent;
      }

      if (indent === propIndent) {
        const propMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
        if (propMatch) {
          const [, key, rawRest] = propMatch;
          if (key === 'runs-on') {
            currentJob.hasRunsOn = true;
          } else if (key === 'uses') {
            currentJob.hasUses = true;
          } else if (key === 'timeout-minutes') {
            currentJob.hasTimeout = true;
            currentJob.timeoutRaw = stripInlineComment(rawRest);
          }
        }
      }

      if (BLOCK_SCALAR_HEADER.test(trimmed)) {
        blockScalarIndent = indent;
      }
    }
  }

  return jobs;
}

/**
 * Validates all jobs in a single workflow file and returns any policy violations.
 */
export function validateWorkflowContent(content, filePath) {
  const jobs = parseWorkflowJobs(content);
  const violations = [];
  let runnerJobCount = 0;

  for (const job of jobs) {
    if (job.hasUses && !job.hasRunsOn) {
      if (job.hasTimeout) {
        violations.push({
          file: filePath,
          jobId: job.id,
          reason:
            'reusable workflow caller job (`uses` without `runs-on`) must not define `timeout-minutes`',
        });
      }
      continue;
    }

    if (!job.hasRunsOn) {
      continue;
    }

    runnerJobCount += 1;

    if (!job.hasTimeout) {
      violations.push({
        file: filePath,
        jobId: job.id,
        reason: 'missing `timeout-minutes`',
      });
    } else if (!POSITIVE_INT.test(job.timeoutRaw ?? '')) {
      violations.push({
        file: filePath,
        jobId: job.id,
        reason: `invalid \`timeout-minutes\` value (${JSON.stringify(job.timeoutRaw ?? '')}); expected a positive integer`,
      });
    }
  }

  return { runnerJobCount, violations };
}

/**
 * Scans every `.yml` / `.yaml` file under `workflowsDir` and validates job timeouts.
 */
export function checkWorkflowTimeouts(workflowsDir = defaultWorkflowsDir) {
  const files = readdirSync(workflowsDir)
    .filter((entry) => /\.ya?ml$/i.test(entry))
    .sort();

  const violations = [];
  let totalRunnerJobs = 0;

  for (const file of files) {
    const absPath = join(workflowsDir, file);
    const displayPath = relative(root, absPath).replace(/\\/g, '/');
    const content = readFileSync(absPath, 'utf8');
    const result = validateWorkflowContent(content, displayPath);
    totalRunnerJobs += result.runnerJobCount;
    violations.push(...result.violations);
  }

  return {
    fileCount: files.length,
    runnerJobCount: totalRunnerJobs,
    violations,
  };
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const targetDir = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : defaultWorkflowsDir;
  const { fileCount, runnerJobCount, violations } = checkWorkflowTimeouts(targetDir);

  if (violations.length > 0) {
    console.error('Workflow timeout policy check failed:');
    for (const violation of violations) {
      console.error(`  - ${violation.file} (job "${violation.jobId}"): ${violation.reason}`);
    }
    process.exit(1);
  }

  console.log(
    `Checked ${fileCount} workflow file(s) and ${runnerJobCount} runner job(s): all runner jobs define a valid timeout-minutes.`,
  );
}
