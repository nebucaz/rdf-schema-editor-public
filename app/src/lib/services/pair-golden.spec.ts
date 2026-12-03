import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compareLiterals } from './shape-facets';

// Shared with the Go suite (pairs_test.go, TestPairs_OrderGolden): sh:lessThan orders literals the same way on both sides.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/pair-constraints.json', import.meta.url)), 'utf8')
) as { order: { name: string; a: { Value: string; Datatype: string }; b: { Value: string; Datatype: string }; order: number | null }[]; cases: unknown[] };

describe('pair constraint golden vectors shared with the Go backend', () => {
	it('has vectors', () => {
		expect(golden.order.length).toBeGreaterThan(3);
		expect(golden.cases.length).toBeGreaterThan(3);
	});
	for (const v of golden.order) {
		it(v.name, () => expect(compareLiterals({ value: v.a.Value, datatype: v.a.Datatype }, { value: v.b.Value, datatype: v.b.Datatype })).toBe(v.order));
	}
});
