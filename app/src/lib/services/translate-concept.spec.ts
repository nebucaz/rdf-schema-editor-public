import { describe, expect, it } from 'vitest';
import { conceptDraftOf, primaryEntry, sourceEntry, withAiAssistedDefinition, withTranslatedField } from './translate-concept';
import type { Concept } from './skos-concept';

const concept = (over: Partial<Concept> = {}): Concept => ({
	iri: 'urn:c:1',
	prefLabels: [{ text: 'Customer', lang: 'en' }],
	altLabels: [{ text: 'Client', lang: 'en' }],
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
	created: '2026-11-01',
	modified: '2026-11-01',
	deprecatedOn: '',
	broader: ['urn:c:parent'],
	related: ['urn:c:sibling'],
	mappings: [{ kind: 'exactMatch', target: 'urn:ext:1' }],
	translationMarks: [{ field: 'prefLabel', lang: 'en', provider: 'x', at: '2026-01-01T00:00:00Z' }],
	...over
});

describe('conceptDraftOf (STORY-671)', () => {
	it('strips the read-only/derived fields a ConceptDraft does not carry', () => {
		const draft = conceptDraftOf(concept());
		expect(draft).not.toHaveProperty('iri');
		expect(draft).not.toHaveProperty('created');
		expect(draft).not.toHaveProperty('modified');
		expect(draft).not.toHaveProperty('deprecatedOn');
		expect(draft).not.toHaveProperty('broader');
		expect(draft).not.toHaveProperty('related');
		expect(draft).not.toHaveProperty('mappings');
		expect(draft).not.toHaveProperty('translationMarks');
		expect(draft.prefLabels).toEqual([{ text: 'Customer', lang: 'en' }]);
	});
});

describe('withTranslatedField (STORY-671)', () => {
	it('adds the field at a language the concept does not have yet', () => {
		const draft = withTranslatedField(concept(), 'prefLabel', 'de', 'Kunde');
		expect(draft.prefLabels).toEqual([
			{ text: 'Customer', lang: 'en' },
			{ text: 'Kunde', lang: 'de' }
		]);
	});

	it('replaces, never duplicates, an existing value at that language', () => {
		const withGerman = concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }, { text: 'Alt.', lang: 'de' }] });
		const draft = withTranslatedField(withGerman, 'definition', 'de', 'Eine Partei, die Waren kauft.');
		expect(draft.definitions).toEqual([
			{ text: 'A party that buys goods.', lang: 'en' },
			{ text: 'Eine Partei, die Waren kauft.', lang: 'de' }
		]);
	});

	it('leaves the other field and every non-language-specific field untouched', () => {
		const draft = withTranslatedField(concept(), 'prefLabel', 'de', 'Kunde');
		expect(draft.definitions).toEqual([{ text: 'A party that buys goods.', lang: 'en' }]);
		expect(draft.schemeIri).toBe('urn:s:1');
	});
});

describe('withAiAssistedDefinition (ai-writer STORY-009)', () => {
	it('adds the definition at a language the concept does not have yet', () => {
		const draft = withAiAssistedDefinition(concept(), 'de', 'Eine Partei, die Waren kauft.');
		expect(draft.definitions).toEqual([
			{ text: 'A party that buys goods.', lang: 'en' },
			{ text: 'Eine Partei, die Waren kauft.', lang: 'de' }
		]);
	});

	it('replaces, never duplicates, an existing definition at that language', () => {
		const draft = withAiAssistedDefinition(concept(), 'en', 'A party that purchases goods or services.');
		expect(draft.definitions).toEqual([{ text: 'A party that purchases goods or services.', lang: 'en' }]);
	});

	it('leaves every other field untouched', () => {
		const draft = withAiAssistedDefinition(concept(), 'de', 'Eine Partei.');
		expect(draft.prefLabels).toEqual([{ text: 'Customer', lang: 'en' }]);
		expect(draft.schemeIri).toBe('urn:s:1');
	});
});

describe('primaryEntry (STORY-671)', () => {
	it('returns the first non-empty entry', () => {
		expect(primaryEntry([{ text: ' ', lang: 'fr' }, { text: 'Customer', lang: 'en' }])).toEqual({ text: 'Customer', lang: 'en' });
	});

	it('returns undefined when every entry is empty', () => {
		expect(primaryEntry([{ text: ' ', lang: 'fr' }])).toBeUndefined();
		expect(primaryEntry([])).toBeUndefined();
	});
});

describe('sourceEntry (auto-translate-voc STORY-680)', () => {
	const values = [{ text: 'Kunde', lang: 'de' }, { text: 'Customer', lang: 'en' }];

	it('prefers the preferred language\'s own entry over the first array entry', () => {
		expect(sourceEntry(values, 'en')).toEqual({ text: 'Customer', lang: 'en' });
	});

	it('falls back to primaryEntry when the preferred language has no text', () => {
		expect(sourceEntry(values, 'fr')).toEqual({ text: 'Kunde', lang: 'de' });
	});

	it('falls back to primaryEntry when no preferred language is given', () => {
		expect(sourceEntry(values)).toEqual({ text: 'Kunde', lang: 'de' });
		expect(sourceEntry(values, '')).toEqual({ text: 'Kunde', lang: 'de' });
	});

	it('is case-insensitive for the preferred language', () => {
		expect(sourceEntry(values, 'EN')).toEqual({ text: 'Customer', lang: 'en' });
	});

	it('returns undefined when there is nothing at all', () => {
		expect(sourceEntry([], 'en')).toBeUndefined();
	});
});
