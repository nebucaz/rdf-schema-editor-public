/**
 * `.xlsx` file support (schemes-lang STORY-627): a thin adapter reading an uploaded spreadsheet's first sheet
 * into the same `string[][]` row shape `parseCsv` already produces for a `.csv` file ("header is row 0"), so
 * STORY-625's hierarchical parser -- or any future consumer -- takes the same input regardless of source
 * format. Uses `read-excel-file`'s "universal" build: no `Worker`, no Node-only API, so it runs the same way
 * in the browser (this app's static-SPA architecture) and under Vitest.
 */
import { readSheet } from 'read-excel-file/universal';
import { ImportRefused } from './skos-import';

function cellToString(cell: unknown): string {
	if (cell === null || cell === undefined) return '';
	if (cell instanceof Date) return cell.toISOString();
	return String(cell);
}

/** Reads `file`'s first sheet into rows of strings. Throws `ImportRefused` with a clear, user-facing message
 *  for a malformed or non-spreadsheet file, never an unhandled exception. */
export async function readXlsxRows(file: File): Promise<string[][]> {
	let rows: unknown[][];
	try {
		rows = await readSheet(file);
	} catch (e) {
		throw new ImportRefused(`The file could not be read as a spreadsheet: ${e instanceof Error ? e.message : 'invalid file'}`);
	}
	return rows.map((row) => row.map(cellToString));
}
