import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSeverity, severityLevel } from './validation-report-model';

// Shared with the Go suite (backend/internal/validation, ParseSeverity): the fixture keeps both parsers in agreement.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/severity.json', import.meta.url)), 'utf8')
) as { vectors: { name: string; iri: string; severity: string; known: boolean }[] };

describe('severity golden vectors shared with the Go backend', () => {
	it('has vectors', () => expect(golden.vectors.length).toBeGreaterThanOrEqual(5));
	for (const v of golden.vectors) {
		it(v.name, () => expect(parseSeverity(v.iri)).toEqual({ severity: v.severity, known: v.known }));
	}
});

describe('severityLevel', () => {
	it('reads a missing or unknown severity as violation', () => {
		expect(severityLevel({})).toBe('violation');
		expect(severityLevel({ severity: 'critical' })).toBe('violation');
		expect(severityLevel({ severity: 'warning' })).toBe('warning');
		expect(severityLevel({ severity: 'info' })).toBe('info');
	});
});
