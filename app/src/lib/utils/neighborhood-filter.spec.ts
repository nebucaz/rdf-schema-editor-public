import { describe, expect, it } from 'vitest';
import { filterStructuralLinks } from './neighborhood-filter';
import type { NeighborhoodGraph } from '#lib/services/sparql-connector.js';

const individual = (iri: string) =>
	({ iri, label: iri, classIri: 'urn:Class', namespaceBaseIri: 'urn:ns', kind: 'individual' as const });
const klass = (iri: string) =>
	({ iri, label: iri, classIri: 'urn:owl#Class', namespaceBaseIri: 'urn:ns/schema', kind: 'class' as const });

const link = (source: string, target: string, isStructural: boolean) => ({
	source,
	target,
	predicateIri: isStructural ? 'urn:rdf-type' : 'urn:knows',
	predicateLabel: isStructural ? 'type' : 'knows',
	isStructural
});

describe('filterStructuralLinks', () => {
	it('toggle on: returns the graph unchanged, including isStructural links and their endpoints', () => {
		const graph: NeighborhoodGraph = {
			nodes: [individual('urn:a'), klass('urn:Class1')],
			links: [link('urn:a', 'urn:Class1', true)]
		};

		expect(filterStructuralLinks(graph, true)).toEqual(graph);
	});

	it('toggle off: drops every isStructural link', () => {
		const graph: NeighborhoodGraph = {
			nodes: [individual('urn:a'), individual('urn:b')],
			links: [link('urn:a', 'urn:b', false), link('urn:a', 'urn:b', true)]
		};

		const result = filterStructuralLinks(graph, false);

		expect(result.links).toEqual([link('urn:a', 'urn:b', false)]);
	});

	it('toggle off: drops both endpoints of an edge that was their only edge, once that edge is dropped', () => {
		const graph: NeighborhoodGraph = {
			nodes: [individual('urn:a'), klass('urn:Class1')],
			links: [link('urn:a', 'urn:Class1', true)]
		};

		const result = filterStructuralLinks(graph, false);

		expect(result.nodes).toEqual([]);
		expect(result.links).toEqual([]);
	});

	it('toggle off: keeps a node that has a mix of structural and non-structural edges', () => {
		const graph: NeighborhoodGraph = {
			nodes: [individual('urn:a'), individual('urn:b'), klass('urn:Class1')],
			links: [link('urn:a', 'urn:b', false), link('urn:a', 'urn:Class1', true)]
		};

		const result = filterStructuralLinks(graph, false);

		expect(result.nodes.map((n) => n.iri)).toEqual(expect.arrayContaining(['urn:a', 'urn:b']));
		expect(result.nodes.map((n) => n.iri)).not.toContain('urn:Class1');
	});

	it('toggle off: keeps a node with zero edges at all (an unconnected seed), never drops it', () => {
		const graph: NeighborhoodGraph = { nodes: [individual('urn:a')], links: [] };

		const result = filterStructuralLinks(graph, false);

		expect(result.nodes).toEqual([individual('urn:a')]);
	});
});
