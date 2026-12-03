import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validLanguageRange, compareLiterals, nodeKindAllows, patternDialectWarning, patternMatches, termsEqual, type FacetTerm, type NodeKindName } from './shape-facets';

// Shared with the Go suite (backend/internal/validation, facets_in_test.go): both sides agree on RDF term equality.
const golden = JSON.parse(
	readFileSync(fileURLToPath(new URL('../../../../backend/testdata/golden/facets.json', import.meta.url)), 'utf8')
) as {
	in: { name: string; allowed: FacetTerm[]; value: FacetTerm; listed: boolean }[];
	pattern: { name: string; pattern: string; flags: string; value: string; matches: boolean }[];
	patternDialect: { name: string; pattern: string; goCompiles: boolean }[];
	compare: { name: string; a: { Value: string; Datatype: string }; b: { Value: string; Datatype: string }; order: -1 | 0 | 1 | null }[];
	languageTag: { name: string; tag: string; valid: boolean }[];
	nodeKind: { name: string; kind: NodeKindName; value: 'iri' | 'literal' | 'blank'; accepted: boolean }[];
};

describe('facet golden vectors shared with the Go backend', () => {
	describe('sh:in term equality', () => {
		it('has vectors', () => expect(golden.in.length).toBeGreaterThanOrEqual(8));
		for (const v of golden.in) {
			it(v.name, () => expect(v.allowed.some((a) => termsEqual(a, v.value))).toBe(v.listed));
		}
	});

	describe('sh:nodeKind', () => {
		it('has vectors', () => expect(golden.nodeKind.length).toBe(18));
		for (const v of golden.nodeKind) {
			it(v.name, () => expect(nodeKindAllows(v.kind, v.value)).toBe(v.accepted));
		}
	});

	describe('sh:pattern', () => {
		it('has vectors', () => expect(golden.pattern.length).toBeGreaterThanOrEqual(10));
		for (const v of golden.pattern) {
			it(v.name, () => expect(patternMatches(v.pattern, v.flags, v.value)).toBe(v.matches));
		}
		for (const v of golden.patternDialect) {
			it(`dialect: ${v.name}`, () => expect(patternDialectWarning(v.pattern) === null).toBe(v.goCompiles));
		}
	});

	describe('typed comparison for sh:min/maxInclusive/Exclusive', () => {
		it('has vectors', () => expect(golden.compare.length).toBeGreaterThanOrEqual(10));
		for (const v of golden.compare) {
			it(v.name, () =>
				expect(compareLiterals({ value: v.a.Value, datatype: v.a.Datatype }, { value: v.b.Value, datatype: v.b.Datatype })).toBe(v.order));
		}
	});

	describe('language tags for sh:languageIn', () => {
		it('has vectors', () => expect(golden.languageTag.length).toBeGreaterThanOrEqual(8));
		for (const v of golden.languageTag) {
			it(v.name, () => expect(validLanguageRange(v.tag)).toBe(v.valid));
		}
	});
});
