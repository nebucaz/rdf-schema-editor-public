import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '#lib/config.js';
import { nodeShapeIri, propertyIri, SKOS } from '#lib/utils/iri.js';

const NS = 'http://example.org/ns';
const graphs = namespaceGraphs(NS);
const VOCAB = namespaceGraphs(NS, { vocab: true }).vocab!;
const device = `${graphs.schema}#Device`;
const owner = `${graphs.schema}#Person`;
const scheme = `${VOCAB}#Lifecycle`;
const attr = propertyIri(device, 'serial', graphs.schema);
const rel = propertyIri(device, 'owner', graphs.schema);
const shape = nodeShapeIri(device, graphs.shapes);

/** Answers like the real endpoint for the lookups a property write makes; `shapeRows` feeds the shape-reading queries. */
function mockFetch(shapeRows: unknown[] = []) {
	const updates: string[] = [];
	const fn = vi.fn(async (_url: string, opts: { body: string }) => {
		const body = JSON.parse(opts.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
		const rows = (bindings: unknown[]) => json({ head: { vars: [] }, results: { bindings } });
		if (q.includes('SELECT ?g WHERE')) return rows([{ g: { value: graphs.schema } }]);
		if (q.includes('SELECT ?ns ?prefix')) return rows([{ ns: { value: NS }, prefix: { value: 'ex' } }]);
		if (q.includes('SELECT ?p ') && q.includes('rdfs:label "owner"')) return rows([{ p: { value: rel } }]);
		if (q.includes('vocabularyNamespace')) return rows([{ ns: { value: NS } }]);
		if (q.includes(`<${SKOS.ConceptScheme}>`) && q.includes('SELECT')) return rows([{ label: { value: 'Lifecycle' } }]);
		if (q.includes('ASK') && q.includes('sh:NodeShape')) return json({ boolean: true });
		if (q.includes('ASK')) return json({ boolean: false });
		if (q.includes('sh:path') && q.includes('SELECT')) return rows(shapeRows);
		return rows([]);
	});
	vi.stubGlobal('fetch', fn);
	return { updates, fn };
}
const connector = () => new SparqlConnector('/api/sparql');
afterEach(() => vi.unstubAllGlobals());

describe('sh:severity on attributes (ontologist STORY-497)', () => {
	it('insert writes sh:severity for warning and info, nothing for violation or no choice', async () => {
		for (const [severity, expected] of [['warning', 'sh:severity sh:Warning'], ['info', 'sh:severity sh:Info']] as const) {
			const { updates } = mockFetch();
			await connector().insertDatatypeProperty(device, 'serial', 'string', false, true, NS, false, severity);
			expect(updates[0]).toContain(expected);
			vi.unstubAllGlobals();
		}
		for (const severity of ['violation', undefined] as const) {
			const { updates } = mockFetch();
			await connector().insertDatatypeProperty(device, 'serial', 'string', false, true, NS, false, severity);
			expect(updates[0]).not.toContain('severity');
			vi.unstubAllGlobals();
		}
	});

	it('update replaces the severity, removes it for violation and leaves it alone when not given', async () => {
		const base = { name: 'serial', datatype: 'string' as const, required: false, repeatable: true };
		let m = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { ...base, severity: 'info' }, NS);
		expect(m.updates[0]).toContain('?propShape sh:severity ?oldSeverity');
		expect(m.updates[0]).toContain('?propShape sh:severity sh:Info .');
		vi.unstubAllGlobals();

		m = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { ...base, severity: 'violation' }, NS);
		expect(m.updates[0]).toContain('?propShape sh:severity ?oldSeverity');
		expect(m.updates[0]).not.toContain('sh:severity sh:');
		vi.unstubAllGlobals();

		m = mockFetch();
		await connector().updateDatatypeProperty(device, attr, base, NS);
		expect(m.updates[0]).not.toContain('severity');
	});
});

describe('sh:severity on relations (ontologist STORY-497)', () => {
	it('insert writes it on a specific and on a generic relation', async () => {
		let m = mockFetch();
		await connector().insertObjectProperty(device, owner, 'owner', false, true, { severity: 'warning' });
		expect(m.updates[0]).toContain('sh:severity sh:Warning');
		vi.unstubAllGlobals();

		m = mockFetch();
		await connector().insertObjectProperty(device, owner, 'owner', false, true, { kind: 'generic', severity: 'info' });
		expect(m.updates.join('\n')).toContain('sh:severity sh:Info');
		vi.unstubAllGlobals();

		m = mockFetch();
		await connector().insertObjectProperty(device, owner, 'owner', false, true);
		expect(m.updates[0]).not.toContain('severity');
	});

	it('update replaces, removes or leaves the severity', async () => {
		const base = { name: 'owner', targetClassIri: owner, required: false, repeatable: true };
		let m = mockFetch();
		await connector().updateObjectProperty(device, rel, { ...base, severity: 'warning' });
		expect(m.updates[0]).toContain('?propShape sh:severity ?oldSeverity');
		expect(m.updates[0]).toContain('?propShape sh:severity sh:Warning .');
		vi.unstubAllGlobals();

		m = mockFetch();
		await connector().updateObjectProperty(device, rel, base);
		expect(m.updates[0]).not.toContain('severity');
		vi.unstubAllGlobals();

		m = mockFetch([{ class: { value: owner }, name: { value: 'owner' } }]);
		await connector().updateObjectProperty(device, rel, { ...base, severity: 'info' }, { kind: 'generic' });
		expect(m.updates[0]).toContain('?propShape sh:severity sh:Info .');
	});

	it('rewriting a generic relation to several targets keeps a severity it was not told about', async () => {
		const m = mockFetch([
			{ class: { value: owner }, name: { value: 'owner' }, severity: { value: 'http://www.w3.org/ns/shacl#Warning' } }
		]);
		await connector().insertObjectProperty(device, `${graphs.schema}#Team`, 'owner', false, true, { kind: 'generic' });
		const rewrite = m.updates.find((u) => u.includes(`<${shape}> sh:property <`));
		expect(rewrite).toBeDefined();
		expect(rewrite!.match(/sh:severity sh:Warning/g)).toHaveLength(2);
	});
});

describe('sh:severity on concept properties (ontologist STORY-497)', () => {
	it('is written on the property shape and on the generated sh:sparql constraint, which is what the engine reports', async () => {
		const { updates } = mockFetch();
		await connector().insertConceptProperty(device, 'stage', scheme, false, true, 'warning');
		expect(updates[0].match(/sh:severity sh:Warning/g)).toHaveLength(2);
	});

	it('update keeps the severity of the shape when none is given', async () => {
		const m = mockFetch([{ severity: { value: 'http://www.w3.org/ns/shacl#Info' } }]);
		await connector().updateConceptProperty(device, propertyIri(device, 'stage', graphs.schema), { name: 'stage', schemeIri: scheme, required: false, repeatable: true });
		// Untouched on the property shape, carried into the rebuilt sh:sparql node.
		expect(m.updates[0].match(/sh:severity sh:Info/g)).toHaveLength(1);
		expect(m.updates[0]).not.toContain('?oldSeverity');
	});

	it('update with Violation removes it from both nodes', async () => {
		const m = mockFetch();
		await connector().updateConceptProperty(device, propertyIri(device, 'stage', graphs.schema), { name: 'stage', schemeIri: scheme, required: false, repeatable: true, severity: 'violation' });
		expect(m.updates[0]).toContain('?propShape sh:severity ?oldSeverity');
		expect(m.updates[0]).not.toContain('sh:severity sh:');
	});
});

describe('reading sh:severity (ontologist STORY-497)', () => {
	it('puts the severity of a shape on its property and relation', async () => {
		const c = connector();
		const raw = [
			{ path: { value: attr }, severity: { value: 'http://www.w3.org/ns/shacl#Warning' } },
			{ path: { value: rel } }
		];
		const fn = vi.fn(async (_u: string, opts: { body: string }) => {
			const q = JSON.parse(opts.body).query as string;
			const bindings = q.includes('?requiredForSubclasses') ? raw : [];
			return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), { status: 200 });
		});
		vi.stubGlobal('fetch', fn);
		const constraints = await c.fetchAllShapesAndProperties(NS);
		expect(constraints.map((x) => x.severity)).toEqual(['warning', undefined]);
	});
});
