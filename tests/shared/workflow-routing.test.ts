import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { bashPath, prependExecutablePath } from './workflow-shell';

const root = join(__dirname, '..', '..');
const workflowsDir = join(root, '.github', 'workflows');
const scriptPath = join(root, 'scripts', 'check-workflow-routing.mjs');
const tempDirs: string[] = [];

type WorkflowStep = {
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
};

type WorkflowJob = {
  if?: string;
  needs?: string | string[];
  'runs-on'?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  steps?: WorkflowStep[];
};

type WorkflowDoc = {
  name?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
  jobs: Record<string, WorkflowJob>;
};

function loadWorkflow(filename: string): WorkflowDoc {
  return YAML.parse(readFileSync(join(workflowsDir, filename), 'utf8')) as WorkflowDoc;
}

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function copyRepoWorkflowsToTemp(): string {
  const dir = makeTempDir('finapp-routing-');
  for (const name of [
    'ci.yml',
    'convex-deploy.yml',
    'release.yml',
    'android-release.yml',
    'promote-prod.yml',
  ]) {
    copyFileSync(join(workflowsDir, name), join(dir, name));
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('workflow routing and attestation policy check', () => {
  it('passes against the repository .github/workflows directory', () => {
    const output = execFileSync(process.execPath, [scriptPath], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(output).toContain('Checked 5 workflow file(s)');
    expect(output).toContain('branch routing, prod ref guards, and pre-publish attestation');
  });

  it('fails when ci.yml omits prod from push branches', () => {
    const dir = copyRepoWorkflowsToTemp();
    const ciPath = join(dir, 'ci.yml');
    writeFileSync(
      ciPath,
      readFileSync(ciPath, 'utf8').replace('branches: [main, prod]', 'branches: [main]'),
      'utf8',
    );

    const res = spawnSync(process.execPath, [scriptPath, dir], { cwd: root, encoding: 'utf8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('ci.yml');
    expect(res.stderr).toContain('must include both `main` and `prod`');
  });

  it('fails when convex-deploy.yml or release.yml targets main instead of prod', () => {
    const dir = copyRepoWorkflowsToTemp();
    const deployPath = join(dir, 'convex-deploy.yml');
    writeFileSync(
      deployPath,
      readFileSync(deployPath, 'utf8').replace('branches: [prod]', 'branches: [main]'),
      'utf8',
    );

    const res = spawnSync(process.execPath, [scriptPath, dir], { cwd: root, encoding: 'utf8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('convex-deploy.yml');
    expect(res.stderr).toContain('must not trigger automated production deploys on `main`');
  });

  it('fails when android-release.yml omits refs/heads/prod guards or uploads before attesting', () => {
    const dir = copyRepoWorkflowsToTemp();
    const androidPath = join(dir, 'android-release.yml');
    const broken = readFileSync(androidPath, 'utf8')
      .replaceAll('\r\n', '\n')
      .replaceAll("    if: github.ref == 'refs/heads/prod'\n", '')
      .replace(
        /- name: Attest build provenance[\s\S]*?- name: Attach APKs and checksums to the release[\s\S]*$/,
        [
          '- name: Attach APKs and checksums to the release',
          '        run: gh release upload "$RELEASE_TAG" finapp-v*.apk SHA256SUMS.txt --clobber',
          '      - name: Attest build provenance',
          '        uses: actions/attest-build-provenance@e8998f949152b193b063cb0ec769d69d929409be # v2.4.0',
          '',
        ].join('\n'),
      );
    writeFileSync(androidPath, broken, 'utf8');

    const res = spawnSync(process.execPath, [scriptPath, dir], { cwd: root, encoding: 'utf8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('android-release.yml');
    expect(res.stderr).toContain('job "build"');
    expect(res.stderr).toContain('job "publish"');
    expect(res.stderr).toContain('before uploading or publishing release assets');
  });
});

describe('Vercel Git deployment policy', () => {
  it('allows automatic Git deployments only from prod for each app', () => {
    for (const app of ['web', 'admin', 'docs', 'ui']) {
      const config = JSON.parse(readFileSync(join(root, 'apps', app, 'vercel.json'), 'utf8'));
      expect(config.git.deploymentEnabled, app).toEqual({ '**': false, prod: true });
    }
  });
});

describe('android-release.yml hardening', () => {
  const androidRelease = loadWorkflow('android-release.yml');

  it('enforces refs/heads/prod on build and publish and attests before uploading', () => {
    expect(androidRelease.permissions).toEqual({ contents: 'read' });
    expect(androidRelease.jobs.build?.if).toBe("github.ref == 'refs/heads/prod'");
    expect(androidRelease.jobs.publish?.if).toBe("github.ref == 'refs/heads/prod'");
    expect(androidRelease.jobs.publish?.['timeout-minutes']).toBe(20);

    const steps = androidRelease.jobs.publish?.steps ?? [];
    const prepareIdx = steps.findIndex((step) => step.name === 'Prepare APKs and checksums');
    const attestIdx = steps.findIndex((step) =>
      step.uses?.startsWith('actions/attest-build-provenance@'),
    );
    const uploadIdx = steps.findIndex(
      (step) => step.name === 'Attach APKs and checksums to the release',
    );

    expect(prepareIdx).toBeGreaterThanOrEqual(0);
    expect(attestIdx).toBeGreaterThan(prepareIdx);
    expect(uploadIdx).toBeGreaterThan(attestIdx);
    expect(steps[prepareIdx]?.run).toContain('gh release view "$tag"');
    expect(steps[prepareIdx]?.run).not.toContain('gh release upload');
    expect(steps[uploadIdx]?.run).toContain('gh release upload "$RELEASE_TAG"');
  });

  it('executes publish preparation script: validates SemVer, verifies release, hashes APKs, and writes heredoc GITHUB_ENV', () => {
    const steps = androidRelease.jobs.publish?.steps ?? [];
    const prepareStep = steps.find((step) => step.name === 'Prepare APKs and checksums');
    expect(prepareStep?.run).toBeTruthy();

    const sandbox = makeTempDir('finapp-android-prepare-');
    const binDir = join(sandbox, 'bin');
    const apksDir = join(sandbox, 'apks');
    const ghLog = join(sandbox, 'gh.log');
    const githubEnv = join(sandbox, 'github.env');

    mkdirSync(binDir, { recursive: true });
    mkdirSync(apksDir, { recursive: true });
    writeFileSync(join(sandbox, 'version.json'), JSON.stringify({ version: '1.13.5' }), 'utf8');
    const apkNames = ['', '-arm64-v8a', '-armeabi-v7a', '-x86', '-x86_64'].map(
      (suffix) => `finapp-v1_13_5${suffix}.apk`,
    );
    for (const name of apkNames) {
      writeFileSync(join(apksDir, name), 'synthetic-apk-bytes', 'utf8');
    }
    writeFileSync(githubEnv, '', 'utf8');

    const stubGh = join(binDir, 'gh');
    writeFileSync(stubGh, `#!/usr/bin/env bash\necho "$@" >> "${ghLog}"\n`, 'utf8');
    chmodSync(stubGh, 0o755);

    const ok = spawnSync(bashPath, ['-euo', 'pipefail', '-c', prepareStep!.run!], {
      cwd: sandbox,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: prependExecutablePath(binDir),
        GH_TOKEN: 'dummy-token',
        INPUT_VERSION: '',
        GITHUB_ENV: githubEnv,
      },
    });

    expect(ok.status, ok.stderr).toBe(0);
    expect(readFileSync(ghLog, 'utf8').trim()).toBe('release view finapp-v1.13.5');
    expect(existsSync(join(apksDir, 'SHA256SUMS.txt'))).toBe(true);
    const checksums = readFileSync(join(apksDir, 'SHA256SUMS.txt'), 'utf8').trim().split('\n');
    expect(checksums.map((line) => line.replace(/^[\da-f]{64} [ *]/, ''))).toEqual(apkNames);
    const envContent = readFileSync(githubEnv, 'utf8');
    expect(envContent).toMatch(
      /^RELEASE_TAG<<EOF_[0-9a-f]{32}\nfinapp-v1\.13\.5\nEOF_[0-9a-f]{32}\n$/,
    );

    rmSync(join(apksDir, 'finapp-v1_13_5-x86.apk'));
    const missing = spawnSync(bashPath, ['-euo', 'pipefail', '-c', prepareStep!.run!], {
      cwd: sandbox,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: prependExecutablePath(binDir),
        INPUT_VERSION: '',
        GITHUB_ENV: githubEnv,
      },
    });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toContain('Missing or empty release APK: finapp-v1_13_5-x86.apk');

    // Invalid SemVer input must be rejected before calling gh.
    const bad = spawnSync(bashPath, ['-euo', 'pipefail', '-c', prepareStep!.run!], {
      cwd: sandbox,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: prependExecutablePath(binDir),
        GH_TOKEN: 'dummy-token',
        INPUT_VERSION: '1.0.0; rm -rf /',
        GITHUB_ENV: githubEnv,
      },
    });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('Invalid release version format');
  });
});

describe('promote-prod.yml manual promotion workflow', () => {
  const promoteProd = loadWorkflow('promote-prod.yml');

  it('uses workflow_dispatch only, minimal permissions, and explicit timeout', () => {
    expect(promoteProd.on).toHaveProperty('workflow_dispatch');
    expect(promoteProd.on).not.toHaveProperty('push');
    expect(promoteProd.permissions).toEqual({ contents: 'read' });
    expect(promoteProd.jobs.promote?.['runs-on']).toBe('ubuntu-latest');
    expect(promoteProd.jobs.promote?.['timeout-minutes']).toBe(10);
    expect(promoteProd.jobs.promote?.permissions).toEqual({
      contents: 'write',
      'pull-requests': 'write',
    });
  });

  it('skips when prod is up to date, creates a PR when none exists, and edits an existing PR', () => {
    const step = promoteProd.jobs.promote?.steps?.[0];
    expect(step?.run).toBeTruthy();

    function runPromoteScenario(options: { aheadBy: number; existingPr: string; draft?: string }) {
      const sandbox = makeTempDir('finapp-promote-');
      const binDir = join(sandbox, 'bin');
      const ghLog = join(sandbox, 'gh.log');
      mkdirSync(binDir, { recursive: true });

      const comparePayload = JSON.stringify({
        ahead_by: options.aheadBy,
        commits:
          options.aheadBy > 0
            ? [{ sha: '1234567890abcdef', commit: { message: 'feat: harden workflows\n\nbody' } }]
            : [],
      });
      writeFileSync(join(sandbox, 'compare.json'), comparePayload, 'utf8');

      const stubGh = join(binDir, 'gh');
      writeFileSync(
        stubGh,
        [
          '#!/usr/bin/env bash',
          `printf '%s\\n' "$*" >> "${ghLog}"`,
          'if [ "$1" = "api" ]; then',
          `  cat "${join(sandbox, 'compare.json')}"`,
          '  exit 0',
          'fi',
          'if [ "$1" = "pr" ] && [ "$2" = "list" ]; then',
          `  printf '%s' "${options.existingPr}"`,
          '  exit 0',
          'fi',
          'echo "https://github.com/NeerajCodz/FinApp/pull/999"',
        ].join('\n'),
        'utf8',
      );
      chmodSync(stubGh, 0o755);

      const res = spawnSync(bashPath, ['-euo', 'pipefail', '-c', step!.run!], {
        cwd: sandbox,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: prependExecutablePath(binDir),
          GH_TOKEN: 'dummy-token',
          GITHUB_REPOSITORY: 'NeerajCodz/FinApp',
          INPUT_DRAFT: options.draft ?? 'false',
        },
      });
      const log = existsSync(ghLog) ? readFileSync(ghLog, 'utf8').trim().split('\n') : [];
      const body = existsSync(join(sandbox, 'pr-body.md'))
        ? readFileSync(join(sandbox, 'pr-body.md'), 'utf8')
        : '';
      return { res, log, body };
    }

    // 1. Up to date -> no PR created or edited
    const upToDate = runPromoteScenario({ aheadBy: 0, existingPr: '' });
    expect(upToDate.res.status, upToDate.res.stderr).toBe(0);
    expect(upToDate.res.stdout).toContain('already up to date');
    expect(upToDate.log).toEqual(['api repos/NeerajCodz/FinApp/compare/prod...main']);

    // 2. Ahead with no existing PR -> creates PR (draft when requested)
    const created = runPromoteScenario({ aheadBy: 3, existingPr: '', draft: 'true' });
    expect(created.res.status, created.res.stderr).toBe(0);
    expect(
      created.log.some((line) => line.startsWith('pr create ') && line.includes('--draft')),
    ).toBe(true);
    expect(created.body).toContain('**3** commit(s) ahead of `prod`');
    expect(created.body).toContain('`12345678` feat: harden workflows');

    // 3. Ahead with existing open PR -> updates existing PR
    const updated = runPromoteScenario({ aheadBy: 5, existingPr: '461' });
    expect(updated.res.status, updated.res.stderr).toBe(0);
    expect(updated.log.some((line) => line.startsWith('pr edit 461 '))).toBe(true);
    expect(updated.res.stdout).toContain('Updated promotion pull request #461');
  });
});
