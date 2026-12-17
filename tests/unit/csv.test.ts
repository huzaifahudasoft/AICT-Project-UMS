import { describe, expect, it } from 'vitest';
import { CsvLimitError, csvHeaders, maxCsvRows, stringifySafeCsv } from '@/lib/csv';
import { redactSensitive } from '@/modules/audit/policy';
describe('safe CSV and redaction', () => {
  it('neutralizes leading formulas and escapes RFC 4180 delimiters', () => {
    expect(
      stringifySafeCsv(
        ['name', 'data'],
        [
          ['=SUM(A1)', '+cmd'],
          ['-1+1', '@foo'],
          ['\t=1', '  =HYPERLINK("x")'],
          ['a,b', 'line\r\n"two"'],
          [null, undefined],
        ],
      ),
    ).toBe(
      '"name","data"\r\n"\'=SUM(A1)","\'+cmd"\r\n"\'-1+1","\'@foo"\r\n"\'\t=1","\'  =HYPERLINK(""x"")"\r\n"a,b","line\r\n""two"""\r\n"",""\r\n',
    );
    expect(() =>
      stringifySafeCsv(
        ['x'],
        Array.from({ length: maxCsvRows + 1 }, () => ['x']),
      ),
    ).toThrow(CsvLimitError);
  });
  it('sanitizes filenames and recursively redacts private fields', () => {
    expect(csvHeaders('../../a"\r\n.csv')).toEqual({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="_.._a___.csv"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    expect(
      redactSensitive({
        passwordHash: 'a',
        nested: [{ csrfToken: 'x', answers: [1], safe: 'ok' }],
      }),
    ).toEqual({
      passwordHash: '[REDACTED]',
      nested: [{ csrfToken: '[REDACTED]', answers: '[REDACTED]', safe: 'ok' }],
    });
  });
});
