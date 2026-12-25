import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { prependExecutablePath } from './workflow-shell';

const root = join(__dirname, '..', '..');
const scriptPath = join(root, 'scripts', 'validate.mjs');
const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeStubExecutable(dir: string, name: string, scriptBody: string): void {
  const filePath = join(dir, name);
  writeFileSync(filePath, `#!/usr/bin/env bash\n${scriptBody}\n`, 'utf8');
  chmodSync(filePath, 0o755);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('unified validation runner (scripts/validate.mjs)', () => {
  it('supplies non-sensitive fallback Expo env defaults when unset and preserves caller values', () => {
    const stubDir = createTempDir('finapp-validate-expo-');
    const envLog = join(stubDir, 'expo-env.log');

    writeStubExecutable(
      stubDir,
      'bun',
      `printf '%s|%s|%s|%s\\n' "$*" "$EXPO_PUBLIC_CONVEX_URL" "$EXPO_PUBLIC_CONVEX_SITE_URL" "$EXPO_PUBLIC_APP_ENV" >> "${envLog}"`,
    );

    const cleanEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: prependExecutablePath(stubDir),
      EXPO_PUBLIC_CONVEX_URL: '',
      EXPO_PUBLIC_CONVEX_SITE_URL: '',
      EXPO_PUBLIC_APP_ENV: '',
    };

    const withDefaults = spawnSync(process.execPath, [scriptPath, '--only', 'expo:doctor'], {
      cwd: root,
      env: cleanEnv,
      encoding: 'utf8',
    });
    expect(withDefaults.status, withDefaults.stderr).toBe(0);

    const withOverrides = spawnSync(process.execPath, [scriptPath, '--only', 'expo:doctor'], {
      cwd: root,
      env: {
        ...cleanEnv,
        EXPO_PUBLIC_CONVEX_URL: 'https://custom.convex.cloud',
        EXPO_PUBLIC_APP_ENV: 'staging',
      },
      encoding: 'utf8',
    });
    expect(withOverrides.status, withOverrides.stderr).toBe(0);

    const lines = readFileSync(envLog, 'utf8').trim().split('\n');
    expect(lines).toEqual([
      'run --cwd apps/mobile expo:doctor|https://keen-corgi-894.convex.cloud|https://keen-corgi-894.convex.site|production',
      'run --cwd apps/mobile expo:doctor|https://custom.convex.cloud|https://keen-corgi-894.convex.site|staging',
    ]);
  });

  it('switches Convex codegen between dry-run and full mode based on CONVEX_DEPLOYMENT', () => {
    const stubDir = createTempDir('finapp-validate-convex-');
    const logFile = join(stubDir, 'bunx.log');

    writeStubExecutable(stubDir, 'bunx', `printf '%s\\n' "$*" >> "${logFile}"`);

    const baseEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: prependExecutablePath(stubDir),
    };

    const dryRun = spawnSync(process.execPath, [scriptPath, '--only', 'convex:codegen'], {
      cwd: root,
      env: { ...baseEnv, CONVEX_DEPLOYMENT: '' },
      encoding: 'utf8',
    });
    expect(dryRun.status, dryRun.stderr).toBe(0);
    expect(dryRun.stdout).toContain('CONVEX_DEPLOYMENT is unset');

    const fullRun = spawnSync(process.execPath, [scriptPath, '--only', 'convex:codegen'], {
      cwd: root,
      env: { ...baseEnv, CONVEX_DEPLOYMENT: 'prod:example' },
      encoding: 'utf8',
    });
    expect(fullRun.status, fullRun.stderr).toBe(0);

    const invocations = readFileSync(logFile, 'utf8').trim().split('\n');
    expect(invocations).toEqual([
      'convex codegen --system-udfs --dry-run --typecheck disable',
      'convex codegen',
    ]);
  });

  it('allows --skip-docker-compose locally but rejects it when CI is set', () => {
    const localResult = spawnSync(
      process.execPath,
      [scriptPath, '--only', 'docker:compose', '--skip-docker-compose'],
      {
        cwd: root,
        env: { ...process.env, CI: '' },
        encoding: 'utf8',
      },
    );
    expect(localResult.status, localResult.stderr).toBe(0);
    expect(localResult.stdout).toContain('skipped via --skip-docker-compose');

    const ciResult = spawnSync(
      process.execPath,
      [scriptPath, '--only', 'docker:compose', '--skip-docker-compose'],
      {
        cwd: root,
        env: { ...process.env, CI: 'true' },
        encoding: 'utf8',
      },
    );
    expect(ciResult.status).toBe(1);
    expect(ciResult.stderr).toContain('--skip-docker-compose is not allowed when CI is set');
  });

  it('fails strictly on non-zero exit codes, unknown options, and unknown steps', () => {
    const stubDir = createTempDir('finapp-validate-fail-');
    mkdirSync(stubDir, { recursive: true });
    writeStubExecutable(stubDir, 'bun', 'exit 42');

    const failedStep = spawnSync(process.execPath, [scriptPath, '--only', 'version:check'], {
      cwd: root,
      env: { ...process.env, PATH: prependExecutablePath(stubDir) },
      encoding: 'utf8',
    });
    expect(failedStep.status).toBe(42);
    expect(failedStep.stderr).toContain('failed with exit code 42');

    const unknownStep = spawnSync(process.execPath, [scriptPath, '--only', 'does-not-exist'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(unknownStep.status).toBe(1);
    expect(unknownStep.stderr).toContain('Unknown validation step');

    const unknownFlag = spawnSync(process.execPath, [scriptPath, '--nope'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(unknownFlag.status).toBe(1);
    expect(unknownFlag.stderr).toContain('Unknown option');
  });
});
