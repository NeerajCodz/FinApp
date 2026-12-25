#!/usr/bin/env node
/**
 * Unified CI-parity validation runner shared by local `bun run validate`,
 * `bun run expo:doctor`, `bun run convex:validate`, and `.github/workflows/ci.yml`.
 *
 * Uses only Node built-in modules for cross-platform execution.
 */
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_EXPO_ENV = Object.freeze({
  EXPO_PUBLIC_CONVEX_URL: 'https://keen-corgi-894.convex.cloud',
  EXPO_PUBLIC_CONVEX_SITE_URL: 'https://keen-corgi-894.convex.site',
  EXPO_PUBLIC_APP_ENV: 'production',
});

export const STEP_NAMES = Object.freeze([
  'version:check',
  'workflows:check-timeouts',
  'workflows:check-routing',
  'docker:compose',
  'docker:check',
  'convex:codegen',
  'expo:doctor',
  'typecheck',
  'test',
  'lint',
  'format:check',
]);

export function isCI(env = process.env) {
  const raw = env.CI?.trim().toLowerCase();
  return Boolean(raw && raw !== '0' && raw !== 'false');
}

/**
 * Populates non-sensitive fallback Expo environment variables only when unset
 * or blank, while preserving any caller-provided values.
 */
export function resolveExpoEnv(env = process.env) {
  const resolved = { ...env };
  for (const [key, fallback] of Object.entries(DEFAULT_EXPO_ENV)) {
    if (!resolved[key] || !String(resolved[key]).trim()) {
      resolved[key] = fallback;
    }
  }
  return resolved;
}

/**
 * Resolves the Convex codegen command based on whether CONVEX_DEPLOYMENT is set.
 */
export function getConvexCodegenCommand(env = process.env) {
  const deployment = env.CONVEX_DEPLOYMENT?.trim();
  if (deployment) {
    return {
      command: 'bunx',
      args: ['convex', 'codegen'],
      mode: 'full',
      notice: null,
    };
  }
  return {
    command: 'bunx',
    args: ['convex', 'codegen', '--system-udfs', '--dry-run', '--typecheck', 'disable'],
    mode: 'dry-run',
    notice: 'CONVEX_DEPLOYMENT is unset; running local dry-run codegen only.',
  };
}

export function parseArgs(argv) {
  const only = [];
  let skipDockerCompose = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--skip-docker-compose') {
      skipDockerCompose = true;
    } else if (arg === '--only') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        throw new Error('Option "--only" requires a step name or comma-separated list of steps.');
      }
      i += 1;
      for (const item of value.split(',')) {
        const trimmed = item.trim();
        if (trimmed) {
          only.push(trimmed);
        }
      }
    } else if (arg.startsWith('--only=')) {
      const value = arg.slice('--only='.length);
      if (!value.trim()) {
        throw new Error('Option "--only=" requires a step name or comma-separated list of steps.');
      }
      for (const item of value.split(',')) {
        const trimmed = item.trim();
        if (trimmed) {
          only.push(trimmed);
        }
      }
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  for (const stepName of only) {
    if (!STEP_NAMES.includes(stepName)) {
      throw new Error(
        `Unknown validation step "${stepName}". Valid steps: ${STEP_NAMES.join(', ')}`,
      );
    }
  }

  return { only, skipDockerCompose, help };
}

export function buildValidationSteps(options = {}) {
  const { env = process.env, only = [], skipDockerCompose = false } = options;

  if (skipDockerCompose && isCI(env)) {
    throw new Error('--skip-docker-compose is not allowed when CI is set.');
  }

  const convex = getConvexCodegenCommand(env);

  const allSteps = [
    {
      name: 'version:check',
      command: 'bun',
      args: ['run', 'version:check'],
      env,
      notice: null,
    },
    {
      name: 'workflows:check-timeouts',
      command: 'bun',
      args: ['run', 'workflows:check-timeouts'],
      env,
      notice: null,
    },
    {
      name: 'workflows:check-routing',
      command: 'bun',
      args: ['run', 'workflows:check-routing'],
      env,
      notice: null,
    },
    {
      name: 'docker:compose',
      command: 'docker',
      args: ['compose', 'config', '--quiet'],
      env,
      notice: null,
      skipped: skipDockerCompose,
    },
    {
      name: 'docker:check',
      command: 'bun',
      args: ['run', 'docker:check'],
      env,
      notice: null,
    },
    {
      name: 'convex:codegen',
      command: convex.command,
      args: convex.args,
      env,
      notice: convex.notice,
    },
    {
      name: 'expo:doctor',
      command: 'bun',
      args: ['run', '--cwd', 'apps/mobile', 'expo:doctor'],
      env: resolveExpoEnv(env),
      notice: null,
    },
    {
      name: 'typecheck',
      command: 'bun',
      args: ['run', 'typecheck'],
      env,
      notice: null,
    },
    {
      name: 'test',
      command: 'bun',
      args: ['run', 'test'],
      env,
      notice: null,
    },
    {
      name: 'lint',
      command: 'bun',
      args: ['run', 'lint'],
      env,
      notice: null,
    },
    {
      name: 'format:check',
      command: 'bun',
      args: ['run', 'format:check'],
      env,
      notice: null,
    },
  ];

  if (only.length === 0) {
    return allSteps;
  }

  const selected = new Set(only);
  return allSteps.filter((step) => selected.has(step.name));
}

function printUsage() {
  console.log(
    [
      'Usage: node scripts/validate.mjs [options]',
      '',
      'Options:',
      '  --only <steps>           Run only the specified step(s) (comma-separated or repeatable).',
      '  --skip-docker-compose    Skip `docker compose config --quiet` locally (disallowed in CI).',
      '  -h, --help               Show this help message.',
      '',
      `Available steps: ${STEP_NAMES.join(', ')}`,
    ].join('\n'),
  );
}

function runStep(step, index, total) {
  const prefix = `[${index + 1}/${total}] ${step.name}`;

  if (step.skipped) {
    console.log(`==> ${prefix} (skipped via --skip-docker-compose)`);
    return 0;
  }

  console.log(`==> ${prefix}`);
  if (step.notice) {
    console.log(step.notice);
  }

  const result = spawnSync(step.command, step.args, {
    cwd: root,
    env: step.env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (result.error) {
    if (result.error.code === 'ENOENT' && step.name === 'docker:compose') {
      console.error(
        'Error: "docker" command not found. Install Docker with Compose support, or re-run locally with --skip-docker-compose to skip Compose validation.',
      );
    } else {
      console.error(`Error running ${step.name}: ${result.error.message}`);
    }
    return 1;
  }

  if (result.signal) {
    console.error(`Step "${step.name}" terminated by signal ${result.signal}.`);
    return 1;
  }

  if (result.status !== 0) {
    console.error(`Step "${step.name}" failed with exit code ${result.status ?? 1}.`);
    return result.status ?? 1;
  }

  return 0;
}

function main(argv = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    printUsage();
    process.exit(1);
  }

  if (parsed.help) {
    printUsage();
    process.exit(0);
  }

  let steps;
  try {
    steps = buildValidationSteps({
      env: process.env,
      only: parsed.only,
      skipDockerCompose: parsed.skipDockerCompose,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  for (let i = 0; i < steps.length; i += 1) {
    const exitCode = runStep(steps[i], i, steps.length);
    if (exitCode !== 0) {
      process.exit(exitCode);
    }
  }

  console.log(`Validation passed (${steps.length} step(s)).`);
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main();
}
