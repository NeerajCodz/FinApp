import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const script = join(root, 'scripts/stage-normal-transaction-web.mjs');
const provenanceName = 'FINAPP_WEB_LEAF_PROVENANCE.json';
let scratch: string;

beforeEach(() => { scratch = mkdtempSync(join(tmpdir(), 'finapp-private-web-leaf-')); });
afterEach(() => { rmSync(scratch, { recursive: true, force: true }); });

function invoke(...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
}

function stage(name = 'package', source = root) {
  const path = join(scratch, name);
  const run = invoke('stage', source, path);
  expect(run.status, run.stderr).toBe(0);
  expect(JSON.parse(run.stdout)).toMatchObject({ ok: true, packageName: '@finapp/ui', version: '1.16.0',
    sourceCommit: 'dec90f3d95af65e091edb003cecd0dd4ec7c085b',
    sourceTree: '90ed28fbbb80942d4346b5a91f807e3d271c092a', sourceFiles: 15 });
  return path;
}

type ProvenanceSource = {
  source: string; sourceGitBlob: string; artifactPath: string; artifactGitBlob: string; artifactSha256: string;
};

function provenance(path: string): {
  sourcePackageManifest: { path: string; gitBlob: string };
  sourceFiles: ProvenanceSource[];
  packageManifestSha256: string;
} {
  return JSON.parse(readFileSync(join(path, provenanceName), 'utf8'));
}

function gitBlob(bytes: Buffer) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}
function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sourceCopyFrom(path: string) {
  const copy = join(scratch, 'source-copy');
  const descriptor = provenance(path);
  const sources = [descriptor.sourcePackageManifest.path, ...descriptor.sourceFiles.map(file => file.source)];
  for (const source of sources) {
    const destination = join(copy, source);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, readFileSync(join(root, source)));
  }
  return copy;
}

describe('exact private FinApp normal transaction web leaf staging', () => {
  it('stages only real hash-pinned presentation files and package-local canonical money from the reviewed source branch', () => {
    const leaf = stage(), evidence = provenance(leaf);
    expect(evidence.sourceFiles).toHaveLength(15);
    expect(gitBlob(readFileSync(join(root, evidence.sourcePackageManifest.path)))).toBe(evidence.sourcePackageManifest.gitBlob);
    for (const entry of evidence.sourceFiles) {
      const original = readFileSync(join(root, entry.source));
      const artifact = readFileSync(join(leaf, entry.artifactPath));
      expect(gitBlob(original)).toBe(entry.sourceGitBlob);
      expect(gitBlob(artifact)).toBe(entry.artifactGitBlob);
      expect(sha256(artifact)).toBe(entry.artifactSha256);
      if (entry.source === 'packages/ui/src/finance/money.ts') {
        const originalText = original.toString('utf8');
        expect((originalText.match(/'@convex\/shared\/money'/g) ?? []).length).toBe(2);
        expect(artifact.toString('utf8')).toBe(originalText.replaceAll("'@convex/shared/money'", "'./canonical-money'"));
      } else {
        expect(artifact.equals(original)).toBe(true);
      }
    }
    expect(readFileSync(join(leaf, 'src/finance/canonical-money.ts')).equals(
      readFileSync(join(root, 'convex/shared/money.ts')))).toBe(true);
    expect(invoke('verify', leaf).status).toBe(0);
  });

  it('keeps actual normal export specifiers private and isolates only the pinned icon dependency with shared React peers', () => {
    const leaf = stage(), metaBytes = readFileSync(join(leaf, 'package.json'));
    const manifest = JSON.parse(metaBytes.toString('utf8'));
    expect(manifest.name).toBe('@finapp/ui');
    expect(manifest.version).toBe('1.16.0');
    expect(manifest.private).toBe(true);
    expect(manifest.exports).toEqual({
      './widgets/catalog': './src/widgets/catalog.ts',
      './widgets/web': './src/widgets/web/index.ts',
      './widgets/transactions/model': './src/widgets/transactions/model.ts',
      './finance/money': './src/finance/money.ts',
    });
    expect(manifest.dependencies).toEqual({ 'lucide-react': '0.468.0' });
    expect(manifest.peerDependencies).toEqual({ react: '>=19.0.0', 'react-dom': '>=19.0.0' });
    expect(manifest.sideEffects).toEqual(['./src/widgets/transactions/web/TransactionListWidget.module.css']);
    expect(sha256(metaBytes)).toBe(provenance(leaf).packageManifestSha256);
  });

  it('stages byte-identical manifests, source and portable provenance in separate fresh directories', () => {
    const left = stage('first'), right = stage('second'), evidence = provenance(left);
    const paths = ['package.json', 'README.md', provenanceName, ...evidence.sourceFiles.map(file => file.artifactPath)];
    for (const path of paths) {
      expect(readFileSync(join(left, path)).equals(readFileSync(join(right, path)))).toBe(true);
    }
    expect(readFileSync(join(left, provenanceName), 'utf8')).not.toContain(scratch);
  });

  it('excludes unrelated checkout files and rejects tampered pinned input before creating any output directory', () => {
    const baseline = stage('baseline'), copy = sourceCopyFrom(baseline);
    writeFileSync(join(copy, 'unrelated-synthetic-private.txt'), 'fixture sentinel');
    const packed = stage('copy-output', copy);
    expect(existsSync(join(packed, 'unrelated-synthetic-private.txt'))).toBe(false);
    expect(invoke('verify', packed).status).toBe(0);
    writeFileSync(join(copy, 'packages/ui/src/widgets/catalog.ts'), 'synthetic changed source');
    const bad = join(scratch, 'bad-output');
    const run = invoke('stage', copy, bad);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('PINNED_SOURCE_HASH_MISMATCH:packages/ui/src/widgets/catalog.ts');
    expect(existsSync(bad)).toBe(false);
  });

  it('will not overwrite any existing destination and will not stage inside its source checkout', () => {
    const leaf = stage(), copy = sourceCopyFrom(leaf);
    const existing = join(scratch, 'existing');
    mkdirSync(existing);
    writeFileSync(join(existing, 'marker.txt'), 'keep fixture safe');
    const collision = invoke('stage', copy, existing);
    expect(collision.status).not.toBe(0);
    expect(collision.stderr).toContain('OUTPUT_ALREADY_EXISTS');
    expect(readFileSync(join(existing, 'marker.txt'), 'utf8')).toBe('keep fixture safe');
    const inside = join(copy, 'new-child');
    const blocked = invoke('stage', copy, inside);
    expect(blocked.status).not.toBe(0);
    expect(blocked.stderr).toContain('OUTPUT_MUST_BE_OUTSIDE_SOURCE_CHECKOUT');
    expect(existsSync(inside)).toBe(false);
  });

  it('refuses extraneous inventory, altered source bytes, package manifest or provenance', () => {
    const leaf = stage('extra');
    mkdirSync(join(leaf, 'unexpected-directory'));
    expect(invoke('verify', leaf).stderr).toContain('STAGED_INVENTORY_MISMATCH');

    const changedSource = stage('changed-source');
    writeFileSync(join(changedSource, 'src/finance/canonical-money.ts'), 'synthetic tamper');
    expect(invoke('verify', changedSource).stderr).toContain('STAGED_SOURCE_HASH_MISMATCH:src/finance/canonical-money.ts');

    const changedManifest = stage('changed-manifest');
    writeFileSync(join(changedManifest, 'package.json'), '{}');
    expect(invoke('verify', changedManifest).stderr).toContain('STAGED_PACKAGE_METADATA_MISMATCH');

    const changedEvidence = stage('changed-evidence');
    writeFileSync(join(changedEvidence, provenanceName), '{}');
    expect(invoke('verify', changedEvidence).stderr).toContain('STAGED_PROVENANCE_MISMATCH');
  });
});
