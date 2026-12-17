import { describe, expect, it } from 'vitest';
import type { ChangeLogItem } from './change-log';
import { changeLogToCsv, changeLogToJson, changeLogToMarkdown, exportFilename } from './change-log-export';

function item(over: Partial<ChangeLogItem> = {}): ChangeLogItem {
	return {
		iri: 'urn:e:1',
		kind: 'change',
		summary: 'Approved change request "Bank"',
		rationale: 'fits CQ-3',
		term: 'urn:c:Bank',
		question: 'urn:q:3',
		changeKind: 'addition',
		version: '1.0.0',
		changedBy: 'alice',
		changedAt: '2026-03-04T05:06:07.089Z',
		...over
	};
}

/** Minimal RFC 4180 reader (BOM, quotes, CRLF), as `validation-report-export.spec.ts` does. */
function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	const src = text.replace(/^﻿/, '');
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (quoted) {
			if (c === '"' && src[i + 1] === '"') (cell += '"'), i++;
			else if (c === '"') quoted = false;
			else cell += c;
		} else if (c === '"') quoted = true;
		else if (c === ',') (row.push(cell), (cell = ''));
		else if (c === '\r') continue;
		else if (c === '\n') (row.push(cell), rows.push(row), (row = []), (cell = ''));
		else cell += c;
	}
	return rows;
}

describe('changeLogToCsv (STORY-658)', () => {
	it('has a header and one row per entry', () => {
		const rows = parseCsv(changeLogToCsv([item()]));
		expect(rows).toHaveLength(2);
		expect(rows[0]).toContain('summary');
		expect(rows[1]).toContain('Approved change request "Bank"');
		expect(rows[1]).toContain('alice');
	});

	it('quotes a field containing a comma, a quote or a newline', () => {
		const rows = parseCsv(changeLogToCsv([item({ rationale: 'needs "CQ-3", and more\nsecond line' })]));
		expect(rows[1]).toContain('needs "CQ-3", and more\nsecond line');
	});

	it('is empty but valid (header only) for no entries', () => {
		const rows = parseCsv(changeLogToCsv([]));
		expect(rows).toHaveLength(1);
	});

	it('starts with the BOM and uses CRLF', () => {
		const csv = changeLogToCsv([item()]);
		expect(csv.startsWith('﻿')).toBe(true);
		expect(csv).toContain('\r\n');
	});
});

describe('changeLogToJson (STORY-658)', () => {
	it('is a parseable JSON array of the entries, unchanged', () => {
		const entries = [item(), item({ iri: 'urn:e:2', kind: 'release', summary: 'Release 1.1.0' })];
		expect(JSON.parse(changeLogToJson(entries))).toEqual(entries);
	});

	it('is an empty array for no entries', () => {
		expect(JSON.parse(changeLogToJson([]))).toEqual([]);
	});
});

describe('changeLogToMarkdown (STORY-658)', () => {
	it('is a table with one row per entry', () => {
		const md = changeLogToMarkdown([item(), item({ iri: 'urn:e:2', summary: 'Second entry' })]);
		expect(md).toContain('Approved change request "Bank"');
		expect(md).toContain('Second entry');
		expect(md).toMatch(/\|.*\|.*\|/);
	});

	it('says so when there are no entries', () => {
		expect(changeLogToMarkdown([])).toMatch(/no entries/i);
	});

	it('escapes pipes and newlines so the table stays well-formed', () => {
		const md = changeLogToMarkdown([item({ summary: 'a | b\nsecond line' })]);
		const row = md.split('\n').find((l) => l.includes('a \\| b'));
		expect(row).toBeTruthy();
		expect(row).not.toContain('\nsecond line');
	});
});

describe('exportFilename (STORY-658)', () => {
	it('follows change-log-<date>.<ext>', () => {
		const asOf = new Date('2026-11-13T09:30:00Z');
		expect(exportFilename('csv', asOf)).toBe('change-log-2026-11-13.csv');
		expect(exportFilename('json', asOf)).toBe('change-log-2026-11-13.json');
		expect(exportFilename('md', asOf)).toBe('change-log-2026-11-13.md');
	});
});
