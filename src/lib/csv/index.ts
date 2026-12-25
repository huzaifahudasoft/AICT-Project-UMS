export const maxCsvRows = 5000;
type Cell = string | number | boolean | null | undefined;
export class CsvLimitError extends Error {}
function cell(value: Cell) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function stringifySafeCsv(headers: readonly Cell[], rows: readonly (readonly Cell[])[]) {
  if (rows.length > maxCsvRows) throw new CsvLimitError('Export row limit exceeded');
  return [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
export function csvHeaders(filename: string) {
  const safe =
    filename
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 100) || 'export.csv';
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${safe}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
}
