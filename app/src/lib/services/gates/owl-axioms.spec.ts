import { describe, expect, it } from 'vitest';
import type { FetchedSchema } from '../sparql-connector';
import { gateFindingLink } from './links';
import { GATES, requiredSchemaVariant, runGates } from './index';
import { OWL_AXIOM_GATES, functionalMaxCountMismatchGate, individualInDisjointClassesGate } from './owl-axioms';

const NS = 'http://e';
const iri = (n: string) => `${NS}#${n}`;
const cls = (name: string) => ({ iri: iri(name), label: name, comment: 'c', namespaceBaseIri: NS });
const individual = (name: string, classIri: string) => ({
	iri: iri(name), label: name, classIri: iri(classIri), namespaceBaseIri: NS, syncSource: null, syncStatus: null
});
const prop = (name: string, extra: Record<string, unknown> = {}) => ({
	iri: iri(name), label: name, domain: iri('A'), range: 'http://www.w3.org/2001/XMLSchema#string', namespaceBaseIri: NS,
	required: false, repeatable: true, ...extra
});
const base = (over: Partial<FetchedSchema>): FetchedSchema => ({
	classes: [], datatypeProperties: [], objectProperties: [], subClassOf: [], individuals: [],
	individualClassRelations: [], individualIndividualRelations: [], ...over
});

describe('individualInDisjointClassesGate', () => {
	const disjoint = [{ a: iri('Cat'), b: iri('Dog'), namespaceBaseIri: NS }];

	it('flags an individual typed with two classes declared disjoint, once, whichever side declares it', () => {
		const s = base({
			classes: [cls('Cat'), cls('Dog')],
			disjointWith: disjoint,
			individuals: [individual('rex', 'Dog'), individual('rex', 'Cat'), individual('tom', 'Cat')]
		});
		const findings = individualInDisjointClassesGate.run(s, {});
		expect(findings).toHaveLength(1);
		expect(findings[0]).toMatchObject({ gateId: 'individual-in-disjoint-classes', elementIri: iri('rex'), severity: 'warning' });
		expect(findings[0].message).toContain('Cat');
		expect(findings[0].message).toContain('Dog');
	});

	it('goes by the asserted types only: a subclass of a disjoint class is not followed', () => {
		const s = base({
			classes: [cls('Cat'), cls('Dog'), cls('Lion')],
			subClassOf: [{ sub: iri('Lion'), super: iri('Cat'), namespaceBaseIri: NS }],
			disjointWith: disjoint,
			individuals: [individual('leo', 'Lion'), individual('leo', 'Dog')]
		});
		expect(individualInDisjointClassesGate.run(s, {})).toEqual([]);
	});

	it('is quiet without the axiom, and without loaded individuals', () => {
		expect(individualInDisjointClassesGate.run(base({ classes: [cls('Cat')], individuals: [individual('x', 'Cat'), individual('x', 'Dog')] }), {})).toEqual([]);
		expect(individualInDisjointClassesGate.run(base({ disjointWith: disjoint }), {})).toEqual([]);
	});
});

describe('functionalMaxCountMismatchGate', () => {
	it('warns when a functional property allows more than one value', () => {
		const s = base({
			datatypeProperties: [prop('birth', { functional: true, maxCount: undefined }), prop('born', { functional: true, maxCount: 1 }), prop('wide', { functional: true, maxCount: 3 })]
		});
		const findings = functionalMaxCountMismatchGate.run(s, {});
		expect(findings.map((f) => f.elementIri)).toEqual([iri('birth'), iri('wide')]);
		expect(findings[0]).toMatchObject({ severity: 'warning', gateId: 'functional-maxcount-mismatch' });
		expect(findings[0].message).toContain('sh:maxCount 1');
	});

	it('notes maxCount 1 without the axiom as info, only where the axiom is already in use', () => {
		const s = base({
			datatypeProperties: [prop('born', { functional: true, maxCount: 1 }), prop('nick', { maxCount: 1 }), prop('tags', { maxCount: undefined })]
		});
		const findings = functionalMaxCountMismatchGate.run(s, {});
		expect(findings).toHaveLength(1);
		expect(findings[0]).toMatchObject({ elementIri: iri('nick'), severity: 'info' });
	});

	it('is quiet when no property declares the axiom at all', () => {
		const s = base({ datatypeProperties: [prop('nick', { maxCount: 1 })], objectProperties: [{ ...prop('owns', { maxCount: 1 }), relationKind: 'specific' as const }] });
		expect(functionalMaxCountMismatchGate.run(s, {})).toEqual([]);
	});
});

describe('registration', () => {
	it('registers both gates, reports both through runGates, and declares the full schema it needs', () => {
		expect(OWL_AXIOM_GATES.map((g) => g.id)).toEqual(['individual-in-disjoint-classes', 'functional-maxcount-mismatch']);
		for (const g of OWL_AXIOM_GATES) expect(GATES).toContain(g);
		expect(individualInDisjointClassesGate.needs).toBe('full');
		expect(requiredSchemaVariant([individualInDisjointClassesGate])).toBe('full');
		expect(requiredSchemaVariant([functionalMaxCountMismatchGate])).toBe('schema');
		const s = base({ datatypeProperties: [prop('wide', { functional: true })] });
		expect(runGates(s).some((f) => f.gateId === 'functional-maxcount-mismatch')).toBe(true);
	});
});

describe('links', () => {
	it('opens the offending individual, and the class that carries a property', () => {
		const s = base({
			classes: [cls('A')],
			datatypeProperties: [prop('wide', { functional: true })],
			individuals: [individual('rex', 'A')]
		});
		const f = (gateId: string, elementIri: string) => ({ gateId, stage: 'ontology' as const, severity: 'warning' as const, elementIri, message: 'm' });
		expect(gateFindingLink(f('individual-in-disjoint-classes', iri('rex')), s)).toBe(`/identities?node=${encodeURIComponent(iri('rex'))}`);
		expect(gateFindingLink(f('functional-maxcount-mismatch', iri('wide')), s)).toBe(`/?focus=${encodeURIComponent(iri('A'))}`);
	});
});
