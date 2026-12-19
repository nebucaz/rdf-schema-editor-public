import { describe, expect, it } from 'vitest';
import {
	COMMON_LANG_TAGS,
	CONCEPT_STATUSES,
	addAlternativeLabel,
	conceptsInScheme,
	conceptTitle,
	filterConcepts,
	isValidLangTag,
	languagesOf,
	primaryText,
	taggedTexts,
	textIn,
	schemeDisplayName,
	moveLabelToReplacement,
	type Concept,
	canTransition,
	findSimilarConcepts,
	isAiAssisted,
	isMachineTranslated,
	nextStatuses,
	normaliseLabel,
	validateConceptDraft,
	validateSchemeLangTexts,
	validateStatusChange,
	type ConceptDraft
} from './skos-concept';

const draft = (over: Partial<ConceptDraft> = {}): ConceptDraft => ({
	prefLabels: [{ text: 'Customer', lang: 'en' }],
	altLabels: [],
	hiddenLabels: [],
	definitions: [{ text: 'A party that buys goods or services.', lang: 'en' }],
	scopeNotes: [],
	disambiguation: '',
	schemeIri: '',
	topConcept: false,
	status: 'proposed',
	source: '',
	authority: '',
	replacedBy: '',
	deprecationReason: '',
	...over
});

describe('status transitions (STORY-322)', () => {
	it('lists the lifecycle in order', () => {
		expect(CONCEPT_STATUSES).toEqual(['proposed', 'approved', 'active', 'deprecated', 'retired']);
	});

	it('allows only the next step forward', () => {
		expect(canTransition('proposed', 'approved')).toBe(true);
		expect(canTransition('approved', 'active')).toBe(true);
		expect(canTransition('active', 'deprecated')).toBe(true);
		expect(canTransition('deprecated', 'retired')).toBe(true);
		expect(canTransition('proposed', 'active')).toBe(false);
		expect(canTransition('active', 'proposed')).toBe(false);
		expect(canTransition('retired', 'active')).toBe(false);
		expect(canTransition('active', 'active')).toBe(false);
	});

	it('nextStatuses returns the single allowed successor, none after retired', () => {
		expect(nextStatuses('approved')).toEqual(['active']);
		expect(nextStatuses('retired')).toEqual([]);
	});

	it('deprecating needs a reason; a replacement is optional', () => {
		expect(validateStatusChange('active', 'deprecated', { reason: '  ' })).toMatch(/reason/i);
		expect(validateStatusChange('active', 'deprecated', { reason: 'Merged into Client' })).toBeNull();
		expect(validateStatusChange('active', 'deprecated', { reason: 'Merged', replacedBy: 'not an iri' })).toMatch(/replacement/i);
		expect(validateStatusChange('active', 'deprecated', { reason: 'Merged', replacedBy: 'http://example.org/core/vocab#Client' })).toBeNull();
	});

	it('refuses an illegal jump', () => {
		expect(validateStatusChange('proposed', 'active', {})).toMatch(/proposed.*active/i);
	});

	it('other transitions need nothing extra', () => {
		expect(validateStatusChange('proposed', 'approved', {})).toBeNull();
	});
});

describe('validateConceptDraft (STORY-322)', () => {
	it('accepts a complete draft', () => {
		expect(validateConceptDraft(draft())).toEqual([]);
	});

	it('needs at least one preferred label with text', () => {
		expect(validateConceptDraft(draft({ prefLabels: [] }))).toContain('A preferred label is required');
		expect(validateConceptDraft(draft({ prefLabels: [{ text: ' ', lang: 'en' }] }))).toContain('A preferred label is required');
	});

	it('allows exactly one preferred label per language', () => {
		const errors = validateConceptDraft(
			draft({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Client', lang: 'en' }] })
		);
		expect(errors).toContain('Only one preferred label per language (en)');
		expect(
			validateConceptDraft(draft({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }))
		).toEqual([]);
	});

	it('keeps the preferred label free of parentheses; the qualifier goes in disambiguation', () => {
		expect(validateConceptDraft(draft({ prefLabels: [{ text: 'Bank (finance)', lang: 'en' }] }))).toContain(
			'Preferred label must not contain parentheses; use the disambiguation field'
		);
	});

	it('does not repeat an alternative label of the preferred label', () => {
		expect(validateConceptDraft(draft({ altLabels: [{ text: 'customer', lang: 'en' }] }))).toContain(
			'Alternative label "customer" repeats the preferred label'
		);
	});

	it('requires a definition once the concept leaves proposed', () => {
		expect(validateConceptDraft(draft({ status: 'approved', definitions: [] }))).toContain(
			'A definition is required before a concept is approved'
		);
		expect(validateConceptDraft(draft({ status: 'proposed', definitions: [] }))).toEqual([]);
	});

	it('does not touch the one-preferred-label rule when notations are present (STORY-406)', () => {
		expect(validateConceptDraft(draft({ notation: ['A1', 'B2'] }))).toEqual([]);
		expect(validateConceptDraft(draft({ notation: ['A1'], prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Client', lang: 'en' }] }))).toContain(
			'Only one preferred label per language (en)'
		);
	});

	it('a top concept needs a scheme', () => {
		expect(validateConceptDraft(draft({ topConcept: true, schemeIri: '' }))).toContain('A top concept needs a scheme');
	});
});

describe('duplicate and variant check (STORY-322, book p. 51)', () => {
	const existing = [
		{ iri: 'urn:c:1', prefLabels: [{ text: 'Customer', lang: 'en' }], altLabels: [{ text: 'Client', lang: 'en' }] },
		{ iri: 'urn:c:2', prefLabels: [{ text: 'Invoice', lang: 'en' }], altLabels: [] },
		{ iri: 'urn:c:3', prefLabels: [{ text: 'Product line', lang: 'en' }], altLabels: [] }
	];

	it('normalises case, accents, whitespace and punctuation', () => {
		expect(normaliseLabel('  Café  Latté! ')).toBe('cafe latte');
	});

	it('finds an equal preferred label', () => {
		expect(findSimilarConcepts('customer', existing)).toEqual([
			{ iri: 'urn:c:1', match: 'equal', via: 'preferred', label: 'Customer' }
		]);
	});

	it('finds an equal alternative label and says so', () => {
		expect(findSimilarConcepts('Client', existing)).toEqual([
			{ iri: 'urn:c:1', match: 'equal', via: 'alternative', label: 'Client' }
		]);
	});

	it('finds near labels: plural, one typo, word order', () => {
		expect(findSimilarConcepts('Customers', existing).map((m) => [m.iri, m.match])).toEqual([['urn:c:1', 'similar']]);
		expect(findSimilarConcepts('Invoise', existing).map((m) => m.iri)).toEqual(['urn:c:2']);
		expect(findSimilarConcepts('line product', existing).map((m) => m.iri)).toEqual(['urn:c:3']);
	});

	it('does not match unrelated labels or very short ones loosely', () => {
		expect(findSimilarConcepts('Warehouse', existing)).toEqual([]);
		expect(findSimilarConcepts('Cat', [{ iri: 'urn:c:9', prefLabels: [{ text: 'Car', lang: 'en' }], altLabels: [] }])).toEqual([]);
		expect(findSimilarConcepts('  ', existing)).toEqual([]);
	});

	it('can ignore the concept being edited', () => {
		expect(findSimilarConcepts('Customer', existing, { ignoreIri: 'urn:c:1' })).toEqual([]);
	});

	it('lists equal matches before similar ones', () => {
		const list = [
			{ iri: 'urn:a', prefLabels: [{ text: 'Customers', lang: 'en' }], altLabels: [] },
			{ iri: 'urn:b', prefLabels: [{ text: 'Customer', lang: 'en' }], altLabels: [] }
		];
		expect(findSimilarConcepts('Customer', list).map((m) => m.iri)).toEqual(['urn:b', 'urn:a']);
	});
});

describe('concept list helpers (STORY-323)', () => {
	const base = (over: Partial<Concept>): Concept => ({
		...draft(),
		iri: 'urn:c',
		created: '',
		modified: '',
		deprecatedOn: '',
		...over
	});
	const list = [
		base({ iri: 'urn:1', prefLabels: [{ text: 'Customer', lang: 'en' }], altLabels: [{ text: 'Client', lang: 'en' }], status: 'active', schemeIri: 'urn:s1' }),
		base({ iri: 'urn:2', prefLabels: [{ text: 'Invoice', lang: 'en' }], definitions: [{ text: 'A bill for a customer order', lang: 'en' }], status: 'proposed', schemeIri: 'urn:s2' }),
		base({ iri: 'urn:3', prefLabels: [{ text: 'Café', lang: 'en' }], status: 'active', schemeIri: 'urn:s2' })
	];

	it('filters by search over labels, alternative labels and definition, ignoring case and accents', () => {
		expect(filterConcepts(list, { search: 'client' }).map((c) => c.iri)).toEqual(['urn:1']);
		expect(filterConcepts(list, { search: 'CUSTOMER' }).map((c) => c.iri)).toEqual(['urn:1', 'urn:2']);
		expect(filterConcepts(list, { search: 'cafe' }).map((c) => c.iri)).toEqual(['urn:3']);
	});

	it('finds a concept by its notation (STORY-406)', () => {
		const coded = [...list, base({ iri: 'urn:4', prefLabels: [{ text: 'Warehouse', lang: 'en' }], notation: ['WH-01'] })];
		expect(filterConcepts(coded, { search: 'wh-01' }).map((c) => c.iri)).toEqual(['urn:4']);
	});

	it('filters by status and scheme and combines the filters', () => {
		expect(filterConcepts(list, { status: 'active' }).map((c) => c.iri)).toEqual(['urn:1', 'urn:3']);
		expect(filterConcepts(list, { schemeIri: 'urn:s2' }).map((c) => c.iri)).toEqual(['urn:2', 'urn:3']);
		expect(filterConcepts(list, { status: 'active', schemeIri: 'urn:s2' }).map((c) => c.iri)).toEqual(['urn:3']);
		expect(filterConcepts(list, {})).toHaveLength(3);
	});

	it('conceptTitle shows the preferred label with its qualifier', () => {
		expect(conceptTitle(base({ prefLabels: [{ text: 'Bank', lang: 'en' }], disambiguation: 'finance' }))).toBe('Bank (finance)');
		expect(conceptTitle(base({ prefLabels: [{ text: 'Bank', lang: 'en' }], disambiguation: '' }))).toBe('Bank');
		expect(conceptTitle(base({ prefLabels: [] }))).toBe('(no label)');
	});

	it('moveLabelToReplacement adds the old preferred label as a hidden label on the replacement', () => {
		const old = base({ prefLabels: [{ text: 'Client', lang: 'en' }] });
		const replacement = base({ iri: 'urn:r', prefLabels: [{ text: 'Customer', lang: 'en' }] });
		const moved = moveLabelToReplacement(old, replacement);
		expect(moved?.hiddenLabels).toEqual([{ text: 'Client', lang: 'en' }]);
		expect(moved?.prefLabels).toEqual(replacement.prefLabels);
	});

	it('moveLabelToReplacement does nothing when the replacement already carries the label', () => {
		const old = base({ prefLabels: [{ text: 'Client', lang: 'en' }] });
		expect(moveLabelToReplacement(old, base({ iri: 'urn:r', altLabels: [{ text: 'client', lang: 'en' }] }))).toBeNull();
		expect(moveLabelToReplacement(old, base({ iri: 'urn:r', hiddenLabels: [{ text: 'Client', lang: 'en' }] }))).toBeNull();
	});

	it('addAlternativeLabel appends a label once', () => {
		const c = base({ altLabels: [{ text: 'Client', lang: 'en' }] });
		expect(addAlternativeLabel(c, 'Buyer', 'en').altLabels).toEqual([{ text: 'Client', lang: 'en' }, { text: 'Buyer', lang: 'en' }]);
		expect(addAlternativeLabel(c, ' client ', 'en').altLabels).toEqual(c.altLabels);
	});
});

describe('schemeDisplayName (STORY-444)', () => {
	const scheme = (over: object) => ({ iri: 'http://x.org/core/vocab#Glossary', name: [], description: [], scope: { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' }, ...over });
	it('prefers the name', () => {
		expect(schemeDisplayName(scheme({ name: [{ text: 'Glossary', lang: '' }] }))).toBe('Glossary');
	});
	it('falls back to the Dublin Core title', () => {
		const metadata = { title: 'Business glossary', creator: '', publisher: '', rights: '', modified: '' };
		expect(schemeDisplayName(scheme({ metadata }))).toBe('Business glossary');
	});
	it('falls back to the local name after # or the last /', () => {
		expect(schemeDisplayName(scheme({}))).toBe('Glossary');
		expect(schemeDisplayName(scheme({ iri: 'http://x.org/schemes/Products' }))).toBe('Products');
		expect(schemeDisplayName(scheme({ iri: 'http://x.org/schemes/Products/' }))).toBe('Products');
	});
	it('treats whitespace as empty and never returns an empty string for an IRI', () => {
		expect(schemeDisplayName(scheme({ name: [{ text: '  ', lang: '' }] }))).toBe('Glossary');
		expect(schemeDisplayName(scheme({ iri: '' }))).toBe('');
		expect(schemeDisplayName(scheme({ iri: 'urn:scheme' }))).toBe('urn:scheme');
	});
	it('prefers the given language, falling back to the first non-empty text', () => {
		const multi = scheme({ name: [{ text: 'Glossar', lang: 'de' }, { text: 'Glossary', lang: 'en' }] });
		expect(schemeDisplayName(multi, 'en')).toBe('Glossary');
		expect(schemeDisplayName(multi, 'fr')).toBe('Glossar');
	});
});

describe('validateSchemeLangTexts (STORY-620)', () => {
	it('allows an empty scheme', () => {
		expect(validateSchemeLangTexts([], [])).toEqual([]);
	});
	it('rejects an invalid language tag on either field', () => {
		expect(validateSchemeLangTexts([{ text: 'Glossary', lang: '??' }], [])).toEqual(['Invalid language tag "??"']);
		expect(validateSchemeLangTexts([], [{ text: 'Terms', lang: '??' }])).toEqual(['Invalid language tag "??"']);
	});
	it('rejects two names (or descriptions) for the same language', () => {
		const name = [{ text: 'Glossary', lang: 'en' }, { text: 'Lexicon', lang: 'en' }];
		expect(validateSchemeLangTexts(name, [])).toEqual(['Only one name per language (en)']);
		const description = [{ text: 'A', lang: '' }, { text: 'B', lang: '' }];
		expect(validateSchemeLangTexts([], description)).toEqual(['Only one description per language (none)']);
	});
});

describe('language tags and per-language text (STORY-479)', () => {
	it('validates tags: BCP 47 shape, empty means no language', () => {
		for (const ok of ['', 'en', 'de-CH', 'zh-Hant-TW']) expect(isValidLangTag(ok)).toBe(true);
		for (const bad of ['e n', 'en_US', '-en', 'en-', '123', 'toolongtagx']) expect(isValidLangTag(bad)).toBe(false);
	});

	it('textIn finds a language case-insensitively and ignores empty text', () => {
		const v = [{ text: 'Kunde', lang: 'de' }, { text: ' ', lang: 'fr' }];
		expect(textIn(v, 'DE')).toBe('Kunde');
		expect(textIn(v, 'fr')).toBe('');
		expect(textIn(v, 'it')).toBe('');
	});

	it('primaryText prefers the language, else the first non-empty', () => {
		const v = [{ text: '', lang: 'en' }, { text: 'Kunde', lang: 'de' }, { text: 'Client', lang: 'fr' }];
		expect(primaryText(v, 'fr')).toBe('Client');
		expect(primaryText(v, 'en')).toBe('Kunde');
		expect(primaryText(v)).toBe('Kunde');
		expect(primaryText([])).toBe('');
	});

	it('languagesOf is the sorted union of tags over labels, definitions and scope notes', () => {
		const c = draft({
			prefLabels: [{ text: 'a', lang: 'en' }],
			altLabels: [{ text: 'b', lang: 'de' }],
			definitions: [{ text: 'd', lang: 'fr' }, { text: '', lang: 'it' }],
			scopeNotes: [{ text: 's', lang: 'en' }]
		});
		expect(languagesOf(c)).toEqual(['de', 'en', 'fr']);
	});

	it('offers common tags for a datalist', () => {
		expect(COMMON_LANG_TAGS).toContain('en');
		expect(COMMON_LANG_TAGS.every(isValidLangTag)).toBe(true);
	});

	it('reports an invalid tag on any text field', () => {
		expect(validateConceptDraft(draft({ prefLabels: [{ text: 'Customer', lang: 'e n' }] }))).toContain('Invalid language tag "e n"');
		expect(validateConceptDraft(draft({ definitions: [{ text: 'd', lang: 'en_US' }] }))).toContain('Invalid language tag "en_US"');
	});

	it('reports a second definition or scope note in the same language', () => {
		const dup = [{ text: 'a', lang: 'en' }, { text: 'b', lang: 'EN' }];
		expect(validateConceptDraft(draft({ definitions: dup }))).toContain('Only one definition per language (en)');
		expect(validateConceptDraft(draft({ scopeNotes: dup }))).toContain('Only one scope note per language (en)');
		expect(validateConceptDraft(draft({ definitions: [{ text: 'a', lang: 'en' }, { text: 'b', lang: 'de' }] }))).toEqual([]);
	});

	it('still allows one preferred label per language only', () => {
		const errors = validateConceptDraft(draft({ prefLabels: [{ text: 'A', lang: 'en' }, { text: 'B', lang: 'en' }] }));
		expect(errors).toContain('Only one preferred label per language (en)');
	});

	it('compares an alternative label with the preferred label of its own language', () => {
		const prefs = [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }];
		expect(validateConceptDraft(draft({ prefLabels: prefs, altLabels: [{ text: 'Kunde', lang: 'en' }] }))).toEqual([]);
		expect(validateConceptDraft(draft({ prefLabels: prefs, altLabels: [{ text: 'kunde', lang: 'de' }] }))).toContain(
			'Alternative label "kunde" repeats the preferred label'
		);
	});

	it('validates untagged data as before', () => {
		expect(validateConceptDraft(draft({ prefLabels: [{ text: 'Customer', lang: '' }], definitions: [{ text: 'd', lang: '' }] }))).toEqual([]);
	});
});

describe('taggedTexts (STORY-484)', () => {
	it('shows every text with its language and skips empty ones', () => {
		expect(taggedTexts([{ text: 'A buyer.', lang: 'en' }, { text: ' ', lang: 'fr' }, { text: 'Ein Käufer.', lang: 'de' }])).toEqual([
			'A buyer. (en)',
			'Ein Käufer. (de)'
		]);
	});

	it('leaves an untagged text bare', () => {
		expect(taggedTexts([{ text: 'Plain', lang: '' }])).toEqual(['Plain']);
	});
});

describe('isMachineTranslated (STORY-670)', () => {
	const concept = (over: Partial<Concept> = {}): Concept => ({
		...draft(),
		iri: 'http://x/vocab#C',
		created: '',
		modified: '',
		deprecatedOn: '',
		...over
	});

	it('reflects exactly the stored marks', () => {
		const c = concept({
			translationMarks: [{ field: 'prefLabel', lang: 'de', provider: 'DeepL', at: '2026-12-17T10:00:00Z' }]
		});
		expect(isMachineTranslated(c, 'prefLabel', 'de')).toBe(true);
	});

	it('has no false positive for a language/field never translated', () => {
		const c = concept({
			translationMarks: [{ field: 'prefLabel', lang: 'de', provider: 'DeepL', at: '2026-12-17T10:00:00Z' }]
		});
		expect(isMachineTranslated(c, 'prefLabel', 'fr')).toBe(false);
		expect(isMachineTranslated(c, 'definition', 'de')).toBe(false);
	});

	it('is false when the concept has no translation marks at all', () => {
		expect(isMachineTranslated(concept(), 'prefLabel', 'de')).toBe(false);
	});
});

describe('isAiAssisted (ai-writer STORY-005)', () => {
	const concept = (over: Partial<Concept> = {}): Concept => ({
		...draft(),
		iri: 'http://x/vocab#C',
		created: '',
		modified: '',
		deprecatedOn: '',
		...over
	});

	it('reflects exactly the stored marks', () => {
		const c = concept({
			aiAssistMarks: [{ field: 'definition', lang: 'de', provider: 'Claude', at: '2026-12-19T10:00:00Z' }]
		});
		expect(isAiAssisted(c, 'definition', 'de')).toBe(true);
	});

	it('has no false positive for a language/field never ai-assisted', () => {
		const c = concept({
			aiAssistMarks: [{ field: 'definition', lang: 'de', provider: 'Claude', at: '2026-12-19T10:00:00Z' }]
		});
		expect(isAiAssisted(c, 'definition', 'fr')).toBe(false);
		expect(isAiAssisted(c, 'prefLabel', 'de')).toBe(false);
	});

	it('is false when the concept has no ai-assist marks at all', () => {
		expect(isAiAssisted(concept(), 'definition', 'de')).toBe(false);
	});

	it('never reads a translation mark as an ai-assist mark', () => {
		const c = concept({
			translationMarks: [{ field: 'definition', lang: 'de', provider: 'DeepL', at: '2026-12-19T10:00:00Z' }]
		});
		expect(isAiAssisted(c, 'definition', 'de')).toBe(false);
	});
});

describe('conceptsInScheme (STORY-672)', () => {
	const concept = (iri: string, schemeIri: string): Concept => ({
		...draft({ schemeIri }),
		iri,
		created: '',
		modified: '',
		deprecatedOn: ''
	});

	it('returns an empty array for an empty concept list', () => {
		expect(conceptsInScheme([], 'http://x/vocab#Scheme')).toEqual([]);
	});

	it('returns only the concepts whose schemeIri matches, in input order', () => {
		const a = concept('http://x/vocab#A', 'http://x/vocab#S1');
		const b = concept('http://x/vocab#B', 'http://x/vocab#S2');
		const c = concept('http://x/vocab#C', 'http://x/vocab#S1');
		expect(conceptsInScheme([a, b, c], 'http://x/vocab#S1')).toEqual([a, c]);
	});

	it('returns an empty array when nothing matches', () => {
		const a = concept('http://x/vocab#A', 'http://x/vocab#S1');
		expect(conceptsInScheme([a], 'http://x/vocab#S2')).toEqual([]);
	});

	it('never includes a schemeless concept, even when asked for an empty schemeIri', () => {
		const schemeless = concept('http://x/vocab#A', '');
		expect(conceptsInScheme([schemeless], '')).toEqual([]);
		expect(conceptsInScheme([schemeless], 'http://x/vocab#S1')).toEqual([]);
	});
});
