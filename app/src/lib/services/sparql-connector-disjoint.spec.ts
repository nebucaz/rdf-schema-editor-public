import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '../config';

/**
 * ontologist STORY-504: `owl:disjointWith` is stored as ONE triple in the `/schema` graph of the first class, in
 * either direction when read, and never inferred. Query strings only; the human checks it on GraphDB.
 */

const A_BASE = 'http://example.org/a';
const B_BASE = 'http://example.org/b';
const A = `${A_BASE}#Cat`;
const B = `${B_BASE}#Dog`;
const json = (bindings: unknown[], boolean?: boolean) =>
	new Response(JSON.stringify({ head: { vars: [] }, results: { bindings }, ...(boolean === undefined ? {} : { boolean }) }), {
		status: 200
	});

function mock(opts: { existing?: boolean; partnersOf?: string[]; namespaces?: string[] } = {}) {
	const updates: string[] = [];
	const queries: string[] = [];
	const fn = vi.fn(async (_url: string, init: { body: string }) => {
		const body = JSON.parse(init.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		queries.push(q);
		if (q.includes('ASK')) return json([], opts.existing ?? false);
		if (q.includes('owl:disjointWith') && q.includes('?partner')) {
			return json((opts.partnersOf ?? []).map((p) => ({ partner: { type: 'uri', value: p }, g: { type: 'uri', value: namespaceGraphs(A_BASE).schema } })));
		}
		return json([]);
	});
	return { fn, updates, queries };
}

describe('SparqlConnector — owl:disjointWith (ontologist STORY-504)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('writes one triple into the first class namespace schema graph', async () => {
		const { fn, updates } = mock();
		vi.stubGlobal('fetch', fn);
		await new SparqlConnector('/api/sparql').insertDisjointWith(A, B, A_BASE);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`GRAPH <${namespaceGraphs(A_BASE).schema}>`);
		expect(updates[0]).toContain(`<${A}> owl:disjointWith <${B}>`);
	});

	it('writes nothing when the pair is already declared in either direction', async () => {
		const { fn, updates, queries } = mock({ existing: true });
		vi.stubGlobal('fetch', fn);
		await new SparqlConnector('/api/sparql').insertDisjointWith(A, B, A_BASE);
		expect(updates).toHaveLength(0);
		expect(queries[0]).toContain(`<${A}> owl:disjointWith <${B}>`);
		expect(queries[0]).toContain(`<${B}> owl:disjointWith <${A}>`);
	});

	it('refuses a class disjoint with itself and unsafe IRIs', async () => {
		const { fn, updates } = mock();
		vi.stubGlobal('fetch', fn);
		const c = new SparqlConnector('/api/sparql');
		await expect(c.insertDisjointWith(A, A, A_BASE)).rejects.toThrow(/itself/);
		await expect(c.insertDisjointWith(A, 'x> . DROP ALL #', A_BASE)).rejects.toThrow();
		expect(updates).toHaveLength(0);
	});

	it('removes the pair in either direction from whichever graph holds it', async () => {
		const { fn, updates } = mock();
		vi.stubGlobal('fetch', fn);
		await new SparqlConnector('/api/sparql').deleteDisjointWith(A, B);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`<${A}> owl:disjointWith <${B}>`);
		expect(updates[0]).toContain(`<${B}> owl:disjointWith <${A}>`);
		expect(updates[0]).toContain('GRAPH ?g');
	});

	it('deleteClass refuses while a disjoint partner points at the class, and names it', async () => {
		const { fn, updates } = mock({ partnersOf: [B] });
		vi.stubGlobal('fetch', fn);
		const result = await new SparqlConnector('/api/sparql').deleteClass(A, undefined, A_BASE);
		expect(result.deleted).toBe(false);
		expect(result.disjointReferences).toEqual([B]);
		expect(updates).toHaveLength(0);
	});

	it('forced deleteClass removes the disjoint triples first', async () => {
		const { fn, updates } = mock({ partnersOf: [B] });
		vi.stubGlobal('fetch', fn);
		const result = await new SparqlConnector('/api/sparql').deleteClass(A, { force: true }, A_BASE);
		expect(result.deleted).toBe(true);
		expect(updates[0]).toContain('owl:disjointWith');
	});
});

describe('SparqlConnector — reading disjoint axioms (ontologist STORY-504)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('fetchSchemaBatched returns disjoint rows apart from subClassOf, in one request for them both', async () => {
		const ns = [{ baseIri: A_BASE, prefix: 'a', description: '' }] as never;
		let axiomQueries = 0;
		const fn = vi.fn(async (_url: string, init: { body: string }) => {
			const q: string = JSON.parse(init.body).query;
			if (q.includes('SELECT ?g ?sub ?super')) {
				axiomQueries++;
				return json([
					{ g: { type: 'uri', value: namespaceGraphs(A_BASE).schema }, sub: { type: 'uri', value: A }, super: { type: 'uri', value: B }, disjoint: { type: 'literal', value: 'true' } },
					{ g: { type: 'uri', value: namespaceGraphs(A_BASE).schema }, sub: { type: 'uri', value: A }, super: { type: 'uri', value: `${A_BASE}#Animal` } }
				]);
			}
			return json([]);
		});
		vi.stubGlobal('fetch', fn);
		const schema = await new SparqlConnector('/api/sparql').fetchSchemaBatched(ns, { includeInstances: false });
		expect(axiomQueries).toBe(1);
		expect(schema.disjointWith).toEqual([{ a: A, b: B, namespaceBaseIri: A_BASE }]);
		expect(schema.subClassOf).toEqual([{ sub: A, super: `${A_BASE}#Animal`, namespaceBaseIri: A_BASE }]);
	});
});
