import { describe, expect, it } from 'vitest';
import {
	ancestorsOf,
	broaderCycleMembers,
	buildClassTree,
	buildTaxonomy,
	referencedNamespaces,
	validateReparent,
	type TaxonomyNode
} from './taxonomy-tree';
import type { Concept } from './skos-concept';
import type { FetchedSchema } from './sparql-connector';

const SCHEME = 'urn:scheme:a';

const concept = (id: string, over: Partial<Concept> = {}): Concept => ({
	iri: `urn:c:${id}`,
	prefLabels: [{ text: id, lang: 'en' }],
	altLabels: [], hiddenLabels: [], definitions: [{ text: 'd', lang: '' }], scopeNotes: [], disambiguation: '',
	schemeIri: SCHEME, topConcept: false, status: 'active', source: '', authority: '',
	replacedBy: '', deprecationReason: '', created: '', modified: '', deprecatedOn: '',
	broader: [],
	...over
});
const top = (id: string) => concept(id, { topConcept: true });
const under = (id: string, ...parents: string[]) => concept(id, { broader: parents.map((p) => `urn:c:${p}`) });

const flat = (nodes: TaxonomyNode[]): string[] =>
	nodes.flatMap((n) => [`${n.depth}:${n.label}`, ...flat(n.children)]);

describe('buildTaxonomy', () => {
	it('nests concepts under their broader concept with a depth', () => {
		const tree = buildTaxonomy([top('Animal'), under('Dog', 'Animal'), under('Puppy', 'Dog')], SCHEME);
		expect(flat(tree)).toEqual(['0:Animal', '1:Dog', '2:Puppy']);
		expect(tree[0].markers).toEqual([]);
	});

	it('marks a concept with no broader concept that is not a top concept as an orphan', () => {
		const tree = buildTaxonomy([top('Animal'), concept('Loose')], SCHEME);
		const loose = tree.find((n) => n.label === 'Loose')!;
		expect(loose.markers).toContain('orphan');
		expect(tree.find((n) => n.label === 'Animal')!.markers).not.toContain('orphan');
	});

	it('only draws the concepts of the requested scheme', () => {
		const other = concept('Other', { schemeIri: 'urn:scheme:b', topConcept: true });
		expect(flat(buildTaxonomy([top('Animal'), other], SCHEME))).toEqual(['0:Animal']);
	});

	it('shows a polyhierarchy under every parent and marks it', () => {
		const tree = buildTaxonomy([top('Pet'), top('Wild'), under('Fox', 'Pet', 'Wild')], SCHEME);
		const foxes = tree.flatMap((n) => n.children);
		expect(foxes.map((f) => f.label)).toEqual(['Fox', 'Fox']);
		expect(foxes.every((f) => f.markers.includes('multiple-parents'))).toBe(true);
	});

	it('does not loop on a cycle and marks every concept caught in it', () => {
		const tree = buildTaxonomy([top('Root'), under('A', 'B'), under('B', 'A')], SCHEME);
		const labels = flat(tree).map((l) => l.split(':')[1]);
		expect(labels).toContain('A');
		expect(labels).toContain('B');
		const all = (ns: TaxonomyNode[]): TaxonomyNode[] => ns.flatMap((n) => [n, ...all(n.children)]);
		const cyclic = all(tree).filter((n) => n.markers.includes('cycle'));
		expect(cyclic.map((n) => n.label).sort()).toEqual(['A', 'B']);
	});

	it('marks a top concept that still has a broader concept', () => {
		const odd = concept('Odd', { topConcept: true, broader: ['urn:c:Animal'] });
		const tree = buildTaxonomy([top('Animal'), odd], SCHEME);
		const nodes = flat(tree);
		expect(nodes).toContain('0:Animal');
		const all = (ns: TaxonomyNode[]): TaxonomyNode[] => ns.flatMap((n) => [n, ...all(n.children)]);
		expect(all(tree).find((n) => n.label === 'Odd')!.markers).toContain('top-with-broader');
	});

	it('treats a broader concept outside the scheme as absent', () => {
		const far = concept('Far', { broader: ['urn:c:Elsewhere'] });
		expect(buildTaxonomy([far], SCHEME)[0].markers).toContain('orphan');
	});
});

describe('validateReparent', () => {
	const concepts = [top('Animal'), under('Dog', 'Animal'), under('Puppy', 'Dog'), top('Plant')];

	it('allows a move to another parent', () => {
		expect(validateReparent(concepts, 'urn:c:Dog', 'urn:c:Plant')).toBeNull();
	});

	it('refuses a concept as its own parent', () => {
		expect(validateReparent(concepts, 'urn:c:Dog', 'urn:c:Dog')).toMatch(/itself/i);
	});

	it('refuses a drop below one of its own descendants as a cycle', () => {
		expect(validateReparent(concepts, 'urn:c:Dog', 'urn:c:Puppy')).toMatch(/cycle/i);
	});

	it('refuses to give a top concept a broader concept', () => {
		expect(validateReparent(concepts, 'urn:c:Animal', 'urn:c:Plant')).toMatch(/top concept/i);
	});

	it('allows a same-namespace, cross-scheme reparent (STORY-638: intentional scope change, not a regression)', () => {
		const foreign = concept('Foreign', { schemeIri: 'urn:scheme:b' });
		expect(validateReparent([...concepts, foreign], 'urn:c:Dog', 'urn:c:Foreign')).toBeNull();
	});

	it('allows a cross-namespace reparent (STORY-638: a domain concept under a core-vocabulary concept)', () => {
		const coreConcept = concept('CoreTerm', {
			iri: 'http://core.example/vocab#CoreTerm',
			schemeIri: 'urn:scheme:core',
			topConcept: true
		});
		const domainConcept = concept('DomainTerm', {
			iri: 'http://domain.example/vocab#DomainTerm',
			schemeIri: 'urn:scheme:domain'
		});
		expect(validateReparent([coreConcept, domainConcept], domainConcept.iri, coreConcept.iri)).toBeNull();
	});

	it('still refuses a same-scheme cycle after the scheme check is relaxed (regression)', () => {
		expect(validateReparent(concepts, 'urn:c:Dog', 'urn:c:Puppy')).toMatch(/cycle/i);
	});

	it('still allows a same-scheme, same-namespace reparent (regression)', () => {
		expect(validateReparent(concepts, 'urn:c:Dog', 'urn:c:Plant')).toBeNull();
	});
});

describe('ancestorsOf and broaderCycleMembers across a namespace boundary (STORY-638)', () => {
	const core = (id: string, over: Partial<Concept> = {}) =>
		concept(id, { iri: `http://core.example/vocab#${id}`, schemeIri: 'urn:scheme:core', ...over });
	const domain = (id: string, over: Partial<Concept> = {}) =>
		concept(id, { iri: `http://domain.example/vocab#${id}`, schemeIri: 'urn:scheme:domain', ...over });

	it('ancestorsOf lists ancestors beyond a namespace boundary when the merged concepts are given', () => {
		const grandparent = core('Grandparent', { topConcept: true });
		const parent = core('Parent', { broader: [grandparent.iri] });
		const child = domain('Child', { broader: [parent.iri] });
		const ancestors = ancestorsOf([grandparent, parent, child], child.iri);
		expect([...ancestors].sort()).toEqual([grandparent.iri, parent.iri].sort());
	});

	it('detects a cycle spanning two namespaces', () => {
		const a = domain('A', { broader: ['http://core.example/vocab#B'] });
		const b = core('B', { broader: ['http://domain.example/vocab#A'] });
		const cyclic = broaderCycleMembers([a, b]);
		expect([...cyclic].sort()).toEqual([a.iri, b.iri].sort());
	});

	it('referencedNamespaces names only the namespace a broader pointer leaving the active set actually reaches', () => {
		const vocabBaseIris = ['http://domain.example/vocab', 'http://core.example/vocab', 'http://other.example/vocab'];
		const child = domain('Child', { broader: ['http://core.example/vocab#Parent'] });
		expect(referencedNamespaces([child], 'http://domain.example/vocab', vocabBaseIris)).toEqual([
			'http://core.example/vocab'
		]);
	});

	it('referencedNamespaces finds nothing when every broader pointer already resolves within the active set', () => {
		const parent = domain('Parent', { topConcept: true });
		const child = domain('Child', { broader: [parent.iri] });
		expect(
			referencedNamespaces([parent, child], 'http://domain.example/vocab', [
				'http://domain.example/vocab',
				'http://core.example/vocab'
			])
		).toEqual([]);
	});
});

describe('buildClassTree', () => {
	const NS = 'http://example.org/ns';
	const cls = (id: string, ns = NS) => ({ iri: `${ns}#${id}`, label: id, comment: null, namespaceBaseIri: ns });
	const schema = {
		classes: [cls('Animal'), cls('Dog'), cls('Puppy'), cls('Tool', 'http://example.org/other')],
		subClassOf: [
			{ sub: `${NS}#Dog`, super: `${NS}#Animal`, namespaceBaseIri: NS },
			{ sub: `${NS}#Puppy`, super: `${NS}#Dog`, namespaceBaseIri: NS }
		]
	} as unknown as FetchedSchema;

	it('shows rdfs:subClassOf for the selected namespace only', () => {
		const tree = buildClassTree(schema, NS);
		expect(tree.map((n) => n.label)).toEqual(['Animal']);
		expect(flat(tree)).toEqual(['0:Animal', '1:Dog', '2:Puppy']);
	});

	it('keeps a class with an out-of-namespace superclass as a root', () => {
		const s = {
			...schema,
			subClassOf: [{ sub: `${NS}#Dog`, super: 'http://example.org/other#Thing', namespaceBaseIri: NS }]
		} as unknown as FetchedSchema;
		expect(buildClassTree(s, NS).map((n) => n.label).sort()).toEqual(['Animal', 'Dog', 'Puppy']);
	});
});
