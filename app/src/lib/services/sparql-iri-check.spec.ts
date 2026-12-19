import { describe, it, expect } from 'vitest';
import { extractAbsoluteIris, findUnknownIris } from './sparql-iri-check';

describe('extractAbsoluteIris', () => {
	it('extracts every bracketed IRI from a multi-line query with PREFIX/SELECT/WHERE/FILTER clauses', () => {
		const sparql = `
			PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
			SELECT ?s WHERE {
				?s a <http://example.org/ns#Person> .
				?s rdfs:label ?label .
				FILTER(?s = <http://example.org/ns#alice>)
			}
		`;
		expect(extractAbsoluteIris(sparql)).toEqual([
			'http://www.w3.org/2000/01/rdf-schema#',
			'http://example.org/ns#Person',
			'http://example.org/ns#alice'
		]);
	});

	it('ignores prefixed names entirely', () => {
		const sparql = '?s rdfs:label ?label . ?s a owl:Class .';
		expect(extractAbsoluteIris(sparql)).toEqual([]);
	});

	it('deduplicates repeats, keeping first-appearance order', () => {
		const sparql = '<http://example.org/a> <http://example.org/b> <http://example.org/a>';
		expect(extractAbsoluteIris(sparql)).toEqual(['http://example.org/a', 'http://example.org/b']);
	});

	it('returns [] for an empty sparqlText without throwing', () => {
		expect(extractAbsoluteIris('')).toEqual([]);
	});

	it('does not hang on a long run of unmatched "<" characters (regex bound sanity check)', () => {
		const pathological = '<'.repeat(200_000);
		const start = Date.now();
		expect(extractAbsoluteIris(pathological)).toEqual([]);
		expect(Date.now() - start).toBeLessThan(1_000);
	});
});

describe('findUnknownIris', () => {
	it('returns only the IRIs absent from the known set, in first-appearance order', () => {
		const sparql = '<http://example.org/known> <http://example.org/unknown1> <http://example.org/unknown2>';
		const known = ['http://example.org/known'];
		expect(findUnknownIris(sparql, known)).toEqual(['http://example.org/unknown1', 'http://example.org/unknown2']);
	});

	it('returns [] when every IRI in the query is known', () => {
		const sparql = '<http://example.org/a> <http://example.org/b>';
		const known = ['http://example.org/a', 'http://example.org/b'];
		expect(findUnknownIris(sparql, known)).toEqual([]);
	});

	it('returns [] for an empty sparqlText', () => {
		expect(findUnknownIris('', ['http://example.org/a'])).toEqual([]);
	});

	it('flags everything found when knownIris is empty', () => {
		const sparql = '<http://example.org/a>';
		expect(findUnknownIris(sparql, [])).toEqual(['http://example.org/a']);
	});
});
