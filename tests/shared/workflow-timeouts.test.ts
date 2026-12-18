import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const scriptPath = join(root, 'scripts', 'check-workflow-timeouts.mjs');
const tempDirs: string[] = [];

function createTempWorkflowsDir(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'finapp-workflows-'));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, 'utf8');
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

describe('workflow timeout policy check', () => {
  it('passes against the repository .github/workflows directory', () => {
    const output = execFileSync(process.execPath, [scriptPath], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(output).toContain('Checked 4 workflow file(s)');
    expect(output).toContain('11 runner job(s)');
  });

  it('fails and reports the workflow file and job ID when a runner job omits timeout-minutes', () => {
    const dir = createTempWorkflowsDir({
      'sample.yml': [
        'name: Sample',
        'on: [push]',
        'jobs:',
        '  ok-job:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 10',
        '    steps:',
        '      - run: echo ok',
        '  missing-timeout:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - name: Step timeout does not satisfy job timeout',
        '        timeout-minutes: 5',
        '        run: echo nope',
      ].join('\n'),
    });

    const result = spawnSync(process.execPath, [scriptPath, dir], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('sample.yml');
    expect(result.stderr).toContain('missing-timeout');
    expect(result.stderr).toContain('missing `timeout-minutes`');
    expect(result.stderr).not.toContain('ok-job');
  });

  it('fails when timeout-minutes is not a positive integer', () => {
    const dir = createTempWorkflowsDir({
      'invalid.yml': [
        'name: Invalid',
        'on: [push]',
        'jobs:',
        '  zero-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 0',
        '  negative-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: -5',
        '  float-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 12.5',
        '  string-timeout:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: fifteen',
      ].join('\n'),
    });

    const result = spawnSync(process.execPath, [scriptPath, dir], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('zero-timeout');
    expect(result.stderr).toContain('negative-timeout');
    expect(result.stderr).toContain('float-timeout');
    expect(result.stderr).toContain('string-timeout');
  });

  it('skips reusable workflow caller jobs without timeout-minutes and rejects timeout-minutes on caller jobs', () => {
    const validDir = createTempWorkflowsDir({
      'caller-valid.yml': [
        'name: Valid Caller',
        'on: [push]',
        'jobs:',
        '  validate:',
        '    uses: ./.github/workflows/ci.yml',
        '    secrets: inherit',
        '  deploy:',
        '    needs: validate',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 15 # inline comment allowed',
        '    steps:',
        '      - name: Script with misleading lines',
        '        run: |',
        '          runs-on: fake',
        '          timeout-minutes: 0',
      ].join('\n'),
    });

    const validResult = spawnSync(process.execPath, [scriptPath, validDir], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(validResult.status).toBe(0);
    expect(validResult.stdout).toContain('1 runner job(s)');

    const invalidDir = createTempWorkflowsDir({
      'caller-invalid.yml': [
        'name: Invalid Caller',
        'on: [push]',
        'jobs:',
        '  validate:',
        '    uses: ./.github/workflows/ci.yml',
        '    timeout-minutes: 15',
      ].join('\n'),
    });

    const invalidResult = spawnSync(process.execPath, [scriptPath, invalidDir], {
      cwd: root,
      encoding: 'utf8',
    });

    expect(invalidResult.status).toBe(1);
    expect(invalidResult.stderr).toContain('caller-invalid.yml');
    expect(invalidResult.stderr).toContain('validate');
    expect(invalidResult.stderr).toContain('must not define `timeout-minutes`');
  });
});
