import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ValidationFinding } from './validation-report-model.js';
import {
	reportToCsv,
	reportToJson,
	reportToMarkdown,
	exportFilename,
	type ReportExportInput
} from './validation-report-export.js';

function finding(over: Partial<ValidationFinding> = {}): ValidationFinding {
	return {
		individualIri: 'http://ns#a',
		individualLabel: 'Anna',
		typeIri: 'http://ns#Person',
		path: 'http://ns#name',
		constraint: 'pattern',
		message: 'm',
		ruleId: 'R-1',
		qualityDimension: 'Format',
		shapeIri: 'http://ns#S',
		id: 'abcdefghijklmnop',
		...over
	};
}

const runAt = new Date('2026-11-13T09:30:00Z');
const input = (over: Partial<ReportExportInput> = {}): ReportExportInput => ({
	findings: [finding()],
	notChecked: [],
	view: 'identity',
	runAt,
	appVersion: '1.4.0',
	hiddenNamespaces: [],
	...over
});

/** Minimal RFC 4180 reader (BOM, quotes, CRLF) so the round trip is checked, not the writer's own format. */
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

const itamFile = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../examples/itam-shapes/itam-expected.json', import.meta.url)), 'utf8')
) as { findings: { individual: string; ruleId: string; constraint: string; path: string; value?: string }[] };
const itam: ValidationFinding[] = itamFile.findings.map((f) =>
	finding({
		individualIri: f.individual,
		individualLabel: f.individual.split('#')[1],
		ruleId: f.ruleId,
		constraint: f.constraint,
		path: f.path,
		...(f.value === undefined ? {} : { value: f.value })
	})
);

describe('reportToCsv', () => {
	it('has the header, one row per finding and one per not-checked constraint', () => {
		const rows = parseCsv(
			reportToCsv(input({ notChecked: [{ shapeIri: 'http://ns#S2', ruleId: 'R-9', construct: 'sh:in', reason: 'not supported' }] }))
		);
		expect(rows[0]).toEqual(['kind', 'identity', 'label', 'type', 'rule', 'dimension', 'severity', 'path', 'constraint', 'value', 'message', 'shape', 'findingId', 'issueStatus', 'assignee', 'issueId', 'externalUrl']);
		expect(rows).toHaveLength(3);
		expect(rows[1]).toEqual(['finding', 'http://ns#a', 'Anna', 'http://ns#Person', 'R-1', 'Format', 'violation', 'http://ns#name', 'pattern', '', 'm', 'http://ns#S', 'abcdefghijklmnop', '', '', '', '']);
		expect(rows[2]).toEqual(['notChecked', '', '', '', 'R-9', '', '', '', 'sh:in', '', 'not supported', 'http://ns#S2', '', '', '', '', '']);
	});

	it('starts with the BOM and uses CRLF', () => {
		const csv = reportToCsv(input());
		expect(csv.startsWith('﻿')).toBe(true);
		expect(csv).toContain('\r\n');
	});

	it('neutralises values that spreadsheets would run as formulas', () => {
		for (const value of ['=1+1', '+cmd', '-x', '@SUM(A1)']) {
			const rows = parseCsv(reportToCsv(input({ findings: [finding({ value })] })));
			expect(rows[1][9]).toBe(`'${value}`);
		}
	});

	it('keeps a whitespace-only value and writes no value for an empty one', () => {
		const rows = parseCsv(reportToCsv(input({ findings: [finding({ value: '  ' }), finding({ value: '' })] })));
		expect(rows[1][9]).toBe('  ');
		expect(rows[2][9]).toBe('');
	});

	it('is flat whatever the view', () => {
		const a = reportToCsv(input({ view: 'identity' }));
		expect(reportToCsv(input({ view: 'rule' }))).toBe(a);
	});
});

describe('reportToJson', () => {
	it('parses back to the same findings with value, plus meta, counts, filter and notChecked', () => {
		const nc = [{ shapeIri: 'http://ns#S2', ruleId: 'R-9', construct: 'sh:in', reason: 'r' }];
		const findings = [finding({ value: '' }), finding({ individualIri: 'http://ns#b', constraint: 'minCount' })];
		const parsed = JSON.parse(reportToJson(input({ findings, notChecked: nc, view: 'rule', hiddenNamespaces: ['http://other'] })));
		expect(parsed).toEqual({
			generatedAt: '2026-11-13T09:30:00.000Z',
			appVersion: '1.4.0',
			view: 'rule',
			counts: { findings: 2, identities: 2, bySeverity: { violation: 2, warning: 0, info: 0 } },
			filter: { hiddenNamespaces: ['http://other'] },
			violations: findings.map((f) => ({ ...f, severity: 'violation' })),
			notChecked: nc
		});
		expect(parsed.violations[0].value).toBe('');
		expect('value' in parsed.violations[1]).toBe(false);
	});
});

describe('finding id in the exports', () => {
	it('is part of the JSON violations', () => {
		expect(JSON.parse(reportToJson(input())).violations[0].id).toBe('abcdefghijklmnop');
	});

	it('is the last column of the Markdown tables, in every view', () => {
		for (const view of ['identity', 'rule', 'dimension', 'none'] as const) {
			const md = reportToMarkdown(input({ view }));
			expect(md).toContain('| Id |');
			expect(md).toContain('| abcdefghijklmnop |');
		}
	});
});

describe('reportToMarkdown', () => {
	const rows = [
		finding({ individualIri: 'http://ns#a', individualLabel: 'Anna', ruleId: 'R-1', value: 'A-77' }),
		finding({ individualIri: 'http://ns#b', individualLabel: 'Bob', ruleId: 'R-1', value: '' }),
		finding({ individualIri: 'http://ns#b', individualLabel: 'Bob', ruleId: 'R-2', constraint: 'minCount', qualityDimension: 'Completeness' })
	];

	it('has a title and a meta block with run time, version, counts and filter', () => {
		const md = reportToMarkdown(input({ findings: rows, hiddenNamespaces: ['http://other'] }));
		expect(md).toMatch(/^# Validation report/);
		expect(md).toContain('2026-11-13T09:30:00.000Z');
		expect(md).toContain('1.4.0');
		expect(md).toContain('3 findings in 2 identities');
		expect(md).toContain('http://other');
	});

	it('follows the identity view: a section per identity, most findings first', () => {
		const md = reportToMarkdown(input({ findings: rows, view: 'identity' }));
		expect(md.indexOf('### Bob')).toBeGreaterThan(-1);
		expect(md.indexOf('### Bob')).toBeLessThan(md.indexOf('### Anna'));
		expect(md).toContain('2 findings');
	});

	it('follows the rule view', () => {
		const md = reportToMarkdown(input({ findings: rows, view: 'rule' }));
		expect(md).toContain('### R-1 (2)');
		expect(md).toContain('### R-2 (1)');
	});

	it('follows the dimension view', () => {
		const md = reportToMarkdown(input({ findings: rows, view: 'dimension' }));
		expect(md.indexOf('### Completeness (1)')).toBeLessThan(md.indexOf('### Format (2)'));
	});

	it('follows the flat view with one table', () => {
		const md = reportToMarkdown(input({ findings: rows, view: 'none' }));
		expect(md).not.toContain('### ');
		expect(md.match(/^\| Anna /gm)).toHaveLength(1);
	});

	it('quotes literal values so empty and blank ones are visible', () => {
		const md = reportToMarkdown(input({ findings: [finding({ value: '' }), finding({ value: '  ', ruleId: 'R-2' })], view: 'none' }));
		expect(md).toContain('""');
		expect(md).toContain('"  "');
	});

	it('escapes pipes and newlines in cells and writes no raw HTML', () => {
		const md = reportToMarkdown(input({ findings: [finding({ message: 'a | b\nc <script>', value: 'x|y' })], view: 'none' }));
		const row = md.split('\n').find((l) => l.startsWith('| Anna'))!;
		expect(row).toContain('a \\| b c');
		expect(row).toContain('x\\|y');
		expect(row).not.toContain('<script>');
	});

	it('lists notChecked even when there are no findings', () => {
		const md = reportToMarkdown(
			input({ findings: [], notChecked: [{ shapeIri: 'http://ns#S2', ruleId: 'R-9', construct: 'sh:in', reason: 'not supported' }] })
		);
		expect(md).toContain('R-9');
		expect(md).toContain('not supported');
		expect(md).toContain('0 findings in 0 identities');
	});
});

describe('the 22 ITAM findings', () => {
	it('give 22 rows, 22 entries and 22 table lines', () => {
		expect(parseCsv(reportToCsv(input({ findings: itam })))).toHaveLength(23);
		expect(JSON.parse(reportToJson(input({ findings: itam }))).violations).toHaveLength(22);
		const md = reportToMarkdown(input({ findings: itam, view: 'none' }));
		expect(md.split('\n').filter((l) => /^\| R\d\d /.test(l))).toHaveLength(22);
	});
});

describe('exportFilename', () => {
	it('follows validation-report-<date>.<ext>', () => {
		expect(exportFilename('csv', runAt)).toBe('validation-report-2026-11-13.csv');
		expect(exportFilename('json', runAt)).toBe('validation-report-2026-11-13.json');
		expect(exportFilename('md', runAt)).toBe('validation-report-2026-11-13.md');
	});
});

describe('exports with issues (STORY-387)', () => {
	const issues = {
		abcdefghijklmnop: { findingId: 'abcdefghijklmnop', issueId: 'abcdefghijklmnop', status: 'in-progress' as const, assignee: 'alice', externalUrl: 'https://sn.example/?n=INC1', isNew: true }
	};

	it('CSV adds status, assignee, issue id and external URL', () => {
		const rows = parseCsv(reportToCsv(input({ issues })));
		expect(rows[1].slice(-4)).toEqual(['in-progress', 'alice', 'abcdefghijklmnop', 'https://sn.example/?n=INC1']);
	});

	it('JSON puts the issue next to its finding and leaves untracked findings without one', () => {
		const out = JSON.parse(reportToJson(input({ issues, findings: [finding(), finding({ id: 'zzzzzzzzzzzzzzzz' })] })));
		expect(out.violations[0].issue).toEqual(issues.abcdefghijklmnop);
		expect(out.violations[1].issue).toBeUndefined();
	});

	it('Markdown adds a Status and Assignee column', () => {
		const md = reportToMarkdown(input({ issues }));
		expect(md).toContain('| Status | Assignee |');
		expect(md).toContain('in-progress');
		expect(md).toContain('alice');
	});

	it('exports without issues keep empty issue cells', () => {
		expect(reportToMarkdown(input())).toContain('| Status | Assignee |');
	});
});

describe('severity in the exports (ontologist STORY-496)', () => {
	const findings = [finding(), finding({ id: 'bbbbbbbbbbbbbbbb', individualIri: 'http://ns#b', severity: 'warning' }), finding({ id: 'cccccccccccccccc', individualIri: 'http://ns#c', severity: 'info' })];

	it('CSV has a severity column that says violation when the field is absent', () => {
		const rows = parseCsv(reportToCsv(input({ findings })));
		const col = rows[0].indexOf('severity');
		expect(col).toBeGreaterThan(0);
		expect(rows.slice(1).map((r) => r[col])).toEqual(['violation', 'warning', 'info']);
	});

	it('JSON carries severity on each finding and counts per level', () => {
		const parsed = JSON.parse(reportToJson(input({ findings })));
		expect(parsed.violations.map((v: { severity: string }) => v.severity)).toEqual(['violation', 'warning', 'info']);
		expect(parsed.counts.bySeverity).toEqual({ violation: 1, warning: 1, info: 1 });
	});

	it('Markdown has a severity column and a summary line', () => {
		const md = reportToMarkdown(input({ findings, view: 'none' }));
		expect(md).toContain('| Severity |');
		expect(md).toContain('- Severity: 1 violation, 1 warning, 1 info');
	});
});
