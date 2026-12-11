import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readXlsxRows } from './skos-import-xlsx';
import { ImportRefused } from './skos-import';
import { TAXONOMY_EXAMPLE_ROWS } from './skos-fixture-hierarchy';

const EXAMPLE_PATH = fileURLToPath(new URL('../../../../examples/Taxonomy_Examplte.xlsx', import.meta.url));

function fileOf(path: string, name: string): File {
	const buffer = readFileSync(path);
	return new File([buffer], name);
}

describe('readXlsxRows (STORY-627)', () => {
	it('reads the real examples/Taxonomy_Examplte.xlsx into the exact rows STORY-625 asserts against', async () => {
		const rows = await readXlsxRows(fileOf(EXAMPLE_PATH, 'Taxonomy_Examplte.xlsx'));
		expect(rows).toEqual(TAXONOMY_EXAMPLE_ROWS);
	});

	it('refuses a non-spreadsheet file with a clear, user-facing error rather than an unhandled exception', async () => {
		const bogus = new File(['this is not a zip file at all'], 'broken.xlsx');
		await expect(readXlsxRows(bogus)).rejects.toThrow(ImportRefused);
	});
});
