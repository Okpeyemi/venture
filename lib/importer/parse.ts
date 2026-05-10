import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';

export type RawSheetRow = Record<string, unknown>;

/**
 * Stream-parses the first worksheet of an xlsx file and yields one object
 * per data row, keyed by the column headers from row 1.
 *
 * Memory footprint is bounded — works on the 22k-row file without loading
 * the whole sheet at once.
 */
export async function* parseXlsx(filePath: string): AsyncGenerator<RawSheetRow, void, unknown> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(createReadStream(filePath), {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    worksheets: 'emit',
  });

  for await (const worksheet of workbook) {
    let headers: string[] | null = null;

    for await (const row of worksheet) {
      const values = row.values as unknown[];
      // exceljs prepends a null at index 0 to be 1-indexed.
      const cells = values.slice(1);

      if (!headers) {
        headers = cells.map((v) => (v == null ? '' : String(v).trim()));
        continue;
      }

      const obj: RawSheetRow = {};
      for (let i = 0; i < headers.length; i++) {
        const key = headers[i];
        if (!key) continue;
        let v = cells[i];
        // Excel may store hyperlinks as { text, hyperlink } — keep the URL.
        if (v && typeof v === 'object' && 'hyperlink' in (v as Record<string, unknown>)) {
          v = (v as { hyperlink: string }).hyperlink;
        }
        obj[key] = v ?? null;
      }

      // Skip empty rows.
      if (Object.values(obj).every((v) => v === null || v === '' || v === undefined)) continue;
      yield obj;
    }

    // Only process the first worksheet.
    return;
  }
}

/** SHA256 hash of a file (used for import-batch idempotency). */
export function sha256File(filePath: string): string {
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex');
}
