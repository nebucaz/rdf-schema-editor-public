/** Pure helpers behind the bulk "Translate scheme" action (auto-translate-voc STORY-673): picking each
 *  concept's own source text and language (the same rule as the single-concept Translate action,
 *  `TranslateConceptModal`/STORY-671), batching every concept's items into `translateTexts` calls
 *  bounded by a cap, and giving each item an id that round-trips back to its concept and field. */
import { conceptTitle, textIn, type Concept } from './skos-concept';
import { sourceEntry, type TranslatableField } from './translate-concept';
import { translateTexts, type TranslationRequestItem } from './translation';

/** Mirrors the backend's `TRANSLATION_BULK_CAP` default (auto-translate-voc ADR); used when the caller
 *  passes none of its own. */
export const DEFAULT_TRANSLATION_BULK_CAP = 200;

export interface ConceptTranslationSource {
	conceptIri: string;
	/** The preferred label's language if it has one, else the definition's — same rule as
	 *  `TranslateConceptModal`'s `sourceLang`. */
	sourceLang: string;
	prefLabel?: string;
	definition?: string;
}

/** One entry per concept with a preferred label or a definition to translate; a concept with neither is
 *  left out entirely. `primaryLanguage` (the concept's scheme's deliberately chosen "master" language,
 *  auto-translate-voc STORY-680) is preferred over the implicit "first array entry" rule whenever the
 *  concept has non-empty text in it. */
export function conceptTranslationSources(concepts: Concept[], primaryLanguage?: string): ConceptTranslationSource[] {
	const sources: ConceptTranslationSource[] = [];
	for (const c of concepts) {
		const pref = sourceEntry(c.prefLabels, primaryLanguage);
		const def = sourceEntry(c.definitions, primaryLanguage);
		const prefLabel = pref?.text.trim();
		const definition = def?.text.trim();
		if (!prefLabel && !definition) continue;
		sources.push({
			conceptIri: c.iri,
			sourceLang: ((pref ?? def)?.lang ?? '').trim().toLowerCase(),
			...(prefLabel ? { prefLabel } : {}),
			...(definition ? { definition } : {})
		});
	}
	return sources;
}

/** An id that carries both the concept and the field through one `translateTexts` call, so a flat
 *  result list can be mapped back to the row it belongs to. */
export function translationItemId(conceptIri: string, field: TranslatableField): string {
	return `${conceptIri}:${field}`;
}

/** Reverses `translationItemId`; `null` for anything not shaped like one. The concept IRI may itself
 *  contain a colon, so the field suffix (one of the two known field names) is matched from the end. */
export function parseTranslationItemId(id: string): { conceptIri: string; field: TranslatableField } | null {
	for (const field of ['prefLabel', 'definition'] as const) {
		const suffix = `:${field}`;
		if (id.endsWith(suffix) && id.length > suffix.length) return { conceptIri: id.slice(0, -suffix.length), field };
	}
	return null;
}

function itemsOf(source: ConceptTranslationSource): TranslationRequestItem[] {
	const items: TranslationRequestItem[] = [];
	if (source.prefLabel) items.push({ id: translationItemId(source.conceptIri, 'prefLabel'), text: source.prefLabel });
	if (source.definition) items.push({ id: translationItemId(source.conceptIri, 'definition'), text: source.definition });
	return items;
}

function chunk<T>(list: T[], size: number): T[][] {
	if (list.length === 0) return [];
	if (size <= 0) return [list];
	const chunks: T[][] = [];
	for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
	return chunks;
}

/** Translates every source's items into `targetLang`: grouped by each source's own language (a source
 *  already in `targetLang` is skipped, never sent), then chunked to `cap` items per `translateTexts`
 *  call — as few calls as the cap allows, never one call per concept. Keyed by `translationItemId`;
 *  a provider/network error from any call propagates (nothing is written by this function either way). */
export async function translateSchemeSources(
	fetchFn: typeof fetch,
	sources: ConceptTranslationSource[],
	targetLang: string,
	cap: number = DEFAULT_TRANSLATION_BULK_CAP
): Promise<Map<string, string>> {
	const target = targetLang.trim().toLowerCase();
	const bySourceLang = new Map<string, TranslationRequestItem[]>();
	for (const source of sources) {
		if (source.sourceLang === target) continue;
		const items = itemsOf(source);
		if (items.length === 0) continue;
		const list = bySourceLang.get(source.sourceLang) ?? [];
		list.push(...items);
		bySourceLang.set(source.sourceLang, list);
	}
	const results = new Map<string, string>();
	for (const [sourceLang, items] of bySourceLang) {
		for (const group of chunk(items, cap)) {
			const translated = await translateTexts(fetchFn, group, sourceLang, target);
			for (const r of translated) results.set(r.id, r.text);
		}
	}
	return results;
}

export interface SchemeTranslationRow {
	conceptIri: string;
	conceptLabel: string;
	field: TranslatableField;
	/** The concept's existing value for the target language, `''` when it has none. */
	existing: string;
	suggestion: string;
}

/** One row per `(concept, field)` that has a suggestion in `results` — a field whose source was already
 *  in the target language (and so was never sent for translation) is left out, never shown with an
 *  empty suggestion. The existing value for `targetLang` (if any) is shown alongside, never replaced. */
export function buildSchemeTranslationRows(
	concepts: Concept[],
	sources: ConceptTranslationSource[],
	results: Map<string, string>,
	targetLang: string
): SchemeTranslationRow[] {
	const byIri = new Map(concepts.map((c) => [c.iri, c]));
	const rows: SchemeTranslationRow[] = [];
	for (const source of sources) {
		const concept = byIri.get(source.conceptIri);
		if (!concept) continue;
		for (const field of ['prefLabel', 'definition'] as const) {
			const suggestion = results.get(translationItemId(source.conceptIri, field));
			if (suggestion === undefined) continue;
			rows.push({
				conceptIri: source.conceptIri,
				conceptLabel: conceptTitle(concept),
				field,
				existing: textIn(field === 'prefLabel' ? concept.prefLabels : concept.definitions, targetLang),
				suggestion
			});
		}
	}
	return rows;
}
