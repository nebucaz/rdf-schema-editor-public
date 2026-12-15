import { describe, expect, it } from 'vitest';
import { planMoveConcept, type IncomingReference, type MoveInput } from './concept-move';
import type { Concept } from './skos-concept';
import { namespaceGraphs } from '#lib/config.js';
import { CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI, SKOS } from '#lib/utils/iri.js';

const CORE = 'http://example.org/core';
const OTHER = 'http://example.org/other';
const VOCAB = namespaceGraphs(CORE, { vocab: true }).vocab!;
const iri = (id: string) => `${VOCAB}#${id}`;

const c = (id: string, over: Partial<Concept> = {}): Concept => ({
	iri: iri(id), prefLabels: [{ text: id, lang: 'en' }], altLabels: [], hiddenLabels: [], definitions: [], scopeNotes: [], disambiguation: '',
	schemeIri: iri('Scheme'), topConcept: false, status: 'active', source: '', authority: '', replacedBy: '', deprecationReason: '', created: '',
	modified: '', deprecatedOn: '', ...over
});

const move = (concepts: Concept[], over: Partial<MoveInput> = {}) =>
	planMoveConcept({
		concepts,
		classes: [],
		conceptPropertyIris: [],
		collections: [],
		concept: iri('M'),
		currentNamespaceBaseIri: CORE,
		targetNamespaceBaseIri: OTHER,
		vocabularyNamespaces: [CORE, OTHER],
		incomingReferences: [],
		...over
	});

describe('planMoveConcept (STORY-652)', () => {
	it('refuses a move to a non-vocabulary namespace, to the concept\'s own namespace, or a nonexistent concept', () => {
		expect(move([c('M')], { vocabularyNamespaces: [CORE] }).error).toMatch(/vocabulary namespace/);
		expect(move([c('M')], { targetNamespaceBaseIri: CORE }).error).toMatch(/already/);
		expect(move([], {}).error).toMatch(/not found/);
	});

	it('every rewrite list is empty for each refused move', () => {
		const plan = move([c('M')], { targetNamespaceBaseIri: CORE });
		expect(plan).toMatchObject({
			newIri: '',
			classLinks: [], individualValues: [], incomingBroader: [], incomingRelated: [],
			incomingMappings: [], collections: [], warnings: [], moves: []
		});
	});

	it('produces a valid, non-error plan with empty rewrite lists for a concept with no incoming references', () => {
		const plan = move([c('M')]);
		expect(plan.error).toBeNull();
		expect(plan.newIri).toBeTruthy();
		expect(plan.newIri.startsWith(namespaceGraphs(OTHER, { vocab: true }).vocab!)).toBe(true);
		expect(plan).toMatchObject({
			classLinks: [], individualValues: [], incomingBroader: [], incomingRelated: [],
			incomingMappings: [], collections: [], warnings: [], moves: []
		});
	});

	it('classifies a class link (rse:definedByConcept) and labels it', () => {
		const ref: IncomingReference = { subjectIri: 'http://e#K', predicateIri: CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI };
		const plan = move([c('M')], { classes: [{ iri: 'http://e#K', label: 'K' }], incomingReferences: [ref] });
		expect(plan.classLinks).toEqual([{ classIri: 'http://e#K', label: 'K' }]);
		expect(plan.moves.some((m) => m.includes('K'))).toBe(true);
	});

	it('classifies a concept-valued property value on an individual', () => {
		const prop = 'http://e#hasTag';
		const ref: IncomingReference = { subjectIri: 'http://e#ind1', predicateIri: prop };
		const plan = move([c('M')], { conceptPropertyIris: [prop], incomingReferences: [ref] });
		expect(plan.individualValues).toEqual([{ individualIri: 'http://e#ind1', predicateIri: prop }]);
	});

	it('classifies an incoming skos:broader (a narrower concept pointing at the moved one)', () => {
		const ref: IncomingReference = { subjectIri: iri('Child'), predicateIri: SKOS.broader };
		const plan = move([c('M'), c('Child')], { incomingReferences: [ref] });
		expect(plan.incomingBroader).toEqual([iri('Child')]);
	});

	it('classifies an incoming skos:related', () => {
		const ref: IncomingReference = { subjectIri: iri('R'), predicateIri: SKOS.related };
		const plan = move([c('M'), c('R')], { incomingReferences: [ref] });
		expect(plan.incomingRelated).toEqual([iri('R')]);
	});

	it('classifies an incoming mapping', () => {
		const ref: IncomingReference = { subjectIri: iri('X'), predicateIri: SKOS.closeMatch };
		const plan = move([c('M'), c('X')], { incomingReferences: [ref] });
		expect(plan.incomingMappings).toEqual([{ concept: iri('X'), kind: 'closeMatch' }]);
	});

	it('classifies collection membership (ordered and unordered) via the collections input, not the generic sweep', () => {
		const plan = move([c('M')], {
			collections: [
				{ iri: iri('Col'), prefLabels: [{ text: 'Col', lang: '' }], ordered: false, members: [iri('M')] },
				{ iri: iri('Ord'), prefLabels: [{ text: 'Ord', lang: '' }], ordered: true, members: [iri('X'), iri('M')] }
			]
		});
		expect(plan.collections).toEqual([
			{ iri: iri('Col'), ordered: false, members: [plan.newIri] },
			{ iri: iri('Ord'), ordered: true, members: [iri('X'), plan.newIri] }
		]);
	});

	it('ignores a direct incoming skos:member triple from the generic sweep (handled via collections only)', () => {
		const ref: IncomingReference = { subjectIri: iri('Col'), predicateIri: SKOS.member };
		const plan = move([c('M')], { incomingReferences: [ref] });
		expect(plan.warnings).toEqual([]);
		expect(plan.classLinks).toEqual([]);
	});

	it('flags an unrecognized incoming predicate as a warning, never silently dropped or misclassified', () => {
		const ref: IncomingReference = { subjectIri: 'http://e#thing', predicateIri: 'http://e#mystery' };
		const plan = move([c('M')], { incomingReferences: [ref] });
		expect(plan.warnings).toHaveLength(1);
		expect(plan.warnings[0]).toMatch(/thing/);
		expect(plan.classLinks).toEqual([]);
		expect(plan.individualValues).toEqual([]);
		expect(plan.incomingBroader).toEqual([]);
		expect(plan.incomingRelated).toEqual([]);
		expect(plan.incomingMappings).toEqual([]);
	});
});
