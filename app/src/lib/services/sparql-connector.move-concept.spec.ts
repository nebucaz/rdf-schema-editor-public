import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { planMoveConcept, type MoveInput } from './concept-move';
import { namespaceGraphs } from '#lib/config.js';
import { CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI, SAVED_QUERY_MODEL_PREDICATE_IRI, SKOS } from '#lib/utils/iri.js';
import type { Concept } from './skos-concept';

const SOURCE = 'http://example.org/source';
const TARGET = 'http://example.org/target';
const SOURCE_VOCAB = namespaceGraphs(SOURCE, { vocab: true }).vocab!;
const TARGET_VOCAB = namespaceGraphs(TARGET, { vocab: true }).vocab!;
const iri = (id: string) => `${SOURCE_VOCAB}#${id}`;

const c = (id: string, over: Partial<Concept> = {}): Concept => ({
	iri: iri(id), prefLabels: [{ text: id, lang: 'en' }], altLabels: [], hiddenLabels: [], definitions: [], scopeNotes: [], disambiguation: '',
	schemeIri: '', topConcept: false, status: 'active', source: '', authority: '', replacedBy: '', deprecationReason: '', created: '',
	modified: '', deprecatedOn: '', ...over
});

function mockFetch(opts: { conceptExists?: boolean; vocabularyNamespaces?: string[] } = {}) {
	const { conceptExists = true, vocabularyNamespaces = [SOURCE, TARGET] } = opts;
	const updates: string[] = [];
	const fn = vi.fn(async (_url: string, init: { body: string }) => {
		const body = JSON.parse(init.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const query: string = body.query;
		if (query.includes('ASK')) {
			return new Response(JSON.stringify({ head: {}, boolean: conceptExists }), { status: 200 });
		}
		// fetchVocabularyNamespaces
		return new Response(
			JSON.stringify({ head: { vars: ['ns'] }, results: { bindings: vocabularyNamespaces.map((ns) => ({ ns: { type: 'uri', value: ns } })) } }),
			{ status: 200 }
		);
	});
	return { fn, updates };
}

const basePlan = (over: Partial<MoveInput> = {}) =>
	planMoveConcept({
		concepts: [c('M')],
		classes: [{ iri: 'http://e#K', label: 'K' }],
		conceptPropertyIris: ['http://e#hasTag'],
		collections: [],
		concept: iri('M'),
		currentNamespaceBaseIri: SOURCE,
		targetNamespaceBaseIri: TARGET,
		vocabularyNamespaces: [SOURCE, TARGET],
		incomingReferences: [],
		...over
	});

describe('SparqlConnector.moveConcept (STORY-653)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('relocates an orphan concept (no incoming references) with a minimal update', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan();
		const newIri = await new SparqlConnector('/api/sparql').moveConcept(plan);
		expect(newIri).toBe(plan.newIri);
		expect(m.updates).toHaveLength(1);
		const u = m.updates[0];
		expect(u).toContain(`GRAPH <${SOURCE_VOCAB}>`);
		expect(u).toContain(`GRAPH <${TARGET_VOCAB}>`);
		expect(u).toContain(`<${plan.newIri}>`);
	});

	it('applies every rewrite kind in a single update', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan({
			incomingReferences: [
				{ subjectIri: 'http://e#K', predicateIri: CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI },
				{ subjectIri: 'http://e#ind1', predicateIri: 'http://e#hasTag' },
				{ subjectIri: iri('Child'), predicateIri: SKOS.broader },
				{ subjectIri: iri('R'), predicateIri: SKOS.related },
				{ subjectIri: iri('X'), predicateIri: SKOS.closeMatch }
			],
			collections: [{ iri: iri('Col'), prefLabels: [], ordered: false, members: [iri('M')] }]
		});
		const connector = new SparqlConnector('/api/sparql');
		await connector.moveConcept(plan);
		expect(m.updates).toHaveLength(1);
		const u = m.updates[0];
		// own triples relocated
		expect(u).toContain(`GRAPH <${SOURCE_VOCAB}>`);
		expect(u).toContain(`GRAPH <${TARGET_VOCAB}>`);
		// class link retargeted
		expect(u).toContain(`<http://e#K> <${CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI}> <${plan.newIri}>`);
		// individual value retargeted
		expect(u).toContain(`<http://e#ind1> <http://e#hasTag> <${plan.newIri}>`);
		// incoming broader retargeted
		expect(u).toContain(`<${iri('Child')}> <${SKOS.broader}> <${plan.newIri}>`);
		// incoming related retargeted
		expect(u).toContain(`<${iri('R')}> <${SKOS.related}> <${plan.newIri}>`);
		// incoming mapping retargeted
		expect(u).toContain(`<${iri('X')}> <${SKOS.closeMatch}> <${plan.newIri}>`);
		// collection membership retargeted
		expect(u).toContain(`<${iri('Col')}> <${SKOS.member}> <${plan.newIri}>`);
	});

	it('leaves the old IRI with no remaining triples: no tombstone, unlike a merge', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan();
		const connector = new SparqlConnector('/api/sparql');
		await connector.moveConcept(plan);
		const u = m.updates[0];
		expect(u).not.toMatch(/"retired"/);
		expect(u).not.toContain('replacedBy');
	});

	it('refuses a plan with a non-null error before any write', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		const plan = { ...basePlan(), error: 'nope' };
		await expect(new SparqlConnector('/api/sparql').moveConcept(plan)).rejects.toThrow('nope');
		expect(m.updates).toHaveLength(0);
	});

	it('refuses when the target namespace is no longer vocabulary-flagged at apply time', async () => {
		const m = mockFetch({ vocabularyNamespaces: [SOURCE] });
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan();
		await expect(new SparqlConnector('/api/sparql').moveConcept(plan)).rejects.toThrow(/vocabulary namespace/);
		expect(m.updates).toHaveLength(0);
	});

	it('refuses when the source concept no longer exists at apply time', async () => {
		const m = mockFetch({ conceptExists: false });
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan();
		await expect(new SparqlConnector('/api/sparql').moveConcept(plan)).rejects.toThrow(/not found/);
		expect(m.updates).toHaveLength(0);
	});

	it('never touches a SavedQuery.model string literal containing the old concept IRI (documented non-goal)', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		const plan = basePlan();
		// A saved query's model, as actually stored, would be a JSON string under this predicate with the
		// old concept IRI embedded as plain text inside it — moveConcept never searches or rewrites it.
		const savedModelLiteral = `"${JSON.stringify({ filters: [{ concept: plan.concept }] }).replace(/"/g, '\\"')}"`;
		await new SparqlConnector('/api/sparql').moveConcept(plan);
		const u = m.updates[0];
		expect(u).not.toContain(SAVED_QUERY_MODEL_PREDICATE_IRI);
		expect(u).not.toContain(savedModelLiteral);
	});
});
