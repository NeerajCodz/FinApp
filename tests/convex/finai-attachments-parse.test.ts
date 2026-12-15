import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readSheets } from '../../convex/ai/attachmentContent';
import { excelSerialToIso, parseCsv, readXlsx, sheetForPrompt } from '../../convex/ai/spreadsheet';
import {
  detectDateFormat,
  mapImportRows,
  parseAmount,
  parseDate,
} from '../../convex/ai/importDomain';

/** A minimal but real .xlsx: shared strings, an inline string, a date-styled cell, numbers. */
function workbook() {
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="r"><sheets><sheet name="Bank &amp; Card" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst><si><t>Date</t></si><si><t>Description</t></si><si><t>Amount</t></si><si><r><t>Coffee </t></r><r><t>&amp; cake</t></r></si><si><t>Salary</t></si></sst>',
    ),
    'xl/styles.xml': strToU8(
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      [
        '<worksheet><sheetData>',
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>',
        '<row r="2"><c r="A2" s="1"><v>46027</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>-4.5</v></c></row>',
        '<row r="4"><c r="A4" s="2"><v>46029</v></c><c r="B4" t="s"><v>4</v></c><c r="C4"><v>2500</v></c></row>',
        '<row r="5"><c r="A5" t="inlineStr"><is><t>not a date</t></is></c><c r="C5"><v>10</v></c></row>',
        '</sheetData></worksheet>',
      ].join(''),
    ),
    'xl/worksheets/sheet2.xml': strToU8(
      '<worksheet><sheetData><row r="1"><c r="B1" t="str"><v>hello</v></c><c r="C1" t="b"><v>1</v></c></row></sheetData></worksheet>',
    ),
  });
}

describe('spreadsheet readers', () => {
  it('reads every sheet of an xlsx, with shared/rich/inline strings and date-styled cells', () => {
    const [bank, notes] = readXlsx(workbook());
    expect(bank!.name).toBe('Bank & Card');
    expect(bank!.rows).toEqual([
      ['Date', 'Description', 'Amount'],
      ['2026-01-05', 'Coffee & cake', '-4.5'],
      [],
      ['2026-01-07', 'Salary', '2500'],
      ['not a date', '', '10'],
    ]);
    expect(notes).toMatchObject({ name: 'Notes', rows: [['', 'hello', 'TRUE']] });
  });

  it('refuses broken workbooks', () => {
    expect(() => readXlsx(zipSync({ 'hello.txt': strToU8('hi') }))).toThrow('INVALID_SPREADSHEET');
    expect(() => readXlsx(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('rejects STORED overlap archives with forged originalSize = 0 exceeding 60 MiB', () => {
    const payload = new Uint8Array(1024 * 1024).fill(0x20); // 1 MiB
    const firstName = strToU8('xl/worksheets/sheet1.xml');
    const localHeader = new Uint8Array(30 + firstName.length);
    const lhv = new DataView(localHeader.buffer);
    lhv.setUint32(0, 0x04034b50, true); // local file header signature
    lhv.setUint16(4, 20, true); // version needed
    lhv.setUint16(8, 0, true); // STORED
    lhv.setUint32(18, payload.length, true); // compressedSize = 1 MiB
    lhv.setUint32(22, 0, true); // forged originalSize = 0
    lhv.setUint16(26, firstName.length, true);
    localHeader.set(firstName, 30);

    const cdEntries: Uint8Array[] = [];
    let cdLength = 0;
    for (let i = 1; i <= 70; i++) {
      const name = strToU8(`xl/worksheets/sheet${i}.xml`);
      const cd = new Uint8Array(46 + name.length);
      const cdv = new DataView(cd.buffer);
      cdv.setUint32(0, 0x02014b50, true); // central directory signature
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(10, 0, true); // STORED
      cdv.setUint32(20, payload.length, true); // compressedSize = 1 MiB
      cdv.setUint32(24, 0, true); // forged originalSize = 0
      cdv.setUint16(28, name.length, true);
      cdv.setUint32(42, 0, true); // all 70 entries point to local header offset 0
      cd.set(name, 46);
      cdEntries.push(cd);
      cdLength += cd.length;
    }

    const cdOffset = localHeader.length + payload.length;
    const eocd = new Uint8Array(22);
    const eocdv = new DataView(eocd.buffer);
    eocdv.setUint32(0, 0x06054b50, true);
    eocdv.setUint16(8, 70, true);
    eocdv.setUint16(10, 70, true);
    eocdv.setUint32(12, cdLength, true);
    eocdv.setUint32(16, cdOffset, true);

    const storedOverlapZip = new Uint8Array(cdOffset + cdLength + eocd.length);
    let cursor = 0;
    storedOverlapZip.set(localHeader, cursor);
    cursor += localHeader.length;
    storedOverlapZip.set(payload, cursor);
    cursor += payload.length;
    for (const cd of cdEntries) {
      storedOverlapZip.set(cd, cursor);
      cursor += cd.length;
    }
    storedOverlapZip.set(eocd, cursor);

    expect(storedOverlapZip.length).toBeLessThan(1.1 * 1024 * 1024);
    expect(() => readSheets(storedOverlapZip, 'stored-overlap.xlsx')).toThrow(
      'SPREADSHEET_TOO_LARGE',
    );
  });

  it('rejects DEFLATE archives with forged originalSize = 0 inflating past 60 MiB', () => {
    const oversizedPayload = new Uint8Array(65 * 1024 * 1024).fill(0x20); // 65 MiB
    const deflateForgedSizeZip = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>',
      ),
      'xl/sharedStrings.xml': [oversizedPayload, { level: 1 }],
    });

    // Forge originalSize to 0 in both local file headers (+22) and central directory headers (+24).
    const view = new DataView(
      deflateForgedSizeZip.buffer,
      deflateForgedSizeZip.byteOffset,
      deflateForgedSizeZip.byteLength,
    );
    for (let i = 0; i + 46 <= deflateForgedSizeZip.length; i++) {
      const sig = view.getUint32(i, true);
      if (sig === 0x04034b50) view.setUint32(i + 22, 0, true);
      else if (sig === 0x02014b50) view.setUint32(i + 24, 0, true);
    }

    expect(deflateForgedSizeZip.length).toBeLessThan(256 * 1024);
    expect(() => readSheets(deflateForgedSizeZip, 'deflate-forged.xlsx')).toThrow(
      'SPREADSHEET_TOO_LARGE',
    );
  });

  it('rejects malformed ZIPs with duplicate entries, unsupported compression, or truncated streams', () => {
    // Truncated stream (tail/EOCD truncated and mid-entry truncated)
    const valid = workbook();
    expect(() => readXlsx(valid.subarray(0, valid.length - 40))).toThrow();
    expect(() => readXlsx(valid.subarray(0, Math.floor(valid.length / 2)))).toThrow();

    // Unsupported compression method (14 = LZMA) on a wanted entry
    const badCompression = new Uint8Array(valid);
    const badView = new DataView(badCompression.buffer);
    badView.setUint16(8, 14, true);
    expect(() => readXlsx(badCompression)).toThrow();

    // Duplicate wanted entry name in sequential local headers with a valid EOCD
    const single = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>',
      ),
    });
    const singleView = new DataView(single.buffer);
    let cdStart = single.length;
    for (let i = 0; i + 4 <= single.length; i++) {
      if (singleView.getUint32(i, true) === 0x02014b50) {
        cdStart = i;
        break;
      }
    }
    const localOnly = single.subarray(0, cdStart);
    const eocd = new Uint8Array(22);
    new DataView(eocd.buffer).setUint32(0, 0x06054b50, true);
    const duplicated = new Uint8Array(localOnly.length * 2 + eocd.length);
    duplicated.set(localOnly, 0);
    duplicated.set(localOnly, localOnly.length);
    duplicated.set(eocd, localOnly.length * 2);
    expect(() => readXlsx(duplicated)).toThrow('INVALID_SPREADSHEET');
  });
  it('dispatches ZIP signatures, not arbitrary PK-prefixed CSV', () => {
    expect(readSheets(strToU8('PK\u0005\u0006,date'), 'fake.csv')[0]!.rows).toEqual([
      ['PK\u0005\u0006', 'date'],
    ]);
  });
  it('dispatches XLSX only when bytes have a ZIP signature', () => {
    expect(readSheets(workbook(), 'bank.xlsx')[0]!.rows[0]).toEqual([
      'Date',
      'Description',
      'Amount',
    ]);
    expect(readSheets(strToU8('PK,Amount\nCoffee,-4'), 'bank.xlsx')[0]!.rows).toEqual([
      ['PK', 'Amount'],
      ['Coffee', '-4'],
    ]);
  });

  it('parses CSV with quotes, embedded newlines, BOM and a detected delimiter', () => {
    expect(parseCsv('﻿a,b\n"x, y","say ""hi"""\n"multi\nline",2\n').rows).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['multi\nline', '2'],
    ]);
    expect(parseCsv('date;amount\r\n01/02/2026;12,50\r\n').rows).toEqual([
      ['date', 'amount'],
      ['01/02/2026', '12,50'],
    ]);
  });
  it('detects delimiters outside quoted fields and favors consistent widths', () => {
    expect(parseCsv('"a,;|";b;c\n"x,y;|";2;3\nlast;4\n').rows[0]).toEqual(['a,;|', 'b', 'c']);
    expect(parseCsv('a;b;c\n1;2;3\n4;5\n').rows[0]).toEqual(['a', 'b', 'c']);
  });
  it('bounds delimiter sampling on newline-heavy CSV input', () => {
    const text = `${'x\n'.repeat(5_000_000)}header;value\n1;2`;
    expect(parseCsv(text).rows[0]).toEqual(['x']);
  });

  it('handles serial zero and the workbook 1904 date epoch', () => {
    expect(excelSerialToIso(0)).toBe('1899-12-31');
    expect(excelSerialToIso(0, true)).toBe('1904-01-01');
    expect(excelSerialToIso(1, true)).toBe('1904-01-02');
  });
  it('keeps oversized first rows within the prompt budget and signals omissions', () => {
    const rendered = sheetForPrompt(
      { name: 'large', rows: [['x'.repeat(300)], ['later']], truncated: false },
      24,
    );
    expect(rendered.length).toBeLessThanOrEqual(24);
    expect(rendered).toContain('…');
  });
  it('prioritizes the header and first data row and states the parser truncation limit', () => {
    const rendered = sheetForPrompt(
      {
        name: 'limited',
        rows: [
          ['Date', 'Amount'],
          ['2026-01-01', '10'],
          ['other', '20'],
        ],
        truncated: true,
      },
      110,
    );
    expect(rendered).toContain('Date,Amount\n2026-01-01,10');
    expect(rendered).toContain('parser limit reached at 5000 rows (total unknown)');
    expect(rendered.length).toBeLessThanOrEqual(110);
  });
  it('converts date-styled serial zero with the workbook date1904 epoch', () => {
    const bytes = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1"/></sheets></workbook>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row r="1"><c r="A1" s="0"><v>0</v></c></row></sheetData></worksheet>',
      ),
      'xl/styles.xml': strToU8('<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>'),
    });
    expect(readXlsx(bytes)[0]!.rows).toEqual([['1904-01-01']]);
  });

  it('converts Excel serials across the 1900 leap-year bug', () => {
    expect(excelSerialToIso(1)).toBe('1900-01-01');
    expect(excelSerialToIso(61)).toBe('1900-03-01');
    expect(excelSerialToIso(46027)).toBe('2026-01-05');
    expect(excelSerialToIso(-3)).toBeNull();
  });

  it('renders sheets for the prompt within a budget and says how many rows are left out', () => {
    const sheet = parseCsv(
      ['h1,h2', ...Array.from({ length: 50 }, (_, i) => `row${i},${i}`)].join('\n'),
    );
    const text = sheetForPrompt(sheet, 60);
    expect(text.startsWith('h1,h2\nrow0,0')).toBe(true);
    expect(text).toMatch(/51 rows total; \d+ not shown/);
    expect(sheetForPrompt(parseCsv('a,b\n1,2'), 1000)).toBe('a,b\n1,2');
  });
});

describe('import parsing', () => {
  it('reads amounts exactly in many notations', () => {
    expect(parseAmount('₹1,23,456.50', 'INR')).toEqual({ minor: 12_345_650n, negative: false });
    expect(parseAmount('(45.00)', 'USD')).toEqual({ minor: 4500n, negative: true });
    expect(parseAmount('1.234,56 €', 'EUR')).toEqual({ minor: 123_456n, negative: false });
    expect(parseAmount('12,5', 'EUR')).toEqual({ minor: 1250n, negative: false });
    expect(parseAmount('1,234', 'USD')).toEqual({ minor: 123_400n, negative: false });
    expect(parseAmount('45.10-', 'USD')).toEqual({ minor: 4510n, negative: true });
    expect(parseAmount('300 CR', 'INR')).toEqual({
      minor: 30_000n,
      negative: false,
      hint: 'income',
    });
    expect(parseAmount('USD -7', 'USD')).toEqual({ minor: 700n, negative: true });
    expect(parseAmount('1500', 'JPY')).toEqual({ minor: 1500n, negative: false });
    expect(parseAmount('1.005', 'USD')).toBeNull();
    expect(parseAmount('abc', 'USD')).toBeNull();
    expect(parseAmount('', 'USD')).toBeNull();
  });

  it('reads dates in common formats and detects day/month order from the data', () => {
    const noon = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12);
    expect(parseDate('2026-01-05', 'DMY')).toBe(noon(2026, 1, 5));
    expect(parseDate('05/01/2026', 'DMY')).toBe(noon(2026, 1, 5));
    expect(parseDate('01/05/2026', 'MDY')).toBe(noon(2026, 1, 5));
    expect(parseDate('5-Jan-26', 'DMY')).toBe(noon(2026, 1, 5));
    expect(parseDate('Jan 5, 2026', 'DMY')).toBe(noon(2026, 1, 5));
    expect(parseDate('46027', 'DMY')).toBe(noon(2026, 1, 5));
    expect(parseDate('31/02/2026', 'DMY')).toBeNull();
    expect(detectDateFormat(['01/02/2026', '25/02/2026'], true)).toBe('DMY');
    expect(detectDateFormat(['02/25/2026'], false)).toBe('MDY');
    expect(detectDateFormat(['01/02/2026'], true)).toBe('MDY');
  });

  it('maps a bank sheet to transactions and reports rows it could not read', () => {
    const [bank] = readXlsx(workbook());
    const result = mapImportRows(
      bank!,
      { date: 'date', description: 'Description', amount: 'C' },
      { currency: 'USD' },
    );
    expect(result.rows).toEqual([
      {
        row: 2,
        occurredAt: Date.UTC(2026, 0, 5, 12),
        type: 'expense',
        amountMinor: '450',
        title: 'Coffee & cake',
      },
      {
        row: 4,
        occurredAt: Date.UTC(2026, 0, 7, 12),
        type: 'income',
        amountMinor: '250000',
        title: 'Salary',
      },
    ]);
    expect(result.skipped).toEqual([{ row: 5, reason: 'Unreadable date “not a date”' }]);
  });

  it('supports debit/credit columns, a type column and all-positive expense exports', () => {
    const debitCredit = parseCsv(
      'Date,Narration,Withdrawal,Deposit,Category\n02/01/2026,Rent,15000,,Housing\n03/01/2026,Pay,,50000,\n04/01/2026,Zero,0,,\n',
    );
    const mapped = mapImportRows(
      debitCredit,
      {
        date: 'Date',
        description: 'Narration',
        debit: 'Withdrawal',
        credit: 'Deposit',
        category: 'Category',
      },
      { currency: 'INR' },
    );
    expect(mapped.rows.map((row) => [row.type, row.amountMinor, row.category])).toEqual([
      ['expense', '1500000', 'Housing'],
      ['income', '5000000', undefined],
    ]);
    expect(mapped.skipped).toEqual([{ row: 4, reason: 'No readable amount' }]);

    const typed = parseCsv(
      'when,what,amt,kind\n2026-01-01,Refund,20,Credit\n2026-01-02,Lunch,12,Debit\n',
    );
    expect(
      mapImportRows(
        typed,
        { date: 'when', description: 'what', amount: 'amt', type: 'kind' },
        { currency: 'USD' },
      ).rows.map((row) => row.type),
    ).toEqual(['income', 'expense']);

    const refunds = parseCsv(
      'date,amount,credit,type\n2026-01-01,30,,Refund\n2026-01-02,,20,Refund\n',
    );
    expect(
      mapImportRows(
        refunds,
        {
          date: 'date',
          amount: 'amount',
          credit: 'credit',
          type: 'type',
        },
        { currency: 'USD' },
      ).rows.map((row) => row.type),
    ).toEqual(['refund', 'refund']);

    const positives = parseCsv('d,a\n2026-01-01,5\n2026-01-02,7\n');
    expect(
      mapImportRows(positives, { date: 'd', amount: 'a' }, { currency: 'USD' }).rows.every(
        (row) => row.type === 'expense' && row.title === 'Imported transaction',
      ),
    ).toBe(true);
  });

  it('rejects a mapping that names a missing column', () => {
    const sheet = parseCsv('Date,Amount\n2026-01-01,5\n');
    expect(() =>
      mapImportRows(sheet, { date: 'Day', amount: 'Amount' }, { currency: 'USD' }),
    ).toThrow('IMPORT_COLUMN_NOT_FOUND:date');
    expect(() => mapImportRows(sheet, { date: 'Date' }, { currency: 'USD' })).toThrow(
      'IMPORT_COLUMN_NOT_FOUND:amount',
    );
  });
});
