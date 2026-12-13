import { describe, expect, it } from 'vitest';
import { iriForSchemeId, resolveScheme, schemeIdForIri } from './scheme-id';

const CORE = 'http://example.org/core';
const GOV = 'http://example.org/gov';

describe('schemeIdForIri / iriForSchemeId (STORY-636: multiple vocab namespaces)', () => {
	it('uses the local name for a scheme in the only known namespace', () => {
		expect(schemeIdForIri(`${CORE}#Workforce`, [CORE])).toBe('Workforce');
		expect(iriForSchemeId('Workforce', [CORE])).toEqual([`${CORE}#Workforce`]);
	});

	it('falls back to ~ + base64url for any other IRI and round-trips', () => {
		const iri = 'http://other.example/schemes/a b'.replace(' ', '%20');
		const id = schemeIdForIri(iri, [CORE]);
		expect(id.startsWith('~')).toBe(true);
		expect(iriForSchemeId(id, [CORE])).toEqual([iri]);
	});

	it('rejects ids that are not well formed', () => {
		expect(iriForSchemeId('', [CORE])).toEqual([]);
		expect(iriForSchemeId('a b', [CORE])).toEqual([]);
		expect(iriForSchemeId('~!!!', [CORE])).toEqual([]);
		expect(iriForSchemeId(`~${btoa('javascript:alert(1)')}`, [CORE])).toEqual([]);
	});

	it('shortens a scheme belonging to a non-first vocab namespace too', () => {
		expect(schemeIdForIri(`${GOV}#Sales`, [CORE, GOV])).toBe('Sales');
	});

	it('produces distinct ids when two namespaces own a same-named scheme: only the earlier one keeps the bare name', () => {
		const known = [`${CORE}#Workforce`, `${GOV}#Workforce`];
		expect(schemeIdForIri(`${CORE}#Workforce`, [CORE, GOV], known)).toBe('Workforce');
		const govId = schemeIdForIri(`${GOV}#Workforce`, [CORE, GOV], known);
		expect(govId.startsWith('~')).toBe(true);
		expect(govId).not.toBe('Workforce');
	});

	it('decoding a bare id offers one candidate per known namespace, in order', () => {
		expect(iriForSchemeId('Sales', [CORE, GOV])).toEqual([`${CORE}#Sales`, `${GOV}#Sales`]);
	});
});

describe('resolveScheme (multiple vocab namespaces, STORY-636)', () => {
	it('finds a scheme by either kind of id and only among the fetched ones', () => {
		const schemes = [{ iri: `${CORE}#Workforce` }, { iri: 'http://other.example/s' }];
		expect(resolveScheme(schemes, 'Workforce', [CORE])).toBe(schemes[0]);
		expect(resolveScheme(schemes, schemeIdForIri('http://other.example/s', [CORE]), [CORE])).toBe(schemes[1]);
		expect(resolveScheme(schemes, 'Missing', [CORE])).toBeNull();
		expect(resolveScheme(schemes, 'no good!', [CORE])).toBeNull();
	});

	it('resolves a bare id belonging to the second of several known namespaces, with no ?ns= needed', () => {
		const schemes = [{ iri: `${GOV}#Sales` }];
		expect(resolveScheme(schemes, 'Sales', [CORE, GOV])).toBe(schemes[0]);
	});

	it('a single-namespace repository resolves exactly as it did before this story', () => {
		const schemes = [{ iri: `${CORE}#Workforce` }];
		expect(resolveScheme(schemes, 'Workforce', [CORE])).toBe(schemes[0]);
	});
});
