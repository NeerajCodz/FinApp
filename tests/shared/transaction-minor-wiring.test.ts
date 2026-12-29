import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read actual reviewed source text only. Do not import the operational form,
// finance barrels, React runtime or receipt scanning here.
const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const leaf = 'packages/ui/src/finance/transactionMinor.ts';
const form = 'packages/ui/src/finance/personalTransactionForm.ts';
const legacyParser = "export function asTransactionMinor(value: unknown): bigint {\n  if (typeof value === 'bigint') return value;\n  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.trunc(value));\n  if (typeof value === 'string' && /^-?\\d+$/.test(value)) return BigInt(value);\n  return 0n;\n}\n";

describe('account balance minor source dependency boundary', () => {
  it('moves exactly the original parser and keeps the old local binding and public re-export', () => {
    const pure = read(leaf);
    const originalForm = read(form);
    expect(pure.match(/^export function asTransactionMinor\(value: unknown\): bigint \{\n[\s\S]*?\n\}\n/m)?.[0])
      .toBe(legacyParser);
    expect(pure).not.toMatch(/^\s*import\s/m);
    expect(originalForm).toContain("import { asTransactionMinor } from './transactionMinor';");
    expect(originalForm).toContain('export { asTransactionMinor };');
    expect(originalForm).not.toContain('export function asTransactionMinor(');
    expect(originalForm).toContain('return minorToDecimal(asTransactionMinor(value), currency);');
  });

  it('points account balance and existing home models at the actual pure dependency path', () => {
    const account = read('packages/ui/src/finance/accountBalances.ts');
    expect(account.match(/^import[^\n]+/gm)).toEqual(["import { asTransactionMinor } from './transactionMinor';"]);
    expect(account).not.toContain('./personalTransactionForm');
    expect(read('packages/ui/src/home/model.ts').match(/^import[^\n]+/gm)).toEqual([
      "import { projectAccountBalance, projectAccountBalanceDeltas } from '../finance/accountBalances';",
    ]);
    expect(read('packages/ui/src/finance/activeCurrency.ts')).not.toMatch(/^\s*import\s/m);
  });

  it('retains existing web/native barrel forwarding and leaves the pure helper internal', () => {
    const shared = read('packages/ui/src/finance/sharedExports.ts');
    const block = [...shared.matchAll(/^export \{\n((?:  [^\n]*\n)*)\} from '\.\/personalTransactionForm';/gm)]
      .map(match => match[1]).find(value => value.includes('asTransactionMinor,'));
    expect(block).toBeDefined();
    expect(read('packages/ui/src/finance/web/index.ts')).toContain("export * from '../sharedExports';");
    expect(read('packages/ui/src/finance/native/index.ts')).toContain("export * from '../sharedExports';");
    const pkg = JSON.parse(read('packages/ui/package.json'));
    expect(JSON.stringify(pkg.exports)).not.toContain('transactionMinor');
  });
});
