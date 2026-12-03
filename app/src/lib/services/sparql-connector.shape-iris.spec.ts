import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '#lib/config.js';
import { nodeShapeIri, propertyIri, propertyShapeIri, SKOS } from '#lib/utils/iri.js';

// ontologist STORY-498: newly created property shapes are named IRIs, not blank nodes.
const NS = 'http://example.org/ns';
const graphs = namespaceGraphs(NS);
const VOCAB = namespaceGraphs(NS, { vocab: true }).vocab!;
const device = `${graphs.schema}#Device`;
const owner = `${graphs.schema}#Person`;
const team = `${graphs.schema}#Team`;
const scheme = `${VOCAB}#Lifecycle`;
const shape = nodeShapeIri(device, graphs.shapes);
const psIri = (prop: string, index = 1) => propertyShapeIri(device, prop, graphs.shapes, index);

/** `takenShapes`: property-shape IRIs the endpoint says already exist (ASK answers true). */
function mockFetch(opts: { shapeRows?: unknown[]; genericIri?: string; takenShapes?: string[] } = {}) {
	const updates: string[] = [];
	const fn = vi.fn(async (_url: string, init: { body: string }) => {
		const body = JSON.parse(init.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
		const rows = (bindings: unknown[]) => json({ head: { vars: [] }, results: { bindings } });
		if (q.includes('SELECT ?g WHERE')) return rows([{ g: { value: graphs.schema } }]);
		if (q.includes('SELECT ?ns ?prefix')) return rows([{ ns: { value: NS }, prefix: { value: 'ex' } }]);
		if (opts.genericIri && q.includes('SELECT ?p ') && q.includes('rdfs:label "owner"')) return rows([{ p: { value: opts.genericIri } }]);
		if (q.includes('vocabularyNamespace')) return rows([{ ns: { value: NS } }]);
		if (q.includes(`<${SKOS.ConceptScheme}>`) && q.includes('SELECT')) return rows([{ label: { value: 'Lifecycle' } }]);
		if (q.includes('ASK') && q.includes('sh:NodeShape')) return json({ boolean: true });
		if (q.includes('ASK')) return json({ boolean: (opts.takenShapes ?? []).some((s) => q.includes(`<${s}>`)) });
		if (q.includes('sh:path') && q.includes('SELECT')) return rows(opts.shapeRows ?? []);
		return rows([]);
	});
	vi.stubGlobal('fetch', fn);
	return { updates, fn };
}
const connector = () => new SparqlConnector('/api/sparql');
afterEach(() => vi.unstubAllGlobals());

describe('named property shapes on create (ontologist STORY-498)', () => {
	it('an attribute is written as a named property shape', async () => {
		const { updates } = mockFetch();
		const { iri } = await connector().insertDatatypeProperty(device, 'serial', 'string', true, false, NS);
		const ps = psIri(iri.split('#')[1]);
		expect(updates[0]).toContain(`<${shape}> sh:property <${ps}>`);
		expect(updates[0]).toContain(`<${ps}> sh:path <${iri}>`);
		expect(updates[0]).toContain('sh:datatype');
		expect(updates[0]).not.toContain('sh:property [');
	});

	it('a specific relation is written as a named property shape, also when it is re-declared in place', async () => {
		const rel = propertyIri(device, 'owner', graphs.schema);
		const ps = psIri('deviceOwner');
		const first = mockFetch();
		await connector().insertObjectProperty(device, owner, 'owner', false, true);
		expect(first.updates[0]).toContain(`<${shape}> sh:property <${ps}>`);
		expect(first.updates[0]).toContain(`<${ps}> sh:path <${rel}>`);
		expect(first.updates[0]).toContain(`sh:class <${owner}>`);
		expect(first.updates[0]).not.toContain('sh:property [');
		vi.unstubAllGlobals();

		// existing declaration owned by this class -> rewrite in place, same named shape
		const redeclare = mockFetch({ takenShapes: [] });
		vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
			const q: string = JSON.parse(init.body).query ?? '';
			if (q.includes('ASK') && q.includes(`<${rel}> rdfs:domain`)) return new Response(JSON.stringify({ boolean: true }), { status: 200 });
			if (q.includes('ASK') && q.includes(`<${rel}>`)) return new Response(JSON.stringify({ boolean: true }), { status: 200 });
			return (redeclare.fn as any)(url, init);
		});
		await connector().insertObjectProperty(device, owner, 'owner', false, true);
		const update = redeclare.updates.find((u) => u.includes('DELETE WHERE'))!;
		expect(update).toContain(`<${shape}> sh:property <${ps}>`);
		expect(update).not.toContain('sh:property [');
	});

	it('a first generic relation is a named property shape', async () => {
		const { updates } = mockFetch();
		await connector().insertObjectProperty(device, owner, 'owner', false, true, { kind: 'generic' });
		const generic = `${graphs.schema}#owner`;
		const ps = psIri('owner');
		expect(updates.join('\n')).toContain(`<${shape}> sh:property <${ps}>`);
		expect(updates.join('\n')).toContain(`<${ps}> sh:path <${generic}>`);
		expect(updates.join('\n')).not.toContain('sh:property [');
	});

	it('a further generic shape on the same class and path takes the next free suffix', async () => {
		const generic = `${graphs.schema}#owner`;
		const { updates } = mockFetch({ genericIri: generic, takenShapes: [psIri('owner')] });
		await connector().insertObjectProperty(device, owner, 'owner', false, true, { kind: 'generic' });
		expect(updates[0]).toContain(`<${shape}> sh:property <${psIri('owner', 2)}>`);
		expect(updates[0]).not.toContain(`<${psIri('owner')}> sh:path`);
	});

	it('rewriting a generic relation to several targets writes one numbered named shape per target', async () => {
		const generic = `${graphs.schema}#owner`;
		const { updates } = mockFetch({ genericIri: generic, shapeRows: [{ class: { value: owner }, name: { value: 'owner' } }] });
		await connector().insertObjectProperty(device, team, 'owner', false, true, { kind: 'generic' });
		const rewrite = updates.find((u) => u.includes(`<${psIri('owner')}>`))!;
		expect(rewrite).toContain(`<${shape}> sh:property <${psIri('owner')}>`);
		expect(rewrite).toContain(`<${shape}> sh:property <${psIri('owner', 2)}>`);
		expect(rewrite).not.toContain('sh:property [');
	});

	it('a concept property is a named property shape and keeps its sh:sparql node', async () => {
		const { updates } = mockFetch();
		const { iri } = await connector().insertConceptProperty(device, 'stage', scheme, false, true);
		const ps = psIri('deviceStage');
		expect(updates[0]).toContain(`<${shape}> sh:property <${ps}>`);
		expect(updates[0]).toContain(`<${ps}> sh:path <${iri}>`);
		expect(updates[0]).toContain('sh:sparql [');
		expect(updates[0]).not.toContain('sh:property [');
	});

	it('every minted shape IRI is guarded before it is interpolated', async () => {
		const { updates } = mockFetch();
		await expect(connector().insertDatatypeProperty('http://x/> } DROP', 'a', 'string', false, true, NS)).rejects.toThrow();
		expect(updates).toHaveLength(0);
	});
});

describe('delete and rename keep working for named shapes (ontologist STORY-498)', () => {
	it('deleting an attribute removes the property shape by its sh:path, whatever kind of node it is', async () => {
		const { updates } = mockFetch();
		await connector().deleteDatatypeProperty(propertyIri(device, 'serial', graphs.schema), device, NS);
		const u = updates.join('\n');
		expect(u).toContain('sh:property ?propShape');
		expect(u).not.toContain('isBlank');
	});

	it('renaming an attribute changes only the label', async () => {
		const { updates } = mockFetch();
		await connector().updateDatatypeProperty(device, propertyIri(device, 'serial', graphs.schema), {
			name: 'serial number',
			datatype: 'string',
			required: false,
			repeatable: true
		}, NS);
		expect(updates.join('\n')).not.toContain('propertyShapeIri');
		expect(updates.join('\n')).not.toMatch(/Shape-/);
	});
});
