/**
 * Pure client-side filter for show-links STORY-002's "Show ontology/taxonomy links" toggle,
 * extracted from `IdentityNeighborhoodGraph.svelte` so it's covered by this repo's colocated
 * `*.spec.ts` convention without needing a component-testing project (mirrors `neighborhood-merge.ts`'s
 * own extraction). STORY-001's `fetchIdentityNeighborhood` always returns the complete graph,
 * structural edges included — this is the toggle-off default rendering state, applied with no
 * refetch (`TaxonomyGraph.svelte`'s `related`/`mappings` pattern).
 */
import type { NeighborhoodGraph } from '#lib/services/sparql-connector.js';

/** When `showStructuralLinks` is `true`, returns `graph` unchanged. Otherwise drops every
 *  `isStructural` link, then drops any node that had at least one edge in the full graph but none
 *  left after that drop — a node with zero edges at all (an unconnected seed) is never dropped, and
 *  a node with a mix of structural and non-structural edges stays visible either way. */
export function filterStructuralLinks(graph: NeighborhoodGraph, showStructuralLinks: boolean): NeighborhoodGraph {
	if (showStructuralLinks) return graph;

	const links = graph.links.filter((l) => !l.isStructural);

	const hadAnyLink = new Set<string>();
	for (const l of graph.links) {
		hadAnyLink.add(l.source);
		hadAnyLink.add(l.target);
	}
	const stillHasLink = new Set<string>();
	for (const l of links) {
		stillHasLink.add(l.source);
		stillHasLink.add(l.target);
	}

	const nodes = graph.nodes.filter((n) => !hadAnyLink.has(n.iri) || stillHasLink.has(n.iri));

	return { nodes, links };
}
