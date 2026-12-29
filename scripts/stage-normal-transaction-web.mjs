#!/usr/bin/env node
/**
 * Stage ONLY the independently reviewed normal transaction web leaf into a fresh local directory.
 * No network, workspace links, package publishing, credentials, or source checkout changes.
 * Exact pinned source bytes only; update this manifest through review when the leaf changes.
 */
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const SOURCE_COMMIT = 'dec90f3d95af65e091edb003cecd0dd4ec7c085b';
const SOURCE_TREE = '90ed28fbbb80942d4346b5a91f807e3d271c092a';
const SOURCE_MANIFEST = 'packages/ui/package.json';
const SOURCE_MANIFEST_BLOB = '34b41fa765feaaaa321f7047cfad89b013d8d649';
const VERSION = '1.16.0';
const MAX_FILE_BYTES = 1_000_000;
const PROVENANCE = 'FINAPP_WEB_LEAF_PROVENANCE.json';
const README = 'README.md';
const publicExports = Object.freeze({
  './widgets/catalog': './src/widgets/catalog.ts',
  './widgets/web': './src/widgets/web/index.ts',
  './widgets/transactions/model': './src/widgets/transactions/model.ts',
  './finance/money': './src/finance/money.ts',
});
const sources = Object.freeze([
  {
    "source": "packages/ui/src/widgets/web/index.ts",
    "target": "src/widgets/web/index.ts",
    "sourceBlob": "c2216488c0ef671b2cf51d5979eb2042621e8a66",
    "stagedBlob": "c2216488c0ef671b2cf51d5979eb2042621e8a66"
  },
  {
    "source": "packages/ui/src/widgets/catalog.ts",
    "target": "src/widgets/catalog.ts",
    "sourceBlob": "68ef8e0cb6853f19bd3e8c0400e8218cc67031ec",
    "stagedBlob": "68ef8e0cb6853f19bd3e8c0400e8218cc67031ec"
  },
  {
    "source": "packages/ui/src/widgets/data.ts",
    "target": "src/widgets/data.ts",
    "sourceBlob": "4207cd192b84104a512c1d99dc158e04897f6315",
    "stagedBlob": "4207cd192b84104a512c1d99dc158e04897f6315"
  },
  {
    "source": "packages/ui/src/widgets/fontFamily.ts",
    "target": "src/widgets/fontFamily.ts",
    "sourceBlob": "32f1b0c8e2e696466b88590d34982d5c52405b9c",
    "stagedBlob": "32f1b0c8e2e696466b88590d34982d5c52405b9c"
  },
  {
    "source": "packages/ui/src/widgets/transactions/model.ts",
    "target": "src/widgets/transactions/model.ts",
    "sourceBlob": "d7fe527828ba116d6c7db47e7f2e0cd3e3cc4eb5",
    "stagedBlob": "d7fe527828ba116d6c7db47e7f2e0cd3e3cc4eb5"
  },
  {
    "source": "packages/ui/src/widgets/transactions/web/TransactionListWidget.tsx",
    "target": "src/widgets/transactions/web/TransactionListWidget.tsx",
    "sourceBlob": "4197c4df554bd46953aa31be8c75dbb8aedd0c0c",
    "stagedBlob": "4197c4df554bd46953aa31be8c75dbb8aedd0c0c"
  },
  {
    "source": "packages/ui/src/widgets/transactions/web/TransactionListWidget.module.css",
    "target": "src/widgets/transactions/web/TransactionListWidget.module.css",
    "sourceBlob": "7cbf4c31f2c769bf591569e7c18318b2836e4795",
    "stagedBlob": "7cbf4c31f2c769bf591569e7c18318b2836e4795"
  },
  {
    "source": "packages/ui/src/finance/transactionSign.ts",
    "target": "src/finance/transactionSign.ts",
    "sourceBlob": "5f58a57c2a19568c56c2b62ed1ac28e71357a944",
    "stagedBlob": "5f58a57c2a19568c56c2b62ed1ac28e71357a944"
  },
  {
    "source": "packages/ui/src/finance/transactionTypes.ts",
    "target": "src/finance/transactionTypes.ts",
    "sourceBlob": "0321444d528135e324342192b1fe121dbcb79f7f",
    "stagedBlob": "0321444d528135e324342192b1fe121dbcb79f7f"
  },
  {
    "source": "packages/ui/src/finance/web/TransactionRowView.tsx",
    "target": "src/finance/web/TransactionRowView.tsx",
    "sourceBlob": "084e897bb46ce65e3e3bf2eb3fb652fffa307082",
    "stagedBlob": "084e897bb46ce65e3e3bf2eb3fb652fffa307082"
  },
  {
    "source": "packages/ui/src/finance/web/CategoryIconView.tsx",
    "target": "src/finance/web/CategoryIconView.tsx",
    "sourceBlob": "67004d9e031b27676c4e13e59d295d5827c0fa6f",
    "stagedBlob": "67004d9e031b27676c4e13e59d295d5827c0fa6f"
  },
  {
    "source": "packages/ui/src/finance/web/MoneyDisplay.tsx",
    "target": "src/finance/web/MoneyDisplay.tsx",
    "sourceBlob": "4875e139c6196f559b011a7b1dbb11c904f3abe0",
    "stagedBlob": "4875e139c6196f559b011a7b1dbb11c904f3abe0"
  },
  {
    "source": "packages/ui/src/finance/money.ts",
    "target": "src/finance/money.ts",
    "sourceBlob": "4c0dca8fc07bd5ed13780ddfe57558c94bd3ac88",
    "stagedBlob": "6c845087f2d037b4c84b855f43f149a9269d2757"
  },
  {
    "source": "packages/ui/src/tokens.ts",
    "target": "src/tokens.ts",
    "sourceBlob": "1b1472578c46a856f33cec7c90cc6c83e4f73e9c",
    "stagedBlob": "1b1472578c46a856f33cec7c90cc6c83e4f73e9c"
  },
  {
    "source": "convex/shared/money.ts",
    "target": "src/finance/canonical-money.ts",
    "sourceBlob": "ad21a4003e0077d76b28c35c58f6bde867624911",
    "stagedBlob": "ad21a4003e0077d76b28c35c58f6bde867624911"
  }
]);

const artifactReadme = [
  '# Private FinApp normal transaction web leaf',
  '',
  'Exact source provenance is recorded in ' + PROVENANCE + '.',
  'This is an internal, private, source-only web artifact; not a full FinApp package or release.',
  'Use the reviewed host consumer gate before integration. No login, finance data or native support is implied.',
  '',
].join('\n');

function fixedError(code) {
  throw new Error(code);
}

function gitBlob(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function jsonBytes(value) {
  return Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function localPath(root, entry) {
  return join(root, ...entry.split('/'));
}

function isWithin(root, child) {
  const rel = relative(root, child);
  return rel === '' || (!isAbsolute(rel) && !rel.startsWith('..' + sep) && rel !== '..');
}

/** Exact regular file, no symbolic links or parent-directory aliases. */
function readRegular(root, entry) {
  const path = localPath(root, entry);
  const metadata = lstatSync(path);
  if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > MAX_FILE_BYTES ||
      realpathSync(path) !== path) fixedError('INVALID_SOURCE_OR_STAGED_FILE:' + entry);
  const bytes = readFileSync(path);
  if (bytes.length > MAX_FILE_BYTES) fixedError('INVALID_SOURCE_OR_STAGED_FILE:' + entry);
  return bytes;
}

function readPinned(root, entry, blob) {
  const bytes = readRegular(root, entry);
  if (gitBlob(bytes) !== blob) fixedError('PINNED_SOURCE_HASH_MISMATCH:' + entry);
  return bytes;
}

function packageManifest() {
  // Deliberately not the complete monorepo package manifest. Exact FinApp icons remain
  // a private leaf dependency rather than forcing Tony's newer icon library peer.
  return {
    name: '@finapp/ui',
    version: VERSION,
    private: true,
    exports: publicExports,
    files: ['src', README, PROVENANCE],
    sideEffects: ['./src/widgets/transactions/web/TransactionListWidget.module.css'],
    peerDependencies: { react: '>=19.0.0', 'react-dom': '>=19.0.0' },
    dependencies: { 'lucide-react': '0.468.0' },
  };
}

function checkOriginalManifest(root) {
  const bytes = readPinned(root, SOURCE_MANIFEST, SOURCE_MANIFEST_BLOB);
  const original = JSON.parse(bytes.toString('utf8'));
  if (original.name !== '@finapp/ui' || original.version !== VERSION || original.private !== true ||
      Object.entries(publicExports).some(([key, path]) => original.exports?.[key] !== path)) {
    fixedError('SOURCE_PACKAGE_CONTRACT_MISMATCH');
  }
}

function stagedBytes(entry, original) {
  if (entry.source !== 'packages/ui/src/finance/money.ts') return original;
  // The existing public formatter shim only changes its import location. The actual
  // canonical formatter source below is copied byte for byte, not reimplemented.
  const value = original.toString('utf8');
  const aliases = value.match(/'@convex\/shared\/money'/g);
  if (aliases?.length !== 2) fixedError('CANONICAL_MONEY_ALIAS_SHAPE_MISMATCH');
  return Buffer.from(value.replaceAll("'@convex/shared/money'", "'./canonical-money'"), 'utf8');
}

/** Stable provenance; deliberately no local paths, timestamps, env or other user metadata. */
function provenanceFor(staged) {
  return {
    schema: 1,
    sourceRepository: 'NeerajCodz/FinApp',
    sourceCommit: SOURCE_COMMIT,
    sourceTree: SOURCE_TREE,
    sourcePackageManifest: { path: SOURCE_MANIFEST, gitBlob: SOURCE_MANIFEST_BLOB },
    packageName: '@finapp/ui',
    packageVersion: VERSION,
    packageManifestSha256: sha256(jsonBytes(packageManifest())),
    context: 'private-normal-transaction-web-only',
    transformation: 'two exact formatter-shim import specifiers relocated to unchanged package-local canonical money',
    sourceFiles: sources.map(entry => ({
      source: entry.source,
      sourceGitBlob: entry.sourceBlob,
      artifactPath: entry.target,
      artifactGitBlob: entry.stagedBlob,
      artifactSha256: sha256(staged.get(entry.target)),
    })),
  };
}

function collectEntries(root) {
  const entries = [];
  const allowed = new Set(expectedEntries());
  function walk(directory, prefix) {
    for (const child of readdirSync(directory, { withFileTypes: true })) {
      const entry = prefix ? prefix + '/' + child.name : child.name;
      const path = join(directory, child.name);
      const kind = (child.isDirectory() ? 'dir:' : 'file:') + entry;
      // Reject unrelated entries before traversing them, including unrelated directories.
      if (!allowed.has(kind)) fixedError('STAGED_INVENTORY_MISMATCH');
      if (child.isSymbolicLink() || (!child.isDirectory() && !child.isFile()) || realpathSync(path) !== path) {
        fixedError('INVALID_STAGED_ENTRY');
      }
      entries.push(kind);
      if (child.isDirectory()) walk(path, entry);
    }
  }
  walk(root, '');
  return entries.sort();
}

function expectedEntries() {
  const listed = new Set();
  for (const entry of ['package.json', README, PROVENANCE, ...sources.map(source => source.target)]) {
    listed.add('file:' + entry);
    const parts = entry.split('/');
    for (let i = 1; i < parts.length; i++) listed.add('dir:' + parts.slice(0, i).join('/'));
  }
  return [...listed].sort();
}

function sameBytes(left, right) {
  return left.length === right.length && left.equals(right);
}

function verify(directory) {
  const path = resolve(directory);
  if (!lstatSync(path).isDirectory()) fixedError('INVALID_STAGE_DIRECTORY');
  const root = realpathSync(path);
  const actual = collectEntries(root), expected = expectedEntries();
  if (actual.length !== expected.length || actual.some((entry, index) => entry !== expected[index])) {
    fixedError('STAGED_INVENTORY_MISMATCH');
  }
  const staged = new Map();
  for (const entry of sources) {
    const bytes = readRegular(root, entry.target);
    if (gitBlob(bytes) !== entry.stagedBlob) fixedError('STAGED_SOURCE_HASH_MISMATCH:' + entry.target);
    staged.set(entry.target, bytes);
  }
  if (!sameBytes(readRegular(root, 'package.json'), jsonBytes(packageManifest())) ||
      !sameBytes(readRegular(root, README), Buffer.from(artifactReadme, 'utf8'))) {
    fixedError('STAGED_PACKAGE_METADATA_MISMATCH');
  }
  if (!sameBytes(readRegular(root, PROVENANCE), jsonBytes(provenanceFor(staged)))) {
    fixedError('STAGED_PROVENANCE_MISMATCH');
  }
  return { ok: true, packageName: '@finapp/ui', version: VERSION,
    sourceCommit: SOURCE_COMMIT, sourceTree: SOURCE_TREE, sourceFiles: sources.length };
}

function stage(sourceDirectory, outputDirectory) {
  const root = realpathSync(resolve(sourceDirectory));
  if (!lstatSync(root).isDirectory()) fixedError('INVALID_SOURCE_DIRECTORY');
  const absolute = resolve(outputDirectory);
  const parent = realpathSync(dirname(absolute));
  const destination = join(parent, basename(absolute));
  if (isWithin(root, destination)) fixedError('OUTPUT_MUST_BE_OUTSIDE_SOURCE_CHECKOUT');

  // Validate every pinned input and every transformation before creating any output.
  checkOriginalManifest(root);
  const staged = new Map();
  for (const entry of sources) {
    const original = readPinned(root, entry.source, entry.sourceBlob);
    const bytes = stagedBytes(entry, original);
    if (gitBlob(bytes) !== entry.stagedBlob) fixedError('STAGING_TRANSFORMATION_MISMATCH:' + entry.target);
    staged.set(entry.target, bytes);
  }
  const written = new Map(staged);
  written.set('package.json', jsonBytes(packageManifest()));
  written.set(README, Buffer.from(artifactReadme, 'utf8'));
  written.set(PROVENANCE, jsonBytes(provenanceFor(staged)));
  // Exclusive creation is the no-overwrite gate. No deleting or replacing an existing
  // directory, even when empty. An interrupted new stage may be inspected, never reused.
  try {
    mkdirSync(destination);
  } catch (error) {
    if (error?.code === 'EEXIST') fixedError('OUTPUT_ALREADY_EXISTS');
    throw error;
  }
  for (const [entry, bytes] of written) {
    const path = localPath(destination, entry);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes, { flag: 'wx' });
  }
  return verify(destination);
}

function cli() {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'stage' && args.length === 2) return stage(args[0], args[1]);
  if (action === 'verify' && args.length === 1) return verify(args[0]);
  fixedError('USAGE: stage <exact-source-checkout> <new-output-directory> | verify <staged-package-root>');
}

try {
  console.log(JSON.stringify(cli(), null, 2));
} catch (error) {
  // No stack, source content or host path. Only fixed code or generic OS error code.
  const detail = error instanceof Error ? error.message : '';
  const fixed = /^(?:SOURCE_|INVALID_|PINNED_|CANONICAL_|STAGED_|STAGING_|OUTPUT_|USAGE:)/.test(detail);
  const diagnostic = fixed ? detail : 'LOCAL_STAGING_OPERATION_FAILED';
  console.error(diagnostic);
  process.exitCode = 1;
}
