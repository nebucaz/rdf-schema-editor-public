import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Shared with the Go suite (nested_test.go, TestNested_Golden): the qualified count rule of the SHACL book, restated here.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/nested-constraints.json', import.meta.url)), 'utf8')
) as { cases: { name: string; Min: number | null; Max: number | null; total: number; conformingValues: string[]; findings: number }[] };

/** How many of the two count constraints fail for `conforming` values that match the qualified shape. */
function failingCounts(conforming: number, min: number | null, max: number | null): number {
	return (min !== null && conforming < min ? 1 : 0) + (max !== null && conforming > max ? 1 : 0);
}

describe('nested constraint golden vectors shared with the Go backend', () => {
	it('has vectors', () => expect(golden.cases.length).toBeGreaterThan(4));
	for (const c of golden.cases) {
		it(c.name, () => {
			expect(c.conformingValues.length).toBeLessThanOrEqual(c.total);
			expect(failingCounts(c.conformingValues.length, c.Min, c.Max)).toBe(c.findings);
		});
	}
});
