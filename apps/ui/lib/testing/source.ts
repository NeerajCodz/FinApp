import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repo root (apps/ui/lib/testing → ../../../..). */
export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export function readRepoFile(relative: string): string {
  return readFileSync(join(REPO_ROOT, relative), 'utf8');
}

/**
 * Runtime (non-type) names exported by a module's source: `export { A, B as C }`,
 * `export function X`, `export const X`. Type-only exports are skipped.
 */
export function valueExports(source: string): Set<string> {
  const names = new Set<string>();
  for (const match of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const raw of match[1]!.split(',')) {
      const part = raw.trim();
      if (!part || part.startsWith('type ')) continue;
      const alias = part
        .split(/\s+as\s+/)
        .pop()!
        .trim();
      if (alias) names.add(alias);
    }
  }
  for (const match of source.matchAll(
    /^export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z_$][\w$]*)/gm,
  )) {
    names.add(match[1]!);
  }
  return names;
}

export function listFiles(relativeDir: string, extensions = ['.ts', '.tsx']): string[] {
  const root = join(REPO_ROOT, relativeDir);
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.next') continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (extensions.some((ext) => name.endsWith(ext))) out.push(path);
    }
  };
  walk(root);
  return out;
}
