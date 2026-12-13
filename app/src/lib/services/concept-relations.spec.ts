import { describe, expect, it } from 'vitest';
import { composeMappingTarget, conceptNamespaceBaseIri, relationsOf, validateRelation } from './concept-relations';
import type { Concept } from './skos-concept';

const concept = (id: string, over: Partial<Concept> = {}): Concept => ({
	iri: `urn:c:${id}`,
	prefLabels: [{ text: id, lang: 'en' }],
	altLabels: [], hiddenLabels: [], definitions: [{ text: 'd', lang: '' }], scopeNotes: [], disambiguation: '',
	schemeIri: 'urn:scheme:a', topConcept: false, status: 'active', source: '', authority: '',
	replacedBy: '', deprecationReason: '', created: '', modified: '', deprecatedOn: '',
	broader: [], related: [], mappings: [],
	...over
});
const all = [concept('Bank'), concept('Lender'), concept('River', { schemeIri: 'urn:scheme:b' })];

describe('validateRelation (STORY-329)', () => {
	it('refuses a mapping to a concept of the same scheme', () => {
		expect(validateRelation(all, 'urn:c:Bank', 'exactMatch', 'urn:c:Lender')).toMatch(/same scheme/i);
	});

	it('accepts a mapping to a concept of another scheme or to an outside IRI', () => {
		expect(validateRelation(all, 'urn:c:Bank', 'closeMatch', 'urn:c:River')).toBeNull();
		expect(validateRelation(all, 'urn:c:Bank', 'broadMatch', 'http://xmlns.com/foaf/0.1/Agent')).toBeNull();
	});

	it('refuses a target that is not an IRI or is the concept itself', () => {
		expect(validateRelation(all, 'urn:c:Bank', 'exactMatch', 'not an iri')).toMatch(/IRI/);
		expect(validateRelation(all, 'urn:c:Bank', 'exactMatch', 'urn:c:Bank')).toMatch(/itself/i);
		expect(validateRelation(all, 'urn:c:Bank', 'related', 'urn:c:Bank')).toMatch(/itself/i);
	});

	it('only relates a concept to a concept of the vocabulary', () => {
		expect(validateRelation(all, 'urn:c:Bank', 'related', 'urn:c:Lender')).toBeNull();
		expect(validateRelation(all, 'urn:c:Bank', 'related', 'http://elsewhere/x')).toMatch(/vocabulary/i);
	});

	it('refuses a duplicate relation', () => {
		const withRel = [concept('Bank', { related: ['urn:c:Lender'] }), concept('Lender')];
		expect(validateRelation(withRel, 'urn:c:Bank', 'related', 'urn:c:Lender')).toMatch(/already/i);
		expect(validateRelation(withRel, 'urn:c:Lender', 'related', 'urn:c:Bank')).toMatch(/already/i);
	});

	it('accepts a related target found only in a non-active, cross-namespace concept set (STORY-637)', () => {
		const domainConcept = concept('Domain', { iri: 'http://domain.example/vocab#Domain' });
		const coreConcept = concept('Core', { iri: 'http://core.example/vocab#Core' });
		// A merged, cross-namespace set, as the picker now loads — not just the active namespace's own concepts.
		expect(validateRelation([domainConcept, coreConcept], domainConcept.iri, 'related', coreConcept.iri)).toBeNull();
	});

	it('mapping-kind validation is unaffected by a cross-namespace target (regression)', () => {
		const domainConcept = concept('Domain', { iri: 'http://domain.example/vocab#Domain', schemeIri: 'urn:scheme:domain' });
		const coreConcept = concept('Core', { iri: 'http://core.example/vocab#Core', schemeIri: 'urn:scheme:core' });
		expect(validateRelation([domainConcept, coreConcept], domainConcept.iri, 'exactMatch', coreConcept.iri)).toBeNull();
	});
});

describe('conceptNamespaceBaseIri (STORY-637)', () => {
	const namespaces = [{ baseIri: 'http://core.example/vocab' }, { baseIri: 'http://domain.example/vocab' }];

	it('finds the vocab namespace that owns a concept IRI by its longest matching base IRI', () => {
		expect(conceptNamespaceBaseIri('http://domain.example/vocab#Thing', namespaces)).toBe('http://domain.example/vocab');
	});

	it('returns null for an IRI no given namespace owns', () => {
		expect(conceptNamespaceBaseIri('http://elsewhere.example/Thing', namespaces)).toBeNull();
	});
});

describe('relationsOf', () => {
	it('lists related concepts from both directions and the concept\'s own mappings', () => {
		const concepts = [
			concept('Bank', { related: ['urn:c:Lender'], mappings: [{ kind: 'exactMatch', target: 'http://x/Bank' }] }),
			concept('Lender'),
			concept('Shore', { related: ['urn:c:Bank'] })
		];
		const r = relationsOf(concepts[0], concepts);
		expect(r.related.sort()).toEqual(['urn:c:Lender', 'urn:c:Shore']);
		expect(r.mappings).toEqual([{ kind: 'exactMatch', target: 'http://x/Bank' }]);
	});
});

describe('composeMappingTarget', () => {
	it('joins a registered vocabulary and a local name, or keeps a full IRI', () => {
		expect(composeMappingTarget('http://xmlns.com/foaf/0.1/', 'Agent')).toBe('http://xmlns.com/foaf/0.1/Agent');
		expect(composeMappingTarget('http://schema.org/', 'Person')).toBe('http://schema.org/Person');
		expect(composeMappingTarget('http://example.org/vocab#', 'Thing')).toBe('http://example.org/vocab#Thing');
		expect(composeMappingTarget('', 'http://other/Thing')).toBe('http://other/Thing');
		expect(composeMappingTarget('http://schema.org/', 'http://other/Thing')).toBe('http://other/Thing');
	});
});
