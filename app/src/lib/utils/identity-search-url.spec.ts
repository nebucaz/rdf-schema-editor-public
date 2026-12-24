import { describe, expect, it } from 'vitest';
import {
	buildIdentitySearchUrl,
	createSearchSequence,
	parseIdentitySearchParams,
	PushedSearches,
	CONCEPT_FACET,
	CLASS_FACET,
	PROPERTY_FACET,
	NODE_SHAPE_FACET,
	CONCEPT_SCHEME_FACET,
	COLLECTION_FACET
} from './identity-search-url';
import { OWL, SH } from '#lib/services/turtle.js';
import { SKOS } from '#lib/utils/iri.js';

describe('parseIdentitySearchParams', () => {
	it('defaults every field to empty/null on a bare/empty search string', () => {
		expect(parseIdentitySearchParams('')).toEqual({
			query: '',
			classIri: null,
			namespaceBaseIri: null,
			syncSource: null,
			syncStatus: null,
			node: null
		});
	});

	it('reads every param, with or without a leading "?"', () => {
		const search =
			'?q=alice&class=http%3A%2F%2Fex.org%23Person&ns=http%3A%2F%2Fex.org&source=backstage&status=stale&node=http%3A%2F%2Fex.org%23alice';
		expect(parseIdentitySearchParams(search)).toEqual({
			query: 'alice',
			classIri: 'http://ex.org#Person',
			namespaceBaseIri: 'http://ex.org',
			syncSource: 'backstage',
			syncStatus: 'stale',
			node: 'http://ex.org#alice'
		});
		expect(parseIdentitySearchParams(search.slice(1))).toEqual(parseIdentitySearchParams(search));
	});

	it('leaves an omitted param as null, not undefined', () => {
		const parsed = parseIdentitySearchParams('?q=alice');
		expect(parsed.classIri).toBeNull();
		expect(parsed.node).toBeNull();
	});

	it('round-trips CONCEPT_FACET through the URL the same way any other classIri value does (STORY-650)', () => {
		const url = buildIdentitySearchUrl({ classIri: CONCEPT_FACET });
		const search = url.slice(url.indexOf('?'));
		expect(parseIdentitySearchParams(search).classIri).toBe(CONCEPT_FACET);
	});
});

describe('schema/vocabulary construct facet sentinels (class-instances STORY-691)', () => {
	it('CLASS_FACET/NODE_SHAPE_FACET/CONCEPT_SCHEME_FACET/COLLECTION_FACET are the real rdf:type IRIs, like CONCEPT_FACET', () => {
		expect(CLASS_FACET).toBe(OWL.Class);
		expect(NODE_SHAPE_FACET).toBe(SH.NodeShape);
		expect(CONCEPT_SCHEME_FACET).toBe(SKOS.ConceptScheme);
		expect(COLLECTION_FACET).toBe(SKOS.Collection);
	});

	it('PROPERTY_FACET is one combined sentinel, distinct from every other facet value', () => {
		expect(PROPERTY_FACET).not.toBe(CLASS_FACET);
		expect(PROPERTY_FACET).not.toBe(NODE_SHAPE_FACET);
		expect(PROPERTY_FACET).not.toBe(CONCEPT_SCHEME_FACET);
		expect(PROPERTY_FACET).not.toBe(COLLECTION_FACET);
		expect(PROPERTY_FACET).not.toBe(CONCEPT_FACET);
	});

	it('round-trips every new facet sentinel through the URL the same way CONCEPT_FACET does', () => {
		for (const facet of [CLASS_FACET, PROPERTY_FACET, NODE_SHAPE_FACET, CONCEPT_SCHEME_FACET, COLLECTION_FACET]) {
			const url = buildIdentitySearchUrl({ classIri: facet });
			const search = url.slice(url.indexOf('?'));
			expect(parseIdentitySearchParams(search).classIri).toBe(facet);
		}
	});
});

describe('buildIdentitySearchUrl', () => {
	it('returns the bare route path when every field is empty', () => {
		expect(buildIdentitySearchUrl({})).toBe('/identities');
	});

	it('omits empty-string/null fields, keeping only set ones', () => {
		expect(buildIdentitySearchUrl({ query: 'alice', classIri: null, node: null })).toBe(
			'/identities?q=alice'
		);
	});

	it('round-trips through parseIdentitySearchParams', () => {
		const params = {
			query: 'alice',
			classIri: 'http://ex.org#Person',
			namespaceBaseIri: 'http://ex.org',
			syncSource: 'backstage',
			syncStatus: 'stale',
			node: 'http://ex.org#alice'
		};
		const url = buildIdentitySearchUrl(params);
		const [, search] = url.split('?');
		expect(parseIdentitySearchParams(search)).toEqual(params);
	});
});

describe('createSearchSequence', () => {
	it('only the newest ticket is current', () => {
		const seq = createSearchSequence();
		const a = seq.next();
		expect(seq.isCurrent(a)).toBe(true);
		const b = seq.next();
		expect(seq.isCurrent(a)).toBe(false);
		expect(seq.isCurrent(b)).toBe(true);
	});
});

describe('PushedSearches', () => {
	it('skips the URL the page pushed itself, once', () => {
		const pushed = new PushedSearches();
		pushed.add(buildIdentitySearchUrl({ query: 'ab' }));
		expect(pushed.consume('?q=ab')).toBe(true);
		expect(pushed.consume('?q=ab')).toBe(false);
	});

	it('late URL of an older term is still recognised as ours after a newer push', () => {
		const pushed = new PushedSearches();
		pushed.add(buildIdentitySearchUrl({ query: 'ab' }));
		pushed.add(buildIdentitySearchUrl({ query: 'abc' }));
		expect(pushed.consume('?q=ab')).toBe(true);
		expect(pushed.consume('?q=abc')).toBe(true);
	});

	it('does not skip an external URL (deep link, Back/Forward)', () => {
		const pushed = new PushedSearches();
		pushed.add(buildIdentitySearchUrl({ query: 'ab' }));
		expect(pushed.consume('?q=zzz')).toBe(false);
	});

	it('ignores a push of the URL that is already current', () => {
		const pushed = new PushedSearches();
		pushed.add(buildIdentitySearchUrl({ query: 'ab' }), '?q=ab');
		expect(pushed.consume('?q=ab')).toBe(false);
	});

	it('forgets old pushes beyond its cap', () => {
		const pushed = new PushedSearches(2);
		for (const q of ['a', 'b', 'c']) pushed.add(buildIdentitySearchUrl({ query: q }));
		expect(pushed.consume('?q=a')).toBe(false);
		expect(pushed.consume('?q=c')).toBe(true);
	});
});
