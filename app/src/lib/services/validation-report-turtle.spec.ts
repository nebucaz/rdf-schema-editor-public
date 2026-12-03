import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Parser, type Quad } from 'n3';
import { exportFilename, reportToTurtle, type ReportExportInput } from './validation-report-export';

// Shared with the Go suite (validation.ConstraintComponentIri, component_test.go): the fixture holds the exact Turtle.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/validation-report-turtle.json', import.meta.url)), 'utf8')
) as { export: { runAt: string; appVersion: string; findings: ReportExportInput['findings']; notChecked: ReportExportInput['notChecked']; expectedTurtle: string } };

const SH = 'http://www.w3.org/ns/shacl#';
const input = (over: Partial<ReportExportInput> = {}): ReportExportInput => ({
	findings: golden.export.findings,
	notChecked: golden.export.notChecked,
	view: 'none',
	runAt: new Date(golden.export.runAt),
	appVersion: golden.export.appVersion,
	hiddenNamespaces: [],
	...over
});
const parse = (ttl: string): Quad[] => new Parser().parse(ttl);

describe('reportToTurtle (ontologist STORY-509)', () => {
	it('matches the golden Turtle shared with the Go suite', () => {
		expect(reportToTurtle(input())).toBe(golden.export.expectedTurtle);
	});

	it('is deterministic whatever the input order', () => {
		expect(reportToTurtle(input({ findings: [...golden.export.findings].reverse() }))).toBe(reportToTurtle(input()));
	});

	it('parses with n3 into one report with one result per finding', () => {
		const quads = parse(reportToTurtle(input()));
		const type = (t: string) => quads.filter((q) => q.predicate.value.endsWith('#type') && q.object.value === SH + t);
		expect(type('ValidationReport')).toHaveLength(1);
		expect(type('ValidationResult')).toHaveLength(3);
		expect(quads.filter((q) => q.predicate.value === SH + 'result')).toHaveLength(3);
		expect(quads.find((q) => q.predicate.value === SH + 'conforms')?.object.value).toBe('false');
	});

	it('writes the component, shape, path, value and message of each result', () => {
		const quads = parse(reportToTurtle(input()));
		const objects = (p: string) => quads.filter((q) => q.predicate.value === SH + p).map((q) => q.object.value);
		expect(objects('sourceConstraintComponent').sort()).toEqual([SH + 'ClassConstraintComponent', SH + 'MaxLengthConstraintComponent', SH + 'MinCountConstraintComponent']);
		expect(objects('value')).toContain('Alice the "Great"');
		expect(objects('resultMessage')).toContain('too "long"\nline two');
		expect(objects('sourceShape')).toContain('http://example.org/shapes#PersonShape');
	});

	it('maps severity to sh:Violation, sh:Warning and sh:Info', () => {
		const quads = parse(reportToTurtle(input()));
		expect(quads.filter((q) => q.predicate.value === SH + 'resultSeverity').map((q) => q.object.value).sort()).toEqual([SH + 'Info', SH + 'Violation', SH + 'Warning']);
	});

	it('exports notChecked entries as comments, never as results', () => {
		const ttl = reportToTurtle(input());
		expect(ttl).toContain('# Not checked');
		expect(ttl).toContain('sh:equals');
		expect(parse(ttl).filter((q) => q.predicate.value === SH + 'result')).toHaveLength(3);
		expect(ttl.split('\n').filter((l) => l.includes('sh:equals')).every((l) => l.startsWith('#'))).toBe(true);
	});

	it('conforms when there are no findings, and keeps a hostile notChecked text inside the comment', () => {
		const ttl = reportToTurtle(input({ findings: [], notChecked: [{ shapeIri: 's', ruleId: 'r', construct: 'x\n_:evil a sh:ValidationResult .', reason: 'y' }] }));
		const quads = parse(ttl);
		expect(quads.find((q) => q.predicate.value === SH + 'conforms')?.object.value).toBe('true');
		expect(quads.filter((q) => q.object.value === SH + 'ValidationResult')).toHaveLength(0);
	});

	it('falls back to a literal for a focus node that is not a safe IRI and parses', () => {
		const f = { ...golden.export.findings[0], individualIri: 'not an iri>' };
		expect(() => parse(reportToTurtle(input({ findings: [f] })))).not.toThrow();
	});

	it('names the file .ttl', () => {
		expect(exportFilename('ttl', new Date('2026-11-13T00:00:00Z'))).toBe('validation-report-2026-11-13.ttl');
	});
});
