/**
 * URL query-param round-trip for the Identities route (STORY-118), mirroring `semantic-crm`'s
 * `?q=`/`?p=`/`?node=` pattern (`+page.svelte:37-44`) — the current search text, active facets, and
 * selected resource-page IRI all live in the URL so a filtered view (and an open resource page) is
 * bookmarkable/shareable and survives Back/Forward. Pure functions, no `$app/navigation`/`page`
 * dependency, so they're unit-testable without a live SvelteKit router (this repo's existing
 * colocated `*.spec.ts` convention).
 */
import { appUrl } from '#lib/utils/urls.js';
import { SKOS } from '#lib/utils/iri.js';

/** The "Filter by class" facet value that selects individuals without any class (`?class=` in the URL). */
export const UNCLASSIFIED_FACET = 'urn:rse:unclassified';

/** The "Filter by class" facet value that selects `skos:Concept` individuals (move-concept STORY-650)
 *  — literally the SKOS `Concept` IRI itself (unlike `UNCLASSIFIED_FACET`'s made-up `urn:`, there's a
 *  real `rdf:type` to match), which is also exactly what `searchIndividuals` binds `?type` to for a
 *  concept row, so no extra translation is needed anywhere this value flows through. */
export const CONCEPT_FACET = SKOS.Concept;

export interface IdentitySearchUrlParams {
	query: string;
	classIri: string | null;
	namespaceBaseIri: string | null;
	syncSource: string | null;
	syncStatus: string | null;
	/** The IRI of the identity currently open on the resource-page half of the route, if any. */
	node: string | null;
}

const EMPTY_PARAMS: IdentitySearchUrlParams = {
	query: '',
	classIri: null,
	namespaceBaseIri: null,
	syncSource: null,
	syncStatus: null,
	node: null
};

/** Parses a `URL.search`-shaped string (e.g. `page.url.search`, with or without its leading `?`)
 *  into the route's state shape. An absent/blank param becomes `''`/`null`, never `undefined`, so
 *  callers can diff the result against current state with plain `!==`. */
export function parseIdentitySearchParams(search: string): IdentitySearchUrlParams {
	const params = new URLSearchParams(search);
	return {
		query: params.get('q') ?? '',
		classIri: params.get('class'),
		namespaceBaseIri: params.get('ns'),
		syncSource: params.get('source'),
		syncStatus: params.get('status'),
		node: params.get('node')
	};
}

/** Inverse of `parseIdentitySearchParams`: builds the base-aware `/identities` URL (with query string) for a
 *  given state, omitting any empty/`null` field entirely rather than writing it as `""`. */
export function buildIdentitySearchUrl(params: Partial<IdentitySearchUrlParams>): string {
	const { query, classIri, namespaceBaseIri, syncSource, syncStatus, node } = {
		...EMPTY_PARAMS,
		...params
	};
	const usp = new URLSearchParams();
	if (query) usp.set('q', query);
	if (classIri) usp.set('class', classIri);
	if (namespaceBaseIri) usp.set('ns', namespaceBaseIri);
	if (syncSource) usp.set('source', syncSource);
	if (syncStatus) usp.set('status', syncStatus);
	if (node) usp.set('node', node);
	const qs = usp.toString();
	return appUrl(qs ? `/identities?${qs}` : '/identities');
}

/** Tickets for overlapping searches: only the newest may write results or the count. Compare tickets,
 *  never `$state` values (a proxy is not `===` to the object it wraps). */
export function createSearchSequence() {
	let current = 0;
	return {
		next: () => ++current,
		isCurrent: (ticket: number) => ticket === current
	};
}

const searchOf = (url: string) => {
	const i = url.indexOf('?');
	return i < 0 ? '' : url.slice(i);
};

/** The `?query` strings the page pushed with `goto` that have not shown up in `page.url` yet. The URL
 *  effect skips them: with slow queries a late URL for an older term would otherwise start a stale
 *  search that overwrites the newer one, which then flips back. Anything else (deep link, Back/Forward)
 *  is not in the set and searches as before. */
export class PushedSearches {
	private readonly pending: string[] = [];

	constructor(private readonly cap = 10) {}

	/** `currentSearch` is the URL's present search: pushing it again changes nothing, so never wait for it. */
	add(url: string, currentSearch = ''): void {
		const search = searchOf(url);
		if (search === currentSearch) return;
		this.pending.push(search);
		if (this.pending.length > this.cap) this.pending.shift();
	}

	/** True (and forgotten) when `search` is one the page pushed itself. */
	consume(search: string): boolean {
		const i = this.pending.indexOf(search);
		if (i < 0) return false;
		this.pending.splice(i, 1);
		return true;
	}
}
