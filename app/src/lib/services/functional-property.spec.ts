import { describe, expect, it } from 'vitest';
import { isFunctionalIn, withFunctional } from './functional-property';
import type { FetchedSchema } from './sparql-connector';

const prop = (iri: string, functional?: boolean) => ({
	iri, label: iri, domain: 'urn:c', range: 'urn:r', namespaceBaseIri: 'urn:ns', required: false, repeatable: true,
	...(functional ? { functional } : {})
});
const schema = (): FetchedSchema => ({
	classes: [], datatypeProperties: [prop('urn:a', true), prop('urn:b')],
	objectProperties: [{ ...prop('urn:o'), relationKind: 'specific' as const }],
	subClassOf: [], individuals: [], individualClassRelations: [], individualIndividualRelations: []
});

describe('functional-property', () => {
	it('reads the flag from attributes and relations, false when absent or unknown', () => {
		expect(isFunctionalIn(schema(), 'urn:a')).toBe(true);
		expect(isFunctionalIn(schema(), 'urn:b')).toBe(false);
		expect(isFunctionalIn(schema(), 'urn:o')).toBe(false);
		expect(isFunctionalIn(schema(), 'urn:missing')).toBe(false);
		expect(isFunctionalIn(null, 'urn:a')).toBe(false);
	});

	it('sets and clears the flag on the matching property only, without mutating the input', () => {
		const original = schema();
		const set = withFunctional(original, 'urn:o', true);
		expect(isFunctionalIn(set, 'urn:o')).toBe(true);
		expect(isFunctionalIn(set, 'urn:a')).toBe(true);
		expect(isFunctionalIn(original, 'urn:o')).toBe(false);
		const cleared = withFunctional(set, 'urn:a', false);
		expect(isFunctionalIn(cleared, 'urn:a')).toBe(false);
		expect('functional' in cleared.datatypeProperties[0]).toBe(false);
	});
});
