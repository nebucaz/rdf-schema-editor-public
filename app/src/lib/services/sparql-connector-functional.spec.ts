import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '../config';

/** ontologist STORY-505: `a owl:FunctionalProperty` lives in the property's own `/schema` graph; nothing is inferred. */

const BASE = 'http://example.org/a';
const P = `${BASE}#hasBirthDate`;
const json = (bindings: unknown[]) =>
	new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), { status: 200 });

describe('SparqlConnector — owl:FunctionalProperty (ontologist STORY-505)', () => {
	afterEach(() => vi.unstubAllGlobals());

	function capture() {
		const updates: string[] = [];
		const fn = vi.fn(async (_u: string, init: { body: string }) => {
			const body = JSON.parse(init.body);
			if (body.update !== undefined) updates.push(body.update);
			return body.update !== undefined ? new Response(JSON.stringify({ success: true }), { status: 200 }) : json([]);
		});
		vi.stubGlobal('fetch', fn);
		return updates;
	}

	it('marks a property functional in its own schema graph', async () => {
		const updates = capture();
		await new SparqlConnector('/api/sparql').setFunctionalProperty(P, true, BASE);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain('INSERT DATA');
		expect(updates[0]).toContain(`GRAPH <${namespaceGraphs(BASE).schema}>`);
		expect(updates[0]).toContain(`<${P}> a owl:FunctionalProperty`);
	});

	it('removes the marker again, and only the marker', async () => {
		const updates = capture();
		await new SparqlConnector('/api/sparql').setFunctionalProperty(P, false, BASE);
		expect(updates[0]).toContain('DELETE DATA');
		expect(updates[0]).toContain(`<${P}> a owl:FunctionalProperty`);
		expect(updates[0]).not.toContain('?p');
	});

	it('refuses an unsafe IRI without writing', async () => {
		const updates = capture();
		await expect(new SparqlConnector('/api/sparql').setFunctionalProperty('x> . DROP ALL #', true, BASE)).rejects.toThrow();
		expect(updates).toHaveLength(0);
	});

	it('reads the marker back on properties and leaves others untouched', async () => {
		const ns = [{ baseIri: BASE, prefix: 'a', description: '' }] as never;
		const schemaGraph = namespaceGraphs(BASE).schema;
		const row = (p: string, functional?: boolean) => ({
			g: { type: 'uri', value: schemaGraph },
			ptype: { type: 'uri', value: 'http://www.w3.org/2002/07/owl#DatatypeProperty' },
			p: { type: 'uri', value: p },
			domain: { type: 'uri', value: `${BASE}#Person` },
			range: { type: 'uri', value: 'http://www.w3.org/2001/XMLSchema#date' },
			...(functional ? { functional: { type: 'literal', value: 'true' } } : {})
		});
		const fn = vi.fn(async (_u: string, init: { body: string }) => {
			const q: string = JSON.parse(init.body).query;
			return q.includes('?ptype ?p') ? json([row(P, true), row(`${BASE}#name`)]) : json([]);
		});
		vi.stubGlobal('fetch', fn);
		const schema = await new SparqlConnector('/api/sparql').fetchSchemaBatched(ns, { includeInstances: false });
		const byIri = new Map(schema.datatypeProperties.map((p) => [p.iri, p]));
		expect(byIri.get(P)?.functional).toBe(true);
		expect(byIri.get(`${BASE}#name`)?.functional).toBeUndefined();
	});
});
