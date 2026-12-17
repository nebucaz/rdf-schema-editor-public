import { describe, expect, it, vi } from 'vitest';
import {
	buildSchemeTranslationRows,
	conceptTranslationSources,
	parseTranslationItemId,
	translateSchemeSources,
	translationItemId,
	type ConceptTranslationSource
} from './bulk-translate';
import type { Concept } from './skos-concept';

const concept = (over: Partial<Concept> = {}): Concept => ({
	iri: 'urn:c:1',
	prefLabels: [{ text: 'Customer', lang: 'en' }],
	altLabels: [],
	hiddenLabels: [],
	definitions: [{ text: 'A party that buys goods.', lang: 'en' }],
	scopeNotes: [],
	disambiguation: '',
	schemeIri: 'urn:s:1',
	topConcept: false,
	status: 'active',
	source: '',
	authority: '',
	replacedBy: '',
	deprecationReason: '',
	created: '',
	modified: '',
	deprecatedOn: '',
	...over
});

describe('conceptTranslationSources (STORY-673)', () => {
	it('picks the preferred label and definition primary text and the preferred label\'s language', () => {
		const sources = conceptTranslationSources([concept()]);
		expect(sources).toEqual([
			{ conceptIri: 'urn:c:1', sourceLang: 'en', prefLabel: 'Customer', definition: 'A party that buys goods.' }
		]);
	});

	it('falls back to the definition\'s language when there is no preferred label', () => {
		const c = concept({ prefLabels: [], definitions: [{ text: 'A party.', lang: 'fr' }] });
		expect(conceptTranslationSources([c])[0].sourceLang).toBe('fr');
	});

	it('skips a concept with neither a preferred label nor a definition', () => {
		const c = concept({ prefLabels: [{ text: ' ', lang: 'en' }], definitions: [] });
		expect(conceptTranslationSources([c])).toEqual([]);
	});

	it('includes a concept with only one of the two fields filled', () => {
		const c = concept({ definitions: [] });
		const sources = conceptTranslationSources([c]);
		expect(sources).toHaveLength(1);
		expect(sources[0].prefLabel).toBe('Customer');
		expect(sources[0].definition).toBeUndefined();
	});

	it('prefers the scheme primary language\'s own text over array order (auto-translate-voc STORY-680)', () => {
		const c = concept({
			prefLabels: [{ text: 'Kunde', lang: 'de' }, { text: 'Customer', lang: 'en' }],
			definitions: [{ text: 'Eine Partei.', lang: 'de' }, { text: 'A party.', lang: 'en' }]
		});
		const sources = conceptTranslationSources([c], 'en');
		expect(sources).toEqual([{ conceptIri: 'urn:c:1', sourceLang: 'en', prefLabel: 'Customer', definition: 'A party.' }]);
	});

	it('falls back to the implicit rule when the concept has no text in the primary language', () => {
		const c = concept({ prefLabels: [{ text: 'Kunde', lang: 'de' }] });
		const sources = conceptTranslationSources([c], 'fr');
		expect(sources[0]).toMatchObject({ sourceLang: 'de', prefLabel: 'Kunde' });
	});
});

describe('translationItemId / parseTranslationItemId (STORY-673)', () => {
	it('round-trips a concept IRI and field', () => {
		const id = translationItemId('urn:c:1', 'prefLabel');
		expect(parseTranslationItemId(id)).toEqual({ conceptIri: 'urn:c:1', field: 'prefLabel' });
	});

	it('round-trips a concept IRI that itself contains a colon', () => {
		const id = translationItemId('http://example.org/vocab#C', 'definition');
		expect(parseTranslationItemId(id)).toEqual({ conceptIri: 'http://example.org/vocab#C', field: 'definition' });
	});

	it('returns null for something not shaped like an item id', () => {
		expect(parseTranslationItemId('not-an-id')).toBeNull();
	});
});

const okResponse = (items: { id: string; text: string }[]) =>
	new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } });

describe('translateSchemeSources (STORY-673)', () => {
	const source = (over: Partial<ConceptTranslationSource> = {}): ConceptTranslationSource => ({
		conceptIri: 'urn:c:1',
		sourceLang: 'en',
		prefLabel: 'Customer',
		definition: 'A party that buys goods.',
		...over
	});

	it('translates every source\'s items in one call when under the cap', async () => {
		const fetchFn = vi.fn(async () =>
			okResponse([
				{ id: translationItemId('urn:c:1', 'prefLabel'), text: 'Kunde' },
				{ id: translationItemId('urn:c:1', 'definition'), text: 'Ein Käufer.' }
			])
		);
		const results = await translateSchemeSources(fetchFn as unknown as typeof fetch, [source()], 'de');
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(results.get(translationItemId('urn:c:1', 'prefLabel'))).toBe('Kunde');
		expect(results.get(translationItemId('urn:c:1', 'definition'))).toBe('Ein Käufer.');
	});

	it('chunks items across several calls bounded by cap, never one call per concept', async () => {
		const sources = [source({ conceptIri: 'urn:c:1' }), source({ conceptIri: 'urn:c:2' }), source({ conceptIri: 'urn:c:3' })];
		const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
			const body = JSON.parse(String(init.body));
			const items = body.items.map((it: { id: string }) => ({ id: it.id, text: 'X' }));
			return okResponse(items);
		});
		// 3 concepts * 2 fields = 6 items; cap 4 -> 2 calls, not 3 (one per concept) and not 6 (one per item)
		await translateSchemeSources(fetchFn as unknown as typeof fetch, sources, 'de', 4);
		expect(fetchFn).toHaveBeenCalledTimes(2);
	});

	it('groups by each source\'s own language, issuing a separate call per distinct source language', async () => {
		const sources = [source({ conceptIri: 'urn:c:1', sourceLang: 'en' }), source({ conceptIri: 'urn:c:2', sourceLang: 'fr' })];
		const calls: string[] = [];
		const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
			calls.push(JSON.parse(String(init.body)).sourceLang);
			return okResponse([]);
		});
		await translateSchemeSources(fetchFn as unknown as typeof fetch, sources, 'de');
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(calls.sort()).toEqual(['en', 'fr']);
	});

	it('skips a source already in the target language without calling fetch for it', async () => {
		const fetchFn = vi.fn(async () => okResponse([]));
		const results = await translateSchemeSources(fetchFn as unknown as typeof fetch, [source({ sourceLang: 'de' })], 'de');
		expect(fetchFn).not.toHaveBeenCalled();
		expect(results.size).toBe(0);
	});

	it('returns an empty map and makes no call for an empty source list', async () => {
		const fetchFn = vi.fn();
		const results = await translateSchemeSources(fetchFn as unknown as typeof fetch, [], 'de');
		expect(results.size).toBe(0);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('propagates a provider error without swallowing it', async () => {
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ message: 'Translation provider error: boom' }), { status: 502 }));
		await expect(translateSchemeSources(fetchFn as unknown as typeof fetch, [source()], 'de')).rejects.toThrow(/boom/);
	});
});

describe('buildSchemeTranslationRows (STORY-673)', () => {
	it('builds one row per field that has a suggestion, with the existing value for the target language', () => {
		const c = concept({ iri: 'urn:c:1', prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Abonnent', lang: 'de' }] });
		const sources = conceptTranslationSources([c]);
		const results = new Map([
			[translationItemId('urn:c:1', 'prefLabel'), 'Kunde'],
			[translationItemId('urn:c:1', 'definition'), 'Ein Käufer.']
		]);
		const rows = buildSchemeTranslationRows([c], sources, results, 'de');
		expect(rows).toEqual([
			{ conceptIri: 'urn:c:1', conceptLabel: 'Customer', field: 'prefLabel', existing: 'Abonnent', suggestion: 'Kunde' },
			{ conceptIri: 'urn:c:1', conceptLabel: 'Customer', field: 'definition', existing: '', suggestion: 'Ein Käufer.' }
		]);
	});

	it('omits a field with no suggestion (e.g. the source was already in the target language)', () => {
		const c = concept({ iri: 'urn:c:1' });
		const sources = conceptTranslationSources([c]);
		const rows = buildSchemeTranslationRows([c], sources, new Map(), 'de');
		expect(rows).toEqual([]);
	});

	it('is empty for an empty concept list', () => {
		expect(buildSchemeTranslationRows([], [], new Map(), 'de')).toEqual([]);
	});
});
