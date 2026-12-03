import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import { namespaceGraphs } from '#lib/config.js';
import { nodeShapeIri, propertyIri } from '#lib/utils/iri.js';

const NS = 'http://example.org/ns';
const graphs = namespaceGraphs(NS);
const device = `${graphs.schema}#Device`;
const attr = propertyIri(device, 'status', graphs.schema);
const shape = nodeShapeIri(device, graphs.shapes);

function mockFetch(rows: unknown[] = []) {
	const updates: string[] = [];
	const queries: string[] = [];
	const fn = vi.fn(async (_url: string, opts: { body: string }) => {
		const body = JSON.parse(opts.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		queries.push(q);
		const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
		if (q.includes('SELECT ?g WHERE')) return json({ head: { vars: [] }, results: { bindings: [{ g: { value: graphs.schema } }] } });
		if (q.includes('ASK') && q.includes('sh:NodeShape')) return json({ boolean: true });
		if (q.includes('ASK')) return json({ boolean: false });
		if (q.includes('?facetKind')) return json({ head: { vars: [] }, results: { bindings: rows } });
		return json({ head: { vars: [] }, results: { bindings: [] } });
	});
	vi.stubGlobal('fetch', fn);
	return { updates, queries };
}
const connector = () => new SparqlConnector('/api/sparql');
afterEach(() => vi.unstubAllGlobals());

describe('attribute facets in the connector (ontologist STORY-499)', () => {
	it('insert writes sh:in typed by the datatype on the new property shape', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'status', 'string', false, true, NS, false, undefined, { allowedValues: ['open', 'closed'] });
		expect(updates[0]).toContain('sh:in ( "open" "closed" )');
		vi.unstubAllGlobals();
		const typed = mockFetch();
		await connector().insertDatatypeProperty(device, 'level', 'integer', false, true, NS, false, undefined, { allowedValues: ['1', '2'] });
		expect(typed.updates[0]).toContain('sh:in ( "1"^^xsd:integer "2"^^xsd:integer )');
	});

	it('insert without facets writes no sh:in', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'status', 'string', false, true, NS);
		expect(updates[0]).not.toContain('sh:in');
	});

	it('update replaces the list; without facets it leaves a hand-written list alone', async () => {
		const first = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'status', datatype: 'string', required: false, repeatable: true, facets: { allowedValues: ['a'] } }, NS);
		const update = first.updates[0];
		expect(update).toContain('?propShape sh:in ( "a" ) .');
		expect(update).toContain('rdf:rest*');
		expect(update).toContain(`<${shape}> sh:property ?propShape`);
		vi.unstubAllGlobals();
		const second = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'status', datatype: 'string', required: false, repeatable: true }, NS);
		expect(second.updates[0]).not.toContain('sh:in');
	});

	it('update with an empty facet set removes the list', async () => {
		const { updates } = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'status', datatype: 'string', required: false, repeatable: true, facets: {} }, NS);
		expect(updates[0]).toContain('sh:in ?oldIn');
		expect(updates[0]).not.toContain('sh:in (');
	});

	it('reads the allowed values back from the shapes graph', async () => {
		mockFetch([
			{ facetKind: { value: 'in' }, value: { type: 'literal', value: 'open' } },
			{ facetKind: { value: 'in' }, value: { type: 'literal', value: 'closed' } }
		]);
		const facets = await connector().fetchAttributeFacets(device, attr, NS);
		expect(facets).toEqual({ allowedValues: ['open', 'closed'] });
		vi.unstubAllGlobals();
		mockFetch([]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({});
	});
});

describe('node kind facet in the connector (ontologist STORY-500)', () => {
	it('insert writes sh:nodeKind; none writes nothing', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'status', 'string', false, true, NS, false, undefined, { nodeKind: 'Literal' });
		expect(updates[0]).toContain('sh:nodeKind sh:Literal');
		vi.unstubAllGlobals();
		const plain = mockFetch();
		await connector().insertDatatypeProperty(device, 'status', 'string', false, true, NS, false, undefined, {});
		expect(plain.updates[0]).not.toContain('nodeKind');
	});

	it('update replaces the kind', async () => {
		const { updates } = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'status', datatype: 'string', required: false, repeatable: true, facets: { nodeKind: 'IRIOrLiteral' } }, NS);
		expect(updates[0]).toContain('?propShape sh:nodeKind sh:IRIOrLiteral .');
		expect(updates[0]).toContain('sh:nodeKind ?oldNodeKind');
	});

	it('reads the kind back as its local name; an unknown IRI is ignored', async () => {
		mockFetch([{ facetKind: { value: 'nodeKind' }, value: { type: 'uri', value: 'http://www.w3.org/ns/shacl#BlankNodeOrIRI' } }]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({ nodeKind: 'BlankNodeOrIRI' });
		vi.unstubAllGlobals();
		mockFetch([{ facetKind: { value: 'nodeKind' }, value: { type: 'uri', value: 'http://x/Odd' } }]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({});
	});
});

describe('length and pattern facets in the connector (ontologist STORY-501)', () => {
	it('insert writes the four constraints', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'code', 'string', false, true, NS, false, undefined, { minLength: 2, maxLength: 8, pattern: '^[A-Z]+$', flags: 'i' });
		const q = updates[0];
		expect(q).toContain('sh:minLength 2');
		expect(q).toContain('sh:maxLength 8');
		expect(q).toContain('sh:pattern "^[A-Z]+$"');
		expect(q).toContain('sh:flags "i"');
	});

	it('update leaves existing pattern shapes alone without facets and replaces them with', async () => {
		const without = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'code', datatype: 'string', required: false, repeatable: true }, NS);
		expect(without.updates[0]).not.toContain('sh:pattern');
		vi.unstubAllGlobals();
		const withFacets = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'code', datatype: 'string', required: false, repeatable: true, facets: { maxLength: 4 } }, NS);
		expect(withFacets.updates[0]).toContain('?propShape sh:maxLength 4 .');
		expect(withFacets.updates[0]).toContain('sh:pattern ?oldPattern');
	});

	it('reads the four back, numbers as numbers', async () => {
		mockFetch([
			{ facetKind: { value: 'minLength' }, value: { type: 'literal', value: '2' } },
			{ facetKind: { value: 'maxLength' }, value: { type: 'literal', value: '8' } },
			{ facetKind: { value: 'pattern' }, value: { type: 'literal', value: '^[A-Z]+$' } },
			{ facetKind: { value: 'flags' }, value: { type: 'literal', value: 'i' } }
		]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({ minLength: 2, maxLength: 8, pattern: '^[A-Z]+$', flags: 'i' });
	});
});

describe('range facets in the connector (ontologist STORY-502)', () => {
	it('insert writes typed bounds', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'level', 'integer', false, true, NS, false, undefined, { minInclusive: '0', maxExclusive: '10' });
		expect(updates[0]).toContain('sh:minInclusive "0"^^xsd:integer');
		expect(updates[0]).toContain('sh:maxExclusive "10"^^xsd:integer');
	});

	it('reads the bounds back as their lexical forms', async () => {
		mockFetch([
			{ facetKind: { value: 'minInclusive' }, value: { type: 'literal', value: '0', datatype: 'http://www.w3.org/2001/XMLSchema#integer' } },
			{ facetKind: { value: 'maxExclusive' }, value: { type: 'literal', value: '10', datatype: 'http://www.w3.org/2001/XMLSchema#integer' } }
		]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({ minInclusive: '0', maxExclusive: '10' });
	});
});

describe('language facet in the connector (ontologist STORY-503)', () => {
	it('insert writes the list for a string attribute', async () => {
		const { updates } = mockFetch();
		await connector().insertDatatypeProperty(device, 'title', 'string', false, true, NS, false, undefined, { languageIn: ['en', 'de'] });
		expect(updates[0]).toContain('sh:languageIn ( "en" "de" )');
	});

	it('reads the tags back', async () => {
		mockFetch([
			{ facetKind: { value: 'languageIn' }, value: { type: 'literal', value: 'en' } },
			{ facetKind: { value: 'languageIn' }, value: { type: 'literal', value: 'de' } }
		]);
		expect(await connector().fetchAttributeFacets(device, attr, NS)).toEqual({ languageIn: ['en', 'de'] });
	});

	it('update removes the list when the facet set is empty', async () => {
		const { updates } = mockFetch();
		await connector().updateDatatypeProperty(device, attr, { name: 'title', datatype: 'string', required: false, repeatable: true, facets: {} }, NS);
		expect(updates[0]).toContain('sh:languageIn ?oldLanguageIn');
		expect(updates[0]).not.toContain('sh:languageIn (');
	});
});

describe('attribute shape extras (ontologist STORY-507/508)', () => {
	it('reads the hints and lists the other constructs of the property shape', async () => {
		const queries: string[] = [];
		vi.stubGlobal('fetch', vi.fn(async (_u: string, opts: { body: string }) => {
			const q: string = JSON.parse(opts.body).query;
			queries.push(q);
			const SH = 'http://www.w3.org/ns/shacl#';
			const bindings = [
				{ p: { type: 'uri', value: `${SH}order` }, o: { type: 'literal', value: '3' } },
				{ p: { type: 'uri', value: `${SH}description` }, o: { type: 'literal', value: 'Serial' } },
				{ p: { type: 'uri', value: `${SH}equals` }, o: { type: 'uri', value: 'http://x/o' } }
			];
			return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), { status: 200 });
		}));
		const extras = await connector().fetchAttributeShapeExtras(device, attr, NS);
		expect(extras).toEqual({ order: 3, description: 'Serial', unsupported: [{ predicate: 'sh:equals', value: '<http://x/o>' }] });
		expect(queries[0]).toContain(`<${shape}> sh:property ?ps`);
		expect(queries[0]).toContain(`sh:path <${attr}>`);
	});

	it('refuses an unsafe IRI', async () => {
		await expect(connector().fetchAttributeShapeExtras('http://x/a> } DROP', attr, NS)).rejects.toThrow();
	});
});
