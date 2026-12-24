import { describe, expect, it } from 'vitest';
import { resolveClassDisplay } from './class-display';
import type { Concept, LangText } from '#lib/services/skos-concept.js';

const lang = (text: string, tag: string): LangText => ({ text, lang: tag });

const concept = (prefLabels: LangText[], definitions: LangText[]): Concept =>
	({
		iri: 'c:concept',
		prefLabels,
		altLabels: [],
		hiddenLabels: [],
		definitions,
		scopeNotes: [],
		disambiguation: '',
		schemeIri: 's:scheme',
		topConcept: false,
		status: 'active',
		source: '',
		authority: '',
		replacedBy: '',
		deprecationReason: '',
		created: '',
		modified: '',
		deprecatedOn: ''
	}) as Concept;

describe('resolveClassDisplay', () => {
	it('unlinked class: displayName is cls.label, conceptDescription is null, ownDescription is cls.comment', () => {
		const result = resolveClassDisplay({ label: 'Person', comment: 'A human being' }, null, 'en');
		expect(result).toEqual({
			displayName: 'Person',
			ownDescription: 'A human being',
			conceptDescription: null
		});
	});

	it('linked concept with a prefLabel in the preferred language is used as displayName', () => {
		const c = concept([lang('Persona', 'it'), lang('Person', 'en')], []);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, 'en');
		expect(result.displayName).toBe('Person');
	});

	it('linked concept with no prefLabel in the preferred language falls back to cls.label, not the other-language label', () => {
		const c = concept([lang('Persona', 'it')], []);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, 'en');
		expect(result.displayName).toBe('Person');
	});

	it('linked concept with a definition in the preferred language is used as conceptDescription', () => {
		const c = concept([], [lang('Un essere umano', 'it'), lang('A human being', 'en')]);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, 'en');
		expect(result.conceptDescription).toBe('A human being');
	});

	it('linked concept with no definition in the preferred language falls back to primaryText', () => {
		const c = concept([], [lang('Un essere umano', 'it')]);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, 'en');
		expect(result.conceptDescription).toBe('Un essere umano');
	});

	it('linked concept with no definition in any language gives conceptDescription null', () => {
		const c = concept([], []);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, 'en');
		expect(result.conceptDescription).toBeNull();
	});

	it('with no preferredLang at all, conceptDescription equals primaryText(definitions)', () => {
		const c = concept([], [lang('Un essere umano', 'it')]);
		const result = resolveClassDisplay({ label: 'Person', comment: null }, c, undefined);
		expect(result.conceptDescription).toBe('Un essere umano');
	});

	it('ownDescription always equals cls.comment regardless of linkedConcept or preferredLang', () => {
		const c = concept([lang('Persona', 'it')], [lang('Un essere umano', 'it')]);
		expect(resolveClassDisplay({ label: 'Person', comment: 'My own comment' }, c, 'en').ownDescription).toBe(
			'My own comment'
		);
		expect(resolveClassDisplay({ label: 'Person', comment: null }, null, undefined).ownDescription).toBeNull();
	});
});
