#!/usr/bin/env node
/**
 * Verifies that every Dockerfile under infra/docker/ copies all workspace
 * package.json manifests declared in root package.json before running
 * `bun install --frozen-lockfile`.
 */
import console from 'node:console';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dockerDir = join(root, 'infra', 'docker');

function normalizePath(value) {
  return value.replace(/^\.\//, '').replace(/\/+$/, '');
}

/**
 * Parses a Dockerfile into logical instructions, stripping comment lines and
 * joining backslash-continued lines.
 */
function parseDockerfileInstructions(content) {
  const instructions = [];
  let current = '';

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    if (trimmed.endsWith('\\')) {
      current += `${trimmed.slice(0, -1).trimEnd()} `;
    } else {
      current += trimmed;
      instructions.push(current.trim());
      current = '';
    }
  }

  if (current.trim()) {
    instructions.push(current.trim());
  }

  return instructions;
}

/**
 * Extracts source paths, destination path, and whether `--parents` was set
 * from a Dockerfile `COPY` instruction.
 */
function parseCopyInstruction(instruction) {
  const rest = instruction.replace(/^COPY\s+/i, '').trim();
  const flags = [];
  let remainder = rest;

  while (remainder.startsWith('--')) {
    const match = remainder.match(/^(--\S+)\s+(.*)$/);
    if (!match) {
      return null;
    }
    flags.push(match[1]);
    remainder = match[2].trim();
  }

  let args;
  if (remainder.startsWith('[')) {
    try {
      const parsed = JSON.parse(remainder);
      if (!Array.isArray(parsed) || parsed.length < 2) {
        return null;
      }
      args = parsed.map(String);
    } catch {
      return null;
    }
  } else {
    args = remainder.split(/\s+/).filter(Boolean);
    if (args.length < 2) {
      return null;
    }
  }

  const hasParents = flags.includes('--parents');
  const dest = args[args.length - 1];
  const sources = args.slice(0, -1);

  return { sources, dest, hasParents };
}

/**
 * Checks a single Dockerfile's contents against the declared workspace list.
 */
export function checkDockerfileContent(content, workspaces) {
  const instructions = parseDockerfileInstructions(content);
  const installIndex = instructions.findIndex(
    (line) =>
      /^RUN\s+/i.test(line) && /\bbun\s+install\b/.test(line) && /--frozen-lockfile\b/.test(line),
  );

  if (installIndex === -1) {
    return {
      ok: false,
      reason: 'missing `RUN bun install --frozen-lockfile` instruction',
      missing: [...workspaces],
    };
  }

  const copiedWorkspaces = new Set();
  for (const instruction of instructions.slice(0, installIndex)) {
    if (!/^COPY\s+/i.test(instruction)) {
      continue;
    }

    const parsed = parseCopyInstruction(instruction);
    if (!parsed) {
      continue;
    }

    const normalizedDest = normalizePath(parsed.dest);
    for (const src of parsed.sources) {
      const normalizedSrc = normalizePath(src);
      for (const workspace of workspaces) {
        const expectedSrc = `${workspace}/package.json`;
        if (normalizedSrc !== expectedSrc) {
          continue;
        }
        const validDest =
          normalizedDest === workspace ||
          normalizedDest === expectedSrc ||
          (parsed.hasParents && (normalizedDest === '' || normalizedDest === '.'));
        if (validDest) {
          copiedWorkspaces.add(workspace);
        }
      }
    }
  }

  const missing = workspaces.filter((workspace) => !copiedWorkspaces.has(workspace));
  return {
    ok: missing.length === 0,
    reason: null,
    missing,
  };
}

function main() {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const workspaces = Array.isArray(rootPkg.workspaces)
    ? rootPkg.workspaces.map((ws) => normalizePath(String(ws)))
    : [];

  if (workspaces.length === 0) {
    console.error('Error: root package.json declares no workspaces.');
    process.exit(1);
  }

  const dockerfiles = readdirSync(dockerDir)
    .filter((entry) => entry === 'Dockerfile' || entry.endsWith('.Dockerfile'))
    .sort();

  if (dockerfiles.length === 0) {
    console.error('Error: no Dockerfile or *.Dockerfile files found under infra/docker/.');
    process.exit(1);
  }

  let hasErrors = false;
  for (const filename of dockerfiles) {
    const filePath = join(dockerDir, filename);
    const content = readFileSync(filePath, 'utf8');
    const result = checkDockerfileContent(content, workspaces);

    if (!result.ok) {
      hasErrors = true;
      if (result.reason) {
        console.error(`infra/docker/${filename}: ${result.reason}`);
      } else {
        console.error(
          `infra/docker/${filename}: missing workspace manifest COPY before \`RUN bun install --frozen-lockfile\`:`,
        );
        for (const workspace of result.missing) {
          console.error(`  - COPY ${workspace}/package.json ./${workspace}/`);
        }
      }
    }
  }

  if (hasErrors) {
    process.exit(1);
  }

  const label = dockerfiles.length === 1 ? 'Dockerfile copies' : 'Dockerfiles copy';
  console.log(
    `OK: ${dockerfiles.length} ${label} all ${workspaces.length} workspace package.json manifests before \`bun install --frozen-lockfile\`.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
