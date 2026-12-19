/** Pure helpers behind the "Translate" action (auto-translate-voc STORY-671): merging an accepted
 *  suggestion into a `ConceptDraft` before it goes through the existing `updateConcept` save path, and
 *  picking the concept's "primary" text to send for translation. Storage/provenance is `SparqlConnector`. */
import { textIn, type Concept, type ConceptDraft, type LangText } from './skos-concept';

export type TranslatableField = 'prefLabel' | 'definition';

const FIELD_KEY: Record<TranslatableField, 'prefLabels' | 'definitions'> = {
	prefLabel: 'prefLabels',
	definition: 'definitions'
};

/** The concept's own values, stripped of the read-only/derived fields a `ConceptDraft` does not carry. */
export function conceptDraftOf(concept: Concept): ConceptDraft {
	const {
		iri: _iri,
		created: _created,
		modified: _modified,
		deprecatedOn: _deprecatedOn,
		broader: _broader,
		related: _related,
		mappings: _mappings,
		translationMarks: _translationMarks,
		...draft
	} = concept;
	return draft;
}

/** `conceptDraftOf(concept)` with `field`'s value at `lang` replaced (added if absent) with `text` —
 *  what accepting one field's translated suggestion merges before saving. */
export function withTranslatedField(concept: Concept, field: TranslatableField, lang: string, text: string): ConceptDraft {
	const draft = conceptDraftOf(concept);
	const key = FIELD_KEY[field];
	const sameLang = (v: LangText) => v.lang.trim().toLowerCase() === lang.trim().toLowerCase();
	const kept = draft[key].filter((v) => !sameLang(v));
	return { ...draft, [key]: [...kept, { text, lang }] };
}

/** `withTranslatedField`'s shape (ai-writer STORY-009), fixed to the `definition` field — what
 *  applying one of the AI concept writer's alternatives merges before saving. */
export function withAiAssistedDefinition(concept: Concept, lang: string, text: string): ConceptDraft {
	return withTranslatedField(concept, 'definition', lang, text);
}

/** The first non-empty `(text, lang)` pair in `values`, or `undefined` when every one is empty. */
export function primaryEntry(values: LangText[]): LangText | undefined {
	return values.find((v) => v.text.trim() !== '');
}

/** `preferredLang`'s own non-empty entry if `values` has one, else `primaryEntry`'s implicit "first
 *  array entry" rule — what Translate's source text/language resolves to when a scheme's deliberately
 *  chosen primary language (auto-translate-voc STORY-680) is in play. `preferredLang` empty or absent
 *  behaves exactly like `primaryEntry`. */
export function sourceEntry(values: LangText[], preferredLang?: string): LangText | undefined {
	const preferred = (preferredLang ?? '').trim().toLowerCase();
	if (preferred) {
		const text = textIn(values, preferred);
		if (text) return { text, lang: preferred };
	}
	return primaryEntry(values);
}
