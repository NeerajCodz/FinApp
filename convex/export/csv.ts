const FORMULA_PREFIX = /^(?:[\t\r]|\s*[=+\-@])/;
const NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;

export function csvValue(value: unknown): string {
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  const safe = FORMULA_PREFIX.test(text) && !NEGATIVE_NUMBER.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function exportCsv(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const seen = new Set<string>();
  const headers: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(key);
      }
    }
  }
  if (headers.length === 0) return '';
  return [
    headers.map((header) => csvValue(header)).join(','),
    ...rows.map((row) => headers.map((header) => csvValue(row[header])).join(',')),
  ].join('\n');
}
