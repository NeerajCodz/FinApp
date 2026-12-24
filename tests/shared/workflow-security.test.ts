import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { bashPath, gitExecPath, prependExecutablePath } from './workflow-shell';

const root = join(__dirname, '..', '..');
const workflowsDir = join(root, '.github', 'workflows');
const actionsDir = join(root, '.github', 'actions');

const tempDirs: string[] = [];
const activeServers: Server[] = [];

interface WorkflowStep {
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
  if?: string;
}

interface WorkflowJob {
  uses?: string;
  secrets?: string | Record<string, string>;
  'runs-on'?: string;
  steps?: WorkflowStep[];
}

interface WorkflowDocument {
  on?: {
    workflow_call?: {
      secrets?: Record<string, { description?: string; required?: boolean }>;
    };
  };
  jobs?: Record<string, WorkflowJob>;
}

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function loadYaml<T>(filePath: string): { raw: string; doc: T } {
  const raw = readFileSync(filePath, 'utf8');
  return { raw, doc: parseYaml(raw) as T };
}

function collectYamlFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectYamlFiles(fullPath));
    } else if (/\.ya?ml$/i.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function spawnAsync(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

function runGit(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync('git', args, {
    cwd,
    env: {
      ...env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
    encoding: 'utf8',
  }).trim();
}

function startAuthenticatedGitHttpServer(
  projectRoot: string,
  expectedBasicPayload: string,
): Promise<{
  serverUrl: string;
  requests: Array<{
    method: string;
    url: string;
    authorization: string | undefined;
    status: number;
  }>;
}> {
  const httpBackendPath = join(
    gitExecPath,
    process.platform === 'win32' ? 'git-http-backend.exe' : 'git-http-backend',
  );
  const requests: Array<{
    method: string;
    url: string;
    authorization: string | undefined;
    status: number;
  }> = [];

  const server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
    const authHeader = req.headers.authorization;
    const isReceivePack =
      parsedUrl.pathname.endsWith('/git-receive-pack') ||
      parsedUrl.searchParams.get('service') === 'git-receive-pack';

    if (isReceivePack) {
      const expectedMatch =
        typeof authHeader === 'string' &&
        authHeader.toLowerCase().startsWith('basic ') &&
        authHeader.slice(6) === expectedBasicPayload;

      if (!expectedMatch) {
        requests.push({ method, url: rawUrl, authorization: authHeader, status: 401 });
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="finapp-test"' });
        res.end('Unauthorized');
        return;
      }
    }

    const cgi = spawn(httpBackendPath, [], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: projectRoot,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: parsedUrl.pathname,
        QUERY_STRING: parsedUrl.search.replace(/^\?/, ''),
        REQUEST_METHOD: method,
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        CONTENT_LENGTH: req.headers['content-length'] ?? '',
        REMOTE_USER: isReceivePack ? 'x-access-token' : '',
      },
    });

    const stdoutChunks: Buffer[] = [];
    cgi.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    cgi.on('close', () => {
      const output = Buffer.concat(stdoutChunks);
      let headerEnd = output.indexOf('\r\n\r\n');
      let sepLength = 4;
      if (headerEnd === -1) {
        headerEnd = output.indexOf('\n\n');
        sepLength = 2;
      }

      const headerBlock = headerEnd === -1 ? '' : output.subarray(0, headerEnd).toString('utf8');
      const body = headerEnd === -1 ? output : output.subarray(headerEnd + sepLength);

      let status = 200;
      const headers: Record<string, string> = {};
      for (const line of headerBlock.split(/\r?\n/)) {
        const colon = line.indexOf(':');
        if (colon === -1) continue;
        const key = line.slice(0, colon).trim();
        const value = line.slice(colon + 1).trim();
        if (key.toLowerCase() === 'status') {
          status = Number.parseInt(value.split(' ')[0] ?? '200', 10) || 200;
        } else {
          headers[key] = value;
        }
      }

      requests.push({ method, url: rawUrl, authorization: authHeader, status });
      res.writeHead(status, headers);
      res.end(body);
    });

    req.pipe(cgi.stdin);
  });

  activeServers.push(server);

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({
        serverUrl: `http://127.0.0.1:${address.port}`,
        requests,
      });
    });
  });
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('workflow supply-chain and credential hardening', () => {
  it('pins all external action references to 40-char commit SHAs with consistent SHAs and semver comments', () => {
    const files = [...collectYamlFiles(workflowsDir), ...collectYamlFiles(actionsDir)];
    expect(files.length).toBe(5);

    const shaByAction = new Map<string, string>();
    let externalUsesCount = 0;

    for (const filePath of files) {
      const raw = readFileSync(filePath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const match = /^\s*(?:-\s*)?uses:\s*([^\s#]+)(?:\s*(#.*))?$/.exec(line);
        if (!match) continue;
        const ref = match[1]!;
        const comment = match[2] ?? '';
        if (ref.startsWith('./')) continue;

        externalUsesCount += 1;
        const shaMatch = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([0-9a-f]{40})$/.exec(ref);
        expect(shaMatch, `Unpinned action reference in ${filePath}: ${ref}`).not.toBeNull();
        expect(comment, `Missing semver comment in ${filePath}: ${line}`).toMatch(
          /^#\s+v\d+\.\d+\.\d+/,
        );

        const [, actionName, sha] = shaMatch!;
        const existing = shaByAction.get(actionName!);
        if (existing) {
          expect(sha, `Inconsistent SHA for ${actionName} in ${filePath}`).toBe(existing);
        } else {
          shaByAction.set(actionName!, sha!);
        }
      }
    }

    expect(externalUsesCount).toBeGreaterThan(0);
    expect(shaByAction.has('actions/checkout')).toBe(true);
  });

  it('sets persist-credentials: false on every actions/checkout step across workflows', () => {
    const files = collectYamlFiles(workflowsDir);
    let checkoutCount = 0;

    for (const filePath of files) {
      const { doc } = loadYaml<WorkflowDocument>(filePath);
      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        for (const step of job.steps ?? []) {
          if (step.uses?.startsWith('actions/checkout@')) {
            checkoutCount += 1;
            expect(
              step.with?.['persist-credentials'],
              `${filePath} job "${jobId}" checkout must disable persist-credentials`,
            ).toBe(false);
          }
        }
      }
    }

    expect(checkoutCount).toBeGreaterThan(0);
  });

  it('scopes reusable workflow credential forwarding to declared secrets without secrets: inherit', () => {
    const ci = loadYaml<WorkflowDocument>(join(workflowsDir, 'ci.yml'));
    const declaredSecrets = ci.doc.on?.workflow_call?.secrets ?? {};

    expect(declaredSecrets).toHaveProperty('CONVEX_DEPLOYMENT');
    expect(declaredSecrets.CONVEX_DEPLOYMENT?.required).toBe(false);

    // Every secret referenced in ci.yml must be declared in on.workflow_call.secrets.
    const referencedSecrets = new Set<string>();
    for (const match of ci.raw.matchAll(/\bsecrets\.([A-Z0-9_]+)\b/g)) {
      referencedSecrets.add(match[1]!);
    }
    expect([...referencedSecrets].sort()).toEqual(['CONVEX_DEPLOYMENT']);
    for (const secretName of referencedSecrets) {
      expect(declaredSecrets).toHaveProperty(secretName);
    }

    // Verify all workflow callers of ci.yml forward only explicitly declared secrets.
    let callerCount = 0;
    for (const filePath of collectYamlFiles(workflowsDir)) {
      const { raw, doc } = loadYaml<WorkflowDocument>(filePath);
      expect(raw, `${filePath} must not use secrets: inherit`).not.toMatch(
        /\bsecrets:\s*inherit\b/,
      );

      for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
        if (job.uses !== './.github/workflows/ci.yml') continue;
        callerCount += 1;
        expect(
          typeof job.secrets,
          `${filePath} job "${jobId}" must pass an explicit secrets map`,
        ).toBe('object');

        const forwarded = job.secrets as Record<string, string>;
        expect(Object.keys(forwarded)).toEqual(['CONVEX_DEPLOYMENT']);
        expect(forwarded.CONVEX_DEPLOYMENT).toBe('${{ secrets.CONVEX_DEPLOYMENT }}');
        expect(forwarded).not.toHaveProperty('CONVEX_DEPLOY_KEY');
        expect(forwarded).not.toHaveProperty('EXPO_TOKEN');
      }
    }

    expect(callerCount).toBe(2);
  });

  it('exercises ci.yml Convex validation step with forwarded vs omitted CONVEX_DEPLOYMENT', () => {
    const { doc } = loadYaml<WorkflowDocument>(join(workflowsDir, 'ci.yml'));
    const checksSteps = doc.jobs?.checks?.steps ?? [];
    const convexStep = checksSteps.find((step) => step.name === 'Convex validation');

    expect(convexStep?.env?.CONVEX_DEPLOYMENT).toBe('${{ secrets.CONVEX_DEPLOYMENT }}');
    expect(convexStep?.run).toBeTruthy();

    const stubDir = makeTempDir('finapp-ci-secret-stub-');
    const logPath = join(stubDir, 'bunx-invocations.log');
    const bunxStubPath = join(stubDir, 'bunx');
    writeFileSync(
      bunxStubPath,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${logPath}"\n`,
      'utf8',
    );
    chmodSync(bunxStubPath, 0o755);

    const baseEnv = {
      ...process.env,
      PATH: prependExecutablePath(stubDir),
    };

    // Case 1: Caller forwards CONVEX_DEPLOYMENT (non-empty) -> full codegen.
    const withSecret = spawnSync(bashPath, ['-euo', 'pipefail', '-c', convexStep!.run!], {
      cwd: stubDir,
      env: { ...baseEnv, CONVEX_DEPLOYMENT: 'prod:nonproduction-test' },
      encoding: 'utf8',
    });
    expect(withSecret.status, withSecret.stderr).toBe(0);

    // Case 2: Caller omits CONVEX_DEPLOYMENT (empty) -> dry-run offline fallback.
    const withoutSecret = spawnSync(bashPath, ['-euo', 'pipefail', '-c', convexStep!.run!], {
      cwd: stubDir,
      env: { ...baseEnv, CONVEX_DEPLOYMENT: '' },
      encoding: 'utf8',
    });
    expect(withoutSecret.status, withoutSecret.stderr).toBe(0);
    expect(withoutSecret.stdout).toContain('CONVEX_DEPLOYMENT is unset');

    const invocations = readFileSync(logPath, 'utf8').trim().split('\n');
    expect(invocations).toEqual([
      'convex codegen',
      'convex codegen --system-udfs --dry-run --typecheck disable',
    ]);
  });

  it('exercises release.yml Create missing tags transient HTTP auth end-to-end without persisting credentials', async () => {
    const { doc } = loadYaml<WorkflowDocument>(join(workflowsDir, 'release.yml'));
    const tagSteps = doc.jobs?.tag?.steps ?? [];
    const createTagsStep = tagSteps.find((step) => step.name === 'Create missing tags');

    expect(createTagsStep?.env?.GITHUB_TOKEN).toBe('${{ github.token }}');
    expect(createTagsStep?.run).toBeTruthy();

    // Use a >80-char synthetic token to prove base64 wrapping is stripped via `tr -d '\n'`.
    const syntheticToken = `ghs_${'a1b2c3d4e5f6g7h8i9j0'.repeat(4)}xyz`;
    const expectedBasicPayload = Buffer.from(`x-access-token:${syntheticToken}`, 'utf8').toString(
      'base64',
    );
    expect(expectedBasicPayload.length).toBeGreaterThan(76);

    const sandbox = makeTempDir('finapp-release-tag-auth-');
    const remoteRoot = join(sandbox, 'remote');
    const bareRepo = join(remoteRoot, 'repo.git');
    const workRepo = join(sandbox, 'work');
    mkdirSync(bareRepo, { recursive: true });
    mkdirSync(workRepo, { recursive: true });

    runGit(bareRepo, ['init', '--bare', '--initial-branch=prod']);
    runGit(bareRepo, ['config', 'http.receivepack', 'true']);

    // Seed initial commit and one pre-existing tag directly into the bare remote.
    runGit(workRepo, ['init', '-b', 'prod']);
    runGit(workRepo, ['config', 'user.name', 'test-seed']);
    runGit(workRepo, ['config', 'user.email', 'test-seed@example.com']);
    mkdirSync(join(workRepo, 'scripts'), { recursive: true });
    writeFileSync(
      join(workRepo, 'scripts', 'version.mjs'),
      "console.log('keep-v1.0.0\\nfinapp-v9.9.9-test');\n",
      'utf8',
    );
    runGit(workRepo, ['add', '.']);
    runGit(workRepo, ['commit', '-m', 'seed commit']);
    runGit(workRepo, ['tag', '-a', 'keep-v1.0.0', '-m', 'keep-v1.0.0']);
    runGit(workRepo, ['remote', 'add', 'seed', bareRepo]);
    runGit(workRepo, ['push', 'seed', 'prod', 'refs/tags/keep-v1.0.0']);
    runGit(workRepo, ['remote', 'remove', 'seed']);

    const { serverUrl, requests } = await startAuthenticatedGitHttpServer(
      remoteRoot,
      expectedBasicPayload,
    );
    runGit(workRepo, ['remote', 'add', 'origin', `${serverUrl}/repo.git`]);

    // Execute the exact `Create missing tags` script from .github/workflows/release.yml.
    const result = await spawnAsync(bashPath, ['-euo', 'pipefail', '-c', createTagsStep!.run!], {
      cwd: workRepo,
      env: {
        ...process.env,
        GITHUB_TOKEN: syntheticToken,
        GITHUB_SERVER_URL: serverUrl,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
    });

    expect(result.status, `stderr:\n${result.stderr}\nstdout:\n${result.stdout}`).toBe(0);
    expect(result.stdout).toContain('keep keep-v1.0.0');

    // Verify the missing annotated tag was created and pushed over HTTP to the bare remote.
    const headSha = runGit(workRepo, ['rev-parse', 'HEAD']);
    const pushedTagType = runGit(bareRepo, ['cat-file', '-t', 'refs/tags/finapp-v9.9.9-test']);
    const pushedTagTarget = runGit(bareRepo, [
      'rev-parse',
      'refs/tags/finapp-v9.9.9-test^{commit}',
    ]);
    expect(pushedTagType).toBe('tag');
    expect(pushedTagTarget).toBe(headSha);

    // Verify the HTTP server received the exact single-line Basic Auth header on push.
    const pushRequests = requests.filter(
      (req) =>
        req.url.includes('service=git-receive-pack') || req.url.endsWith('/git-receive-pack'),
    );
    expect(pushRequests.length).toBeGreaterThanOrEqual(2);
    for (const req of pushRequests) {
      expect(req.status).toBe(200);
      expect(req.authorization).toBe(`basic ${expectedBasicPayload}`);
      expect(req.authorization).not.toContain('\n');
    }

    // Verify zero credentials were persisted to .git/config.
    const gitConfig = readFileSync(join(workRepo, '.git', 'config'), 'utf8');
    expect(gitConfig).not.toContain(syntheticToken);
    expect(gitConfig).not.toContain(expectedBasicPayload);
    expect(gitConfig.toLowerCase()).not.toContain('extraheader');

    // Verify a subsequent unauthenticated push fails with 401 (no persisted credentials).
    runGit(workRepo, ['tag', '-a', 'unauth-v0.0.1', '-m', 'unauth-v0.0.1']);
    const unauthPush = await spawnAsync('git', ['push', 'origin', 'unauth-v0.0.1'], {
      cwd: workRepo,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
    });
    expect(unauthPush.status).not.toBe(0);
    expect(requests.some((req) => req.status === 401)).toBe(true);
  });
});
