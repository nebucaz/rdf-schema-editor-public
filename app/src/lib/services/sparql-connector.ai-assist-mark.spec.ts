import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '#lib/config.js';
import {
	AI_ASSIST_PREDICATE_IRI,
	AI_ASSIST_FIELD_PREDICATE_IRI,
	AI_ASSIST_LANG_PREDICATE_IRI,
	AI_ASSIST_PROVIDER_PREDICATE_IRI,
	AI_ASSIST_AT_PREDICATE_IRI
} from '#lib/utils/iri.js';

const CORE = 'http://example.org/core';
const VOCAB = namespaceGraphs(CORE, { vocab: true }).vocab!;
const SCHEMA = 'http://example.org/schema';
const SUBJECT = `${SCHEMA}#Thing`;

function mockFetch(fixture: { exists?: boolean } = {}) {
	const updates: string[] = [];
	const fn = vi.fn(async (_url: string, opts: { body: string }) => {
		const body = JSON.parse(opts.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		if (q.includes('ASK')) return new Response(JSON.stringify({ head: {}, boolean: fixture.exists ?? false }), { status: 200 });
		return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings: [] } }), { status: 200 });
	});
	return { fn, updates };
}

const connector = () => new SparqlConnector('/api/sparql');

describe('SparqlConnector — generic AiAssistMark primitive (STORY-001)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('markAiAssisted writes one provenance blank node in the given graph on the given subject', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markAiAssisted(SCHEMA, SUBJECT, 'question', '', 'Claude', '2026-12-19T10:00:00Z');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${SCHEMA}>`);
		expect(u).toContain(`<${SUBJECT}> <${AI_ASSIST_PREDICATE_IRI}>`);
		expect(u).toContain(`<${AI_ASSIST_FIELD_PREDICATE_IRI}> "question"`);
		expect(u).toContain(`<${AI_ASSIST_LANG_PREDICATE_IRI}> ""`);
		expect(u).toContain(`<${AI_ASSIST_PROVIDER_PREDICATE_IRI}> "Claude"`);
		expect(u).toContain(`<${AI_ASSIST_AT_PREDICATE_IRI}> "2026-12-19T10:00:00Z"^^xsd:dateTime`);
	});

	it('markAiAssisted clears any existing mark for the same (field, lang) first, so re-applying never leaves two marks', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markAiAssisted(SCHEMA, SUBJECT, 'query', '', 'Claude', '2026-12-19T11:00:00Z');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain('DELETE WHERE');
		expect(updates[0]).toContain(`<${SUBJECT}> <${AI_ASSIST_PREDICATE_IRI}> ?bn`);
		expect(updates[0]).toContain(`?bn <${AI_ASSIST_FIELD_PREDICATE_IRI}> "query"`);
	});

	it('clearAiAssistMark removes exactly the (field, lang) mark, not other marks on the same subject, independent of concept resolution', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().clearAiAssistMark(SCHEMA, SUBJECT, 'question', '');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`GRAPH <${SCHEMA}>`);
		expect(u).toContain(`<${SUBJECT}> <${AI_ASSIST_PREDICATE_IRI}> ?bn`);
		expect(u).toContain(`?bn <${AI_ASSIST_FIELD_PREDICATE_IRI}> "question"`);
		expect(u).toContain('?bn ?p ?o');
	});

	it('markConceptAiAssisted still resolves the vocab graph from coreBaseIri exactly as before', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		const concept = `${VOCAB}#BankFinance`;
		await connector().markConceptAiAssisted(CORE, concept, 'definition', 'de', 'Claude', '2026-12-19T10:00:00Z');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`GRAPH <${VOCAB}>`);
		expect(updates[0]).toContain(`<${concept}> <${AI_ASSIST_PREDICATE_IRI}>`);
	});

	it('clearConceptAiAssistMark still resolves the vocab graph from coreBaseIri exactly as before', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		const concept = `${VOCAB}#BankFinance`;
		await connector().clearConceptAiAssistMark(CORE, concept, 'definition', 'de');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`GRAPH <${VOCAB}>`);
		expect(updates[0]).toContain(`<${concept}> <${AI_ASSIST_PREDICATE_IRI}> ?bn`);
	});
});
