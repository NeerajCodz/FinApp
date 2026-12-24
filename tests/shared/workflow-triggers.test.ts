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
const tempDirs: string[] = [];

type WorkflowStep = {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
};

type WorkflowJob = {
  if?: string;
  needs?: string | string[];
  uses?: string;
  secrets?: string;
  'runs-on'?: string;
  strategy?: {
    matrix?: {
      workspace?: string[];
      target?: string[];
    };
  };
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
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
  const content = readFileSync(join(workflowsDir, filename), 'utf8');
  return YAML.parse(content) as WorkflowDoc;
}

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Bot',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Bot',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

type ActionsEvalContext = {
  cancelled?: boolean;
  github: {
    event_name: string;
    ref?: string;
    repository?: string;
    event?: {
      workflow_run?: {
        event?: string;
        head_branch?: string;
        head_repository?: {
          full_name?: string;
        };
        conclusion?: string;
      };
    };
  };
  needs?: Record<string, { result: string }>;
};

/**
 * Evaluates a subset of GitHub Actions `if:` boolean expressions (`&&`, `||`, `!`,
 * `==`, `!=`, parentheses, `cancelled()`, string literals, and dotted context paths)
 * directly against the expression strings parsed from workflow YAML files.
 */
function evaluateActionsCondition(expression: string, ctx: ActionsEvalContext): boolean {
  const tokens: string[] = [];
  const tokenRegex = /\s*(&&|\|\||==|!=|[()!]|'[^']*'|cancelled\(\)|[A-Za-z_][A-Za-z0-9_.-]*)\s*/gy;
  let lastIndex = 0;
  while (lastIndex < expression.length) {
    tokenRegex.lastIndex = lastIndex;
    const match = tokenRegex.exec(expression);
    if (!match) {
      throw new Error(
        `Unexpected token in Actions expression at offset ${lastIndex}: ${expression.slice(lastIndex)}`,
      );
    }
    tokens.push(match[1]!);
    lastIndex = tokenRegex.lastIndex;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function resolvePath(path: string): unknown {
    let current: unknown = ctx;
    for (const part of path.split('.')) {
      if (current == null || typeof current !== 'object') {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  function parseOr(): unknown {
    let left = parseAnd();
    while (peek() === '||') {
      consume();
      const right = parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  function parseAnd(): unknown {
    let left = parseEquality();
    while (peek() === '&&') {
      consume();
      const right = parseEquality();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  function parseEquality(): unknown {
    let left = parseUnary();
    while (peek() === '==' || peek() === '!=') {
      const op = consume();
      const right = parseUnary();
      left = op === '==' ? left === right : left !== right;
    }
    return left;
  }

  function parseUnary(): unknown {
    if (peek() === '!') {
      consume();
      return !parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): unknown {
    const token = consume();
    if (token === '(') {
      const value = parseOr();
      if (consume() !== ')') {
        throw new Error('Expected closing parenthesis in Actions expression');
      }
      return value;
    }
    if (token === 'cancelled()') {
      return Boolean(ctx.cancelled);
    }
    if (token?.startsWith("'") && token.endsWith("'")) {
      return token.slice(1, -1);
    }
    if (!token) {
      throw new Error('Unexpected end of Actions expression');
    }
    return resolvePath(token);
  }

  const result = Boolean(parseOr());
  if (pos !== tokens.length) {
    throw new Error(
      `Unparsed tokens remaining in Actions expression: ${tokens.slice(pos).join(' ')}`,
    );
  }
  return result;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('workflow trigger and chaining contracts', () => {
  it('keeps CI as the sole push trigger and chains deploy/release via workflow_run on prod', () => {
    const ci = loadWorkflow('ci.yml');
    const convexDeploy = loadWorkflow('convex-deploy.yml');
    const release = loadWorkflow('release.yml');

    expect(ci.name).toBe('CI');
    expect(ci.on).toMatchObject({
      push: { branches: ['main', 'prod'] },
      pull_request: null,
      workflow_call: { secrets: { CONVEX_DEPLOYMENT: { required: false } } },
    });
    expect(ci.permissions).toEqual({ contents: 'read' });

    for (const wf of [convexDeploy, release]) {
      expect(wf.on).not.toHaveProperty('push');
      expect(wf.on).toMatchObject({
        workflow_run: {
          workflows: ['CI'],
          types: ['completed'],
          branches: ['prod'],
        },
      });
      expect(wf.on).toHaveProperty('workflow_dispatch');
      expect(wf.permissions).toEqual({ contents: 'read' });
      expect(wf.jobs.validate).toMatchObject({
        if: "github.event_name == 'workflow_dispatch'",
        uses: './.github/workflows/ci.yml',
        secrets: { CONVEX_DEPLOYMENT: '${{ secrets.CONVEX_DEPLOYMENT }}' },
      });
    }

    // Independent pre-deploy verify job is retained in convex-deploy.yml
    expect(convexDeploy.jobs.verify).toBeDefined();
    expect(convexDeploy.jobs.verify?.needs).toBe('validate');
    expect(convexDeploy.jobs.verify?.['runs-on']).toBe('ubuntu-latest');
    const verifySteps = convexDeploy.jobs.verify?.steps ?? [];
    expect(verifySteps.map((step) => step.run?.trim()).filter(Boolean)).toEqual([
      'bun run version:check',
      'bun run typecheck:mobile',
      'bun run test:convex',
      'bunx convex codegen --system-udfs --dry-run --typecheck disable',
    ]);
    expect(JSON.stringify(verifySteps)).not.toContain('CONVEX_DEPLOY_KEY');

    expect(convexDeploy.jobs.deploy?.needs).toEqual(['validate', 'verify']);
    expect(convexDeploy.jobs.deploy?.concurrency).toEqual({
      group: 'convex-production',
      'cancel-in-progress': false,
    });

    // Release workflow preserves concurrency and job-scoped write permissions
    expect(release.concurrency).toEqual({
      group: 'release',
      'cancel-in-progress': false,
    });
    expect(release.jobs.tag?.needs).toBe('validate');
    expect(release.jobs.tag?.permissions).toEqual({
      contents: 'write',
      'id-token': 'write',
      attestations: 'write',
    });
  });

  it('uses shared Bun setup except when building historical Android release tags', () => {
    const workflowFiles = ['ci.yml', 'convex-deploy.yml', 'release.yml'];

    for (const file of workflowFiles) {
      const raw = readFileSync(join(workflowsDir, file), 'utf8');
      expect(raw, `${file} should not call oven-sh/setup-bun directly`).not.toContain(
        'oven-sh/setup-bun',
      );
      expect(raw, `${file} should not run bun install --frozen-lockfile inline`).not.toContain(
        'bun install --frozen-lockfile',
      );
    }

    const convexDeploy = loadWorkflow('convex-deploy.yml');
    const release = loadWorkflow('release.yml');
    const androidRelease = loadWorkflow('android-release.yml');

    expect(
      convexDeploy.jobs.verify?.steps?.some(
        (step) => step.uses === './.github/actions/setup-bun-deps',
      ),
    ).toBe(true);
    expect(
      convexDeploy.jobs.deploy?.steps?.some(
        (step) => step.uses === './.github/actions/setup-bun-deps',
      ),
    ).toBe(true);
    expect(
      release.jobs.tag?.steps?.some((step) => step.uses === './.github/actions/setup-bun-deps'),
    ).toBe(true);
    const androidSteps = androidRelease.jobs.build?.steps ?? [];
    const checkoutIndex = androidSteps.findIndex(
      (step) => step.name === 'Check out the release tag',
    );
    const installIndex = androidSteps.findIndex(
      (step) => step.run === 'bun install --frozen-lockfile',
    );
    expect(checkoutIndex).toBeGreaterThanOrEqual(0);
    expect(installIndex).toBeGreaterThan(checkoutIndex);
  });

  it('checks out workflow_run.head_sha and gates all release steps behind the guard output', () => {
    const expectedRefExpr =
      "${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_sha || github.sha }}";

    const convexDeploy = loadWorkflow('convex-deploy.yml');
    const verifySteps = convexDeploy.jobs.verify?.steps ?? [];
    expect(verifySteps[0]?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(verifySteps[0]?.with).toMatchObject({
      ref: expectedRefExpr,
      'persist-credentials': false,
    });
    const deploySteps = convexDeploy.jobs.deploy?.steps ?? [];
    expect(deploySteps[0]?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(deploySteps[0]?.with).toMatchObject({
      ref: expectedRefExpr,
      'persist-credentials': false,
    });
    const deployRunStep = deploySteps.find((step) => step.name === 'Deploy production backend');
    expect(deployRunStep?.env?.TARGET_SHA).toBe(expectedRefExpr);

    const release = loadWorkflow('release.yml');
    const tagSteps = release.jobs.tag?.steps ?? [];
    expect(tagSteps[0]?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    expect(tagSteps[0]?.with).toMatchObject({
      ref: expectedRefExpr,
      'fetch-depth': 0,
    });

    const guardIndex = tagSteps.findIndex((step) => step.id === 'guard');
    const setupIndex = tagSteps.findIndex(
      (step) => step.uses === './.github/actions/setup-bun-deps',
    );
    expect(guardIndex).toBeGreaterThan(0);
    expect(setupIndex).toBeGreaterThan(guardIndex);
    expect(tagSteps[guardIndex]?.env?.TARGET_SHA).toBe(expectedRefExpr);
    expect(tagSteps[guardIndex]?.env?.INPUT_VERSION).toBe('${{ inputs.version }}');

    for (const step of tagSteps.slice(guardIndex + 1)) {
      expect(
        step.if,
        `Step "${step.name ?? step.uses}" must be gated on steps.guard.outputs.should_release`,
      ).toContain("steps.guard.outputs.should_release == 'true'");
    }
  });
});

describe('workflow job condition matrix (convex-deploy.yml and release.yml)', () => {
  const convexDeploy = loadWorkflow('convex-deploy.yml');
  const release = loadWorkflow('release.yml');
  const conditions = [
    { name: 'convex-deploy.yml verify', expr: convexDeploy.jobs.verify?.if ?? '' },
    { name: 'convex-deploy.yml deploy', expr: convexDeploy.jobs.deploy?.if ?? '' },
    { name: 'release.yml tag', expr: release.jobs.tag?.if ?? '' },
  ];

  const cases: Array<{ label: string; ctx: ActionsEvalContext; expected: boolean }> = [
    {
      label: 'runs on successful CI push to prod when validate is skipped',
      ctx: {
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'push',
              head_branch: 'prod',
              head_repository: { full_name: 'NeerajCodz/FinApp' },
              conclusion: 'success',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: true,
    },
    {
      label: 'skips on successful CI push to main (not prod)',
      ctx: {
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'push',
              head_branch: 'main',
              head_repository: { full_name: 'NeerajCodz/FinApp' },
              conclusion: 'success',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'skips on workflow_run originating from a fork repository',
      ctx: {
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'push',
              head_branch: 'prod',
              head_repository: { full_name: 'fork-owner/FinApp' },
              conclusion: 'success',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'skips on pull_request workflow_run even if head_branch is prod',
      ctx: {
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'pull_request',
              head_branch: 'prod',
              head_repository: { full_name: 'NeerajCodz/FinApp' },
              conclusion: 'success',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'skips on failed CI push to prod',
      ctx: {
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'push',
              head_branch: 'prod',
              head_repository: { full_name: 'NeerajCodz/FinApp' },
              conclusion: 'failure',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'skips on cancelled workflow run',
      ctx: {
        cancelled: true,
        github: {
          event_name: 'workflow_run',
          ref: 'refs/heads/main',
          repository: 'NeerajCodz/FinApp',
          event: {
            workflow_run: {
              event: 'push',
              head_branch: 'prod',
              head_repository: { full_name: 'NeerajCodz/FinApp' },
              conclusion: 'success',
            },
          },
        },
        needs: { validate: { result: 'skipped' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'runs on workflow_dispatch targeting prod when validate succeeds',
      ctx: {
        github: {
          event_name: 'workflow_dispatch',
          ref: 'refs/heads/prod',
        },
        needs: { validate: { result: 'success' }, verify: { result: 'success' } },
      },
      expected: true,
    },
    {
      label: 'skips on workflow_dispatch targeting main',
      ctx: {
        github: {
          event_name: 'workflow_dispatch',
          ref: 'refs/heads/main',
        },
        needs: { validate: { result: 'success' }, verify: { result: 'success' } },
      },
      expected: false,
    },
    {
      label: 'skips on workflow_dispatch targeting prod when validate fails',
      ctx: {
        github: {
          event_name: 'workflow_dispatch',
          ref: 'refs/heads/prod',
        },
        needs: { validate: { result: 'failure' }, verify: { result: 'success' } },
      },
      expected: false,
    },
  ];

  for (const { name, expr } of conditions) {
    it.each(cases)(`${name}: $label`, ({ ctx, expected }) => {
      expect(evaluateActionsCondition(expr, ctx)).toBe(expected);
    });
  }

  it.each(['failure', 'cancelled', 'skipped'])(
    'convex-deploy.yml deploy: blocks deploy when independent verify job result is %s',
    (verifyResult) => {
      const deployExpr = convexDeploy.jobs.deploy?.if ?? '';

      expect(
        evaluateActionsCondition(deployExpr, {
          github: {
            event_name: 'workflow_run',
            ref: 'refs/heads/main',
            repository: 'NeerajCodz/FinApp',
            event: {
              workflow_run: {
                event: 'push',
                head_branch: 'prod',
                head_repository: { full_name: 'NeerajCodz/FinApp' },
                conclusion: 'success',
              },
            },
          },
          needs: { validate: { result: 'skipped' }, verify: { result: verifyResult } },
        }),
      ).toBe(false);

      expect(
        evaluateActionsCondition(deployExpr, {
          github: {
            event_name: 'workflow_dispatch',
            ref: 'refs/heads/prod',
          },
          needs: { validate: { result: 'success' }, verify: { result: verifyResult } },
        }),
      ).toBe(false);
    },
  );

  it('runs validate only on workflow_dispatch and skips it on workflow_run', () => {
    for (const expr of [convexDeploy.jobs.validate?.if ?? '', release.jobs.validate?.if ?? '']) {
      expect(evaluateActionsCondition(expr, { github: { event_name: 'workflow_dispatch' } })).toBe(
        true,
      );
      expect(evaluateActionsCondition(expr, { github: { event_name: 'workflow_run' } })).toBe(
        false,
      );
    }
  });
});

describe('pre-deploy check parity between unchanged ci.yml and retained verify job', () => {
  const ci = loadWorkflow('ci.yml');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };

  it('enforces version:check, typecheck:mobile, test:convex, and Convex codegen in ci.yml', () => {
    const checksSteps = ci.jobs.checks?.steps ?? [];
    expect(checksSteps.some((step) => step.run?.trim() === 'bun run version:check')).toBe(true);

    const convexValidationStep = checksSteps.find((step) => step.name === 'Convex validation');
    expect(convexValidationStep?.run).toContain(
      'bunx convex codegen --system-udfs --dry-run --typecheck disable',
    );
    expect(convexValidationStep?.run).toContain('bunx convex codegen');

    const typecheckSteps = ci.jobs.typecheck?.steps ?? [];
    expect(ci.jobs.typecheck?.strategy?.matrix?.target).toContain('mobile');
    expect(
      typecheckSteps.some((step) => step.run?.trim() === 'bun run typecheck:${{ matrix.target }}'),
    ).toBe(true);
    expect(pkg.scripts.typecheck).toContain('bun run typecheck:mobile');

    expect(ci.jobs.test?.strategy?.matrix?.workspace).toContain('apps/mobile');
    expect(
      ci.jobs.test?.steps?.some(
        (step) => step.run?.trim() === 'bun run --cwd ${{ matrix.workspace }} test',
      ),
    ).toBe(true);
    expect(pkg.scripts['test:convex']).toBe('bun run --cwd apps/mobile test -- ../../tests/convex');

    const mobileVitestConfig = readFileSync(
      join(root, 'apps', 'mobile', 'vitest.config.ts'),
      'utf8',
    );
    expect(mobileVitestConfig).toContain('../../tests/**/*.test.ts');
    expect(mobileVitestConfig).not.toContain('tests/convex');

    expect(ci.jobs.validate?.needs).toEqual([
      'checks',
      'typecheck',
      'lint',
      'test',
      'build',
      'docker',
    ]);
    expect(ci.jobs.validate?.steps?.[0]?.run).toContain('CHECKS_RESULT');
    expect(ci.jobs.validate?.steps?.[0]?.run).toContain('TYPECHECK_RESULT');
    expect(ci.jobs.validate?.steps?.[0]?.run).toContain('TEST_RESULT');
  });

  it('executes ci.yml Convex validation step in both dry-run and deployment-configured modes', () => {
    const convexStep = ci.jobs.checks?.steps?.find((step) => step.name === 'Convex validation');
    const script = convexStep?.run ?? '';

    const runWithEnv = (convexDeployment: string) => {
      const baseDir = createTempDir('finapp-ci-convex-');
      const binDir = join(baseDir, 'bin');
      const logFile = join(baseDir, 'bunx.log');
      mkdirSync(binDir, { recursive: true });

      const stubBunx = join(binDir, 'bunx');
      writeFileSync(stubBunx, `#!/usr/bin/env bash\necho "$@" >> "${logFile}"\n`, 'utf8');
      chmodSync(stubBunx, 0o755);

      const res = spawnSync(bashPath, ['-euo', 'pipefail', '-c', script], {
        cwd: baseDir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: prependExecutablePath(binDir),
          CONVEX_DEPLOYMENT: convexDeployment,
        },
      });
      const logged = existsSync(logFile) ? readFileSync(logFile, 'utf8').trim() : '';
      return { ...res, logged };
    };

    const dryRun = runWithEnv('');
    expect(dryRun.status).toBe(0);
    expect(dryRun.logged).toBe('convex codegen --system-udfs --dry-run --typecheck disable');

    const configured = runWithEnv('dev:example');
    expect(configured.status).toBe(0);
    expect(configured.logged).toBe('convex codegen');
  });
});

describe('release.yml guard script behavior without node_modules', () => {
  const release = loadWorkflow('release.yml');
  const guardStep = release.jobs.tag?.steps?.find((step) => step.id === 'guard');
  const guardScript = guardStep?.run ?? '';

  function createIsolatedVersionRepo() {
    const baseDir = createTempDir('finapp-release-guard-');
    const originDir = join(baseDir, 'origin.git');
    const repoDir = join(baseDir, 'work');
    mkdirSync(originDir, { recursive: true });
    mkdirSync(join(repoDir, 'scripts'), { recursive: true });
    copyFileSync(join(root, 'scripts', 'version.mjs'), join(repoDir, 'scripts', 'version.mjs'));
    copyFileSync(join(root, 'version.json'), join(repoDir, 'version.json'));
    writeFileSync(join(repoDir, 'README.md'), '# FinApp\n', 'utf8');

    // Model the default-branch (`main`) + release-branch (`prod`) topology on `origin`.
    runGit(originDir, ['init', '--bare', '-b', 'main']);
    runGit(repoDir, ['init', '-b', 'main']);
    runGit(repoDir, ['remote', 'add', 'origin', originDir]);
    runGit(repoDir, ['add', '.']);
    runGit(repoDir, ['commit', '-m', 'initial release']);
    runGit(repoDir, ['push', 'origin', 'main']);
    runGit(repoDir, ['checkout', '-b', 'prod']);
    runGit(repoDir, ['push', 'origin', 'prod']);

    const tags = execFileSync(process.execPath, ['scripts/version.mjs', 'tags'], {
      cwd: repoDir,
      encoding: 'utf8',
    })
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    return { repoDir, originDir, tags };
  }

  function runGuard(
    repoDir: string,
    eventName: 'workflow_run' | 'workflow_dispatch',
    options?: { targetSha?: string; inputVersion?: string; pushProd?: boolean },
  ) {
    if (options?.pushProd !== false) {
      runGit(repoDir, ['push', 'origin', 'prod']);
    }
    const targetSha = options?.targetSha ?? runGit(repoDir, ['rev-parse', 'HEAD']);
    const outputFile = join(repoDir, '.github-output');
    writeFileSync(outputFile, '', 'utf8');

    const result = spawnSync(bashPath, ['-euo', 'pipefail', '-c', guardScript], {
      cwd: repoDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        EVENT_NAME: eventName,
        INPUT_VERSION: options?.inputVersion ?? '',
        TARGET_SHA: targetSha,
        GITHUB_OUTPUT: outputFile,
      },
    });

    const output = readFileSync(outputFile, 'utf8').trim();
    return { ...result, output };
  }

  it('runs scripts/version.mjs tags and show without node_modules installed', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    expect(existsSync(join(repoDir, 'node_modules'))).toBe(false);
    expect(tags.length).toBe(5);
    expect(tags.some((t) => t.startsWith('finapp-v'))).toBe(true);

    const show = execFileSync(process.execPath, ['scripts/version.mjs', 'show'], {
      cwd: repoDir,
      encoding: 'utf8',
    });
    const parsed = JSON.parse(show) as { version: string; components: Record<string, string> };
    expect(parsed.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Object.keys(parsed.components)).toEqual(['web', 'mobile', 'ui', 'backend']);
  });

  it('skips release on workflow_run when version.json is unchanged and all tags exist', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    writeFileSync(join(repoDir, 'README.md'), '# FinApp\nDocs update\n', 'utf8');
    runGit(repoDir, ['add', 'README.md']);
    runGit(repoDir, ['commit', '-m', 'docs: update readme']);

    const res = runGuard(repoDir, 'workflow_run');
    expect(res.status).toBe(0);
    expect(res.output).toBe('should_release=false');
    expect(res.stdout).toContain('skipping release');
  });

  it('proceeds with release on workflow_dispatch even when version.json is unchanged and all tags exist', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    writeFileSync(join(repoDir, 'README.md'), '# FinApp\nDocs update\n', 'utf8');
    runGit(repoDir, ['add', 'README.md']);
    runGit(repoDir, ['commit', '-m', 'docs: update readme']);

    const res = runGuard(repoDir, 'workflow_dispatch');
    expect(res.status).toBe(0);
    expect(res.output).toBe('should_release=true');
  });

  it('proceeds with release on workflow_run when a direct commit modifies version.json', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    const versionPath = join(repoDir, 'version.json');
    const manifest = JSON.parse(readFileSync(versionPath, 'utf8')) as {
      build: { android: number };
    };
    manifest.build.android += 1;
    writeFileSync(versionPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    runGit(repoDir, ['add', 'version.json']);
    runGit(repoDir, ['commit', '-m', 'chore: bump android build']);

    const res = runGuard(repoDir, 'workflow_run');
    expect(res.status).toBe(0);
    expect(res.output).toBe('should_release=true');
    expect(res.stdout).toContain('version.json changed in HEAD');
  });

  it('proceeds with release on workflow_run when a merge commit modifies version.json', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    runGit(repoDir, ['checkout', '-b', 'release-bump']);
    const versionPath = join(repoDir, 'version.json');
    const manifest = JSON.parse(readFileSync(versionPath, 'utf8')) as {
      build: { ios: number };
    };
    manifest.build.ios += 1;
    writeFileSync(versionPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    runGit(repoDir, ['add', 'version.json']);
    runGit(repoDir, ['commit', '-m', 'chore: bump ios build']);

    runGit(repoDir, ['checkout', 'prod']);
    runGit(repoDir, ['merge', '--no-ff', 'release-bump', '-m', 'Merge release-bump into prod']);

    const res = runGuard(repoDir, 'workflow_run');
    expect(res.status).toBe(0);
    expect(res.output).toBe('should_release=true');
    expect(res.stdout).toContain('version.json changed in HEAD');
  });

  it('proceeds with release on workflow_run when HEAD did not touch version.json but a tag is missing', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    // Create all tags except the last one
    for (const tag of tags.slice(0, -1)) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    writeFileSync(join(repoDir, 'README.md'), '# FinApp\nFollow-up commit\n', 'utf8');
    runGit(repoDir, ['add', 'README.md']);
    runGit(repoDir, ['commit', '-m', 'docs: follow-up']);

    const res = runGuard(repoDir, 'workflow_run');
    expect(res.status).toBe(0);
    expect(res.output).toBe('should_release=true');
    expect(res.stdout).toContain(`Missing release tag ${tags.at(-1)}`);
  });

  it('skips a superseded prod release candidate on workflow_run and hands off release to the latest prod SHA', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    // Commit 1 (release candidate): bumps product version to 9.9.9
    const versionPath = join(repoDir, 'version.json');
    const manifest = JSON.parse(readFileSync(versionPath, 'utf8')) as {
      version: string;
    };
    manifest.version = '9.9.9';
    writeFileSync(versionPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    runGit(repoDir, ['add', 'version.json']);
    runGit(repoDir, ['commit', '-m', 'chore: release 9.9.9 candidate']);
    const supersededSha = runGit(repoDir, ['rev-parse', 'HEAD']);

    // Commit 2 (latest prod): follow-up fix that does NOT modify version.json
    writeFileSync(join(repoDir, 'README.md'), '# FinApp\nHotfix before release\n', 'utf8');
    runGit(repoDir, ['add', 'README.md']);
    runGit(repoDir, ['commit', '-m', 'fix: hotfix before 9.9.9 release']);
    const latestSha = runGit(repoDir, ['rev-parse', 'HEAD']);
    runGit(repoDir, ['push', 'origin', 'prod']);

    // Simulate default-branch workflow_run checking out superseded candidate SHA (detached HEAD)
    runGit(repoDir, ['checkout', '--detach', supersededSha]);
    const supersededRes = runGuard(repoDir, 'workflow_run', {
      targetSha: supersededSha,
      pushProd: false,
    });
    expect(supersededRes.status).toBe(0);
    expect(supersededRes.output).toBe('should_release=false');
    expect(supersededRes.stdout).toContain('Skipping superseded commit');

    // Simulate default-branch workflow_run checking out current prod SHA (detached HEAD)
    runGit(repoDir, ['checkout', '--detach', latestSha]);
    const latestRes = runGuard(repoDir, 'workflow_run', {
      targetSha: latestSha,
      pushProd: false,
    });
    expect(latestRes.status).toBe(0);
    expect(latestRes.output).toBe('should_release=true');
    expect(latestRes.stdout).toContain('Missing release tag finapp-v9.9.9');
  });

  it('skips a superseded workflow_dispatch with blank version, but allows explicit version republish', () => {
    const { repoDir, tags } = createIsolatedVersionRepo();
    for (const tag of tags) {
      runGit(repoDir, ['tag', '-a', tag, '-m', tag]);
    }

    const firstSha = runGit(repoDir, ['rev-parse', 'HEAD']);
    writeFileSync(join(repoDir, 'README.md'), '# FinApp\nNewer prod commit\n', 'utf8');
    runGit(repoDir, ['add', 'README.md']);
    runGit(repoDir, ['commit', '-m', 'docs: newer prod commit']);
    runGit(repoDir, ['push', 'origin', 'prod']);

    runGit(repoDir, ['checkout', '--detach', firstSha]);

    const supersededDispatch = runGuard(repoDir, 'workflow_dispatch', {
      targetSha: firstSha,
      inputVersion: '',
      pushProd: false,
    });
    expect(supersededDispatch.status).toBe(0);
    expect(supersededDispatch.output).toBe('should_release=false');
    expect(supersededDispatch.stdout).toContain('Skipping superseded commit');

    const republishDispatch = runGuard(repoDir, 'workflow_dispatch', {
      targetSha: firstSha,
      inputVersion: '1.13.5',
      pushProd: false,
    });
    expect(republishDispatch.status).toBe(0);
    expect(republishDispatch.output).toBe('should_release=true');
  });

  it('fails closed when origin/prod cannot be resolved during release guard', () => {
    const { repoDir } = createIsolatedVersionRepo();
    const headSha = runGit(repoDir, ['rev-parse', 'HEAD']);
    runGit(repoDir, ['push', 'origin', ':refs/heads/prod']);

    const res = runGuard(repoDir, 'workflow_run', {
      targetSha: headSha,
      pushProd: false,
    });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('Unable to verify the current prod branch');
  });
});

describe('convex-deploy.yml superseded-commit guard script behavior', () => {
  const convexDeploy = loadWorkflow('convex-deploy.yml');
  const deployStep = convexDeploy.jobs.deploy?.steps?.find(
    (step) => step.name === 'Deploy production backend',
  );
  const deployScript = deployStep?.run ?? '';

  function createRepoWithOrigin() {
    const baseDir = createTempDir('finapp-convex-deploy-');
    const originDir = join(baseDir, 'origin.git');
    const workDir = join(baseDir, 'work');
    const binDir = join(baseDir, 'bin');
    const logFile = join(baseDir, 'bunx.log');

    mkdirSync(originDir, { recursive: true });
    mkdirSync(workDir, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    const startup = join(binDir, 'startup.sh');
    writeFileSync(
      startup,
      `bunx() { printf '%s\\n' "$*" >> "$BUNX_TEST_LOG"; }\nbun() { printf '%s\\n' "$*" >> "$BUNX_TEST_LOG"; }\n`,
      'utf8',
    );

    runGit(originDir, ['init', '--bare', '-b', 'prod']);
    runGit(workDir, ['init', '-b', 'prod']);
    runGit(workDir, ['remote', 'add', 'origin', originDir]);

    writeFileSync(join(workDir, 'file.txt'), 'v1\n', 'utf8');
    runGit(workDir, ['add', '.']);
    runGit(workDir, ['commit', '-m', 'commit 1']);
    const firstSha = runGit(workDir, ['rev-parse', 'HEAD']);

    writeFileSync(join(workDir, 'file.txt'), 'v2\n', 'utf8');
    runGit(workDir, ['add', '.']);
    runGit(workDir, ['commit', '-m', 'commit 2']);
    const secondSha = runGit(workDir, ['rev-parse', 'HEAD']);

    runGit(workDir, ['push', 'origin', 'prod']);

    return { workDir, startup, logFile, firstSha, secondSha };
  }

  function runDeploy(
    workDir: string,
    startup: string,
    logFile: string,
    env: { CONVEX_DEPLOY_KEY: string; TARGET_SHA: string },
  ) {
    return spawnSync(bashPath, ['-euo', 'pipefail', '-c', deployScript], {
      cwd: workDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        BASH_ENV: startup.replaceAll('\\', '/'),
        BUNX_TEST_LOG: logFile.replaceAll('\\', '/'),
        ...env,
      },
    });
  }

  it('fails fast when CONVEX_DEPLOY_KEY is missing', () => {
    const { workDir, startup, logFile, secondSha } = createRepoWithOrigin();
    const res = runDeploy(workDir, startup, logFile, {
      CONVEX_DEPLOY_KEY: '',
      TARGET_SHA: secondSha,
    });

    expect(res.status).toBe(1);
    expect(res.stdout).toContain('CONVEX_DEPLOY_KEY');
    expect(existsSync(logFile)).toBe(false);
  });

  it('skips deployment when TARGET_SHA is superseded by a newer prod commit', () => {
    const { workDir, startup, logFile, firstSha } = createRepoWithOrigin();
    const res = runDeploy(workDir, startup, logFile, {
      CONVEX_DEPLOY_KEY: 'prod:dummy-key',
      TARGET_SHA: firstSha,
    });

    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Skipping superseded commit');
    expect(existsSync(logFile)).toBe(false);
  });

  it('runs bunx convex deploy when TARGET_SHA matches origin/prod', () => {
    const { workDir, startup, logFile, secondSha } = createRepoWithOrigin();
    const res = runDeploy(workDir, startup, logFile, {
      CONVEX_DEPLOY_KEY: 'prod:dummy-key',
      TARGET_SHA: secondSha,
    });

    expect(res.status, res.stderr).toBe(0);
    expect(existsSync(logFile)).toBe(true);
    expect(readFileSync(logFile, 'utf8').trim().split(/\r?\n/)).toEqual([
      'convex deploy',
      'run convex:backfill-account-balances',
    ]);
  });
});
