import { afterEach, describe, expect, it, vi } from 'vitest';
import { SparqlConnector } from './sparql-connector';
import type { ConceptDraft } from './skos-concept';
import { namespaceGraphs } from '#lib/config.js';
import {
	CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI,
	BUSINESS_UNIT_CLASS_IRI,
	CONCEPT_AUTHORITY_PREDICATE_IRI,
	CONCEPT_STATUS_PREDICATE_IRI,
	NAMESPACE_VOCABULARY_PREDICATE_IRI,
	SCHEME_PURPOSE_PREDICATE_IRI,
	SCHEME_DECISIONS_PREDICATE_IRI,
	SCHEME_OUT_OF_SCOPE_PREDICATE_IRI,
	SCHEME_STAKEHOLDERS_PREDICATE_IRI,
	PRIMARY_LANGUAGE_PREDICATE_IRI,
	SKOS,
	conceptIri,
	conceptSchemeIri,
	TRANSLATION_PREDICATE_IRI,
	TRANSLATION_FIELD_PREDICATE_IRI,
	TRANSLATION_LANG_PREDICATE_IRI,
	TRANSLATION_PROVIDER_PREDICATE_IRI,
	TRANSLATION_AT_PREDICATE_IRI,
	AI_ASSIST_PREDICATE_IRI,
	AI_ASSIST_FIELD_PREDICATE_IRI,
	AI_ASSIST_LANG_PREDICATE_IRI,
	AI_ASSIST_PROVIDER_PREDICATE_IRI,
	AI_ASSIST_AT_PREDICATE_IRI
} from '#lib/utils/iri.js';

const CORE = 'http://example.org/core';
const VOCAB = namespaceGraphs(CORE, { vocab: true }).vocab!;

const draft: ConceptDraft = {
	prefLabels: [{ text: 'Bank', lang: 'en' }],
	altLabels: [{ text: 'Credit "institution"', lang: 'en' }],
	hiddenLabels: [],
	definitions: [{ text: 'A financial institution.', lang: '' }],
	scopeNotes: [],
	disambiguation: 'finance',
	schemeIri: `${VOCAB}#GlossaryScheme`,
	topConcept: true,
	status: 'proposed',
	source: 'ISO 704',
	authority: 'Data Office',
	replacedBy: '',
	deprecationReason: ''
};

type Row = Record<string, { type?: string; value: string } | undefined>;

function mockFetch(
	fixture: {
		exists?: boolean;
		select?: (q: string) => Row[] | undefined;
	} = {}
) {
	const updates: string[] = [];
	const queries: string[] = [];
	const fn = vi.fn(async (_url: string, opts: { body: string }) => {
		const body = JSON.parse(opts.body);
		if (body.update !== undefined) {
			updates.push(body.update);
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}
		const q: string = body.query;
		queries.push(q);
		if (q.includes('ASK')) return new Response(JSON.stringify({ head: {}, boolean: fixture.exists ?? false }), { status: 200 });
		return new Response(
			JSON.stringify({ head: { vars: [] }, results: { bindings: fixture.select?.(q) ?? [] } }),
			{ status: 200 }
		);
	});
	return { fn, updates, queries };
}

const connector = () => new SparqlConnector('/api/sparql');

describe('concept IRIs (STORY-322)', () => {
	it('mints from the preferred label plus the qualifier, in the vocab graph', () => {
		expect(conceptIri('Bank', 'finance', CORE)).toBe(`${VOCAB}#BankFinance`);
		expect(conceptIri('Customer', '', CORE)).toBe(`${VOCAB}#Customer`);
		expect(conceptSchemeIri('Business glossary', CORE)).toBe(`${VOCAB}#BusinessGlossaryScheme`);
	});
});

describe('SparqlConnector — vocabulary namespace lookup (STORY-322, plural STORY-632)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('returns every marked namespace, or [] when none is marked', async () => {
		const { fn, queries } = mockFetch({ select: () => [{ ns: { value: CORE } }] });
		vi.stubGlobal('fetch', fn);
		expect(await connector().fetchVocabularyNamespaces()).toEqual([CORE]);
		expect(queries[0]).toContain(NAMESPACE_VOCABULARY_PREDICATE_IRI);
		expect(queries[0]).not.toContain('LIMIT 1');

		vi.stubGlobal('fetch', mockFetch().fn);
		expect(await connector().fetchVocabularyNamespaces()).toEqual([]);
	});

	it('returns more than one base IRI when more than one namespace carries the marker (STORY-632)', async () => {
		const govBase = 'http://example.org/gov';
		const { fn } = mockFetch({ select: () => [{ ns: { value: CORE } }, { ns: { value: govBase } }] });
		vi.stubGlobal('fetch', fn);
		expect(await connector().fetchVocabularyNamespaces()).toEqual([CORE, govBase]);
	});
});

describe('SparqlConnector — concept schemes (STORY-322, language STORY-620)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('insertConceptScheme writes skos:prefLabel per language and rdfs:comment per language to the vocab graph', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		const iri = await connector().insertConceptScheme(CORE, {
			name: [{ text: 'Business "glossary"', lang: 'en' }, { text: 'Geschäftsglossar', lang: 'de' }],
			description: [{ text: 'Terms', lang: 'en' }]
		});
		expect(iri).toBe(conceptSchemeIri('Business "glossary"', CORE));
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`GRAPH <${VOCAB}>`);
		expect(updates[0]).toContain(`<${iri}> a <${SKOS.ConceptScheme}>`);
		expect(updates[0]).toContain(`<${SKOS.prefLabel}> "Business \\"glossary\\""@en`);
		expect(updates[0]).toContain(`<${SKOS.prefLabel}> "Geschäftsglossar"@de`);
		expect(updates[0]).toContain('rdfs:comment "Terms"@en');
		expect(updates[0]).not.toContain('rdfs:label');
	});

	it('insertConceptScheme refuses an existing scheme', async () => {
		vi.stubGlobal('fetch', mockFetch({ exists: true }).fn);
		await expect(
			connector().insertConceptScheme(CORE, { name: [{ text: 'Glossary', lang: '' }], description: [] })
		).rejects.toThrow(/already exists/);
	});

	it('insertConceptScheme refuses an empty name and an invalid language tag', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().insertConceptScheme(CORE, { name: [], description: [] })).rejects.toThrow(/must not be empty/);
		await expect(
			connector().insertConceptScheme(CORE, { name: [{ text: 'Glossary', lang: '??' }], description: [] })
		).rejects.toThrow(/Invalid language tag/);
	});

	it('fetchConceptSchemes reads skos:prefLabel (every language) and rdfs:comment in one query', async () => {
		const { fn, queries } = mockFetch({
			select: () => [
				{ s: { value: `${VOCAB}#GlossaryScheme` }, p: { value: SKOS.prefLabel }, o: { value: 'Glossary', type: 'literal' }, lang: { value: 'en' } },
				{ s: { value: `${VOCAB}#GlossaryScheme` }, p: { value: SKOS.prefLabel }, o: { value: 'Glossar', type: 'literal' }, lang: { value: 'de' } },
				{ s: { value: `${VOCAB}#GlossaryScheme` }, p: { value: 'http://www.w3.org/2000/01/rdf-schema#comment' }, o: { value: 'Terms', type: 'literal' }, lang: { value: '' } }
			]
		});
		vi.stubGlobal('fetch', fn);
		expect(await connector().fetchConceptSchemes(CORE)).toEqual([
			{
				iri: `${VOCAB}#GlossaryScheme`,
				name: [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }],
				description: [{ text: 'Terms', lang: '' }],
				scope: { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' },
				metadata: { title: '', creator: '', publisher: '', rights: '', modified: '' }
			}
		]);
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain(`FROM <${VOCAB}>`);
	});

	it('fetchConceptSchemes falls back to a legacy rdfs:label (as a single untagged value) when no skos:prefLabel exists', async () => {
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ s: { value: `${VOCAB}#Old` }, p: { value: 'http://www.w3.org/2000/01/rdf-schema#label' }, o: { value: 'Old scheme', type: 'literal' }, lang: { value: '' } }
			]
		}).fn);
		const [s] = await connector().fetchConceptSchemes(CORE);
		expect(s.name).toEqual([{ text: 'Old scheme', lang: '' }]);
	});

	it('fetchConceptSchemes prefers skos:prefLabel over a legacy rdfs:label when both are present', async () => {
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ s: { value: `${VOCAB}#Both` }, p: { value: SKOS.prefLabel }, o: { value: 'New name', type: 'literal' }, lang: { value: 'en' } },
				{ s: { value: `${VOCAB}#Both` }, p: { value: 'http://www.w3.org/2000/01/rdf-schema#label' }, o: { value: 'Legacy name', type: 'literal' }, lang: { value: '' } }
			]
		}).fn);
		const [s] = await connector().fetchConceptSchemes(CORE);
		expect(s.name).toEqual([{ text: 'New name', lang: 'en' }]);
	});

	it('updateConceptSchemeName replaces every skos:prefLabel in one request, leaving a legacy rdfs:label untouched', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		const scheme = `${VOCAB}#GlossaryScheme`;
		await connector().updateConceptSchemeName(CORE, scheme, [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }]);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`DELETE WHERE { GRAPH <${VOCAB}> { <${scheme}> <${SKOS.prefLabel}> ?old`);
		expect(updates[0]).toContain(`<${SKOS.prefLabel}> "Glossary"@en`);
		expect(updates[0]).toContain(`<${SKOS.prefLabel}> "Glossar"@de`);
		expect(updates[0]).not.toContain('rdfs:label');
	});

	it('updateConceptSchemeName refuses an unknown scheme and an invalid language tag', async () => {
		const scheme = `${VOCAB}#Unknown`;
		vi.stubGlobal('fetch', mockFetch({ exists: false }).fn);
		await expect(connector().updateConceptSchemeName(CORE, scheme, [{ text: 'X', lang: '' }])).rejects.toThrow(/not found/i);
		vi.stubGlobal('fetch', mockFetch({ exists: true }).fn);
		await expect(connector().updateConceptSchemeName(CORE, scheme, [{ text: 'X', lang: '??' }])).rejects.toThrow(/Invalid language tag/);
	});

	it('updateConceptSchemeDescription replaces every rdfs:comment in one request', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		const scheme = `${VOCAB}#GlossaryScheme`;
		await connector().updateConceptSchemeDescription(CORE, scheme, [{ text: 'Terms', lang: 'en' }]);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`DELETE WHERE { GRAPH <${VOCAB}> { <${scheme}> rdfs:comment ?old`);
		expect(updates[0]).toContain('rdfs:comment "Terms"@en');
	});
});

describe('SparqlConnector — scheme primary language (auto-translate-voc STORY-680)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const scheme = `${VOCAB}#GlossaryScheme`;

	it('insertConceptScheme writes rse:primaryLanguage when given one', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConceptScheme(CORE, { name: [{ text: 'Glossary', lang: '' }], description: [], primaryLanguage: 'EN' });
		expect(updates[0]).toContain(`<${PRIMARY_LANGUAGE_PREDICATE_IRI}> "en"`);
	});

	it('insertConceptScheme writes no rse:primaryLanguage when none is given', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConceptScheme(CORE, { name: [{ text: 'Glossary', lang: '' }], description: [] });
		expect(updates[0]).not.toContain(PRIMARY_LANGUAGE_PREDICATE_IRI);
	});

	it('insertConceptScheme refuses an invalid primary language tag', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(
			connector().insertConceptScheme(CORE, { name: [{ text: 'Glossary', lang: '' }], description: [], primaryLanguage: '??' })
		).rejects.toThrow(/Invalid language tag/);
	});

	it('fetchConceptSchemes reads rse:primaryLanguage, and it is absent when the scheme has none', async () => {
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ s: { value: scheme }, p: { value: SKOS.prefLabel }, o: { value: 'Glossary' } },
				{ s: { value: scheme }, p: { value: PRIMARY_LANGUAGE_PREDICATE_IRI }, o: { value: 'en' } }
			]
		}).fn);
		const [s] = await connector().fetchConceptSchemes(CORE);
		expect(s.primaryLanguage).toBe('en');

		vi.stubGlobal('fetch', mockFetch({ select: () => [{ s: { value: scheme }, p: { value: SKOS.prefLabel }, o: { value: 'Glossary' } }] }).fn);
		const [s2] = await connector().fetchConceptSchemes(CORE);
		expect(s2.primaryLanguage).toBeUndefined();
	});

	it('updateConceptSchemePrimaryLanguage replaces the single triple, lower-cased', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConceptSchemePrimaryLanguage(CORE, scheme, 'DE');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`DELETE WHERE { GRAPH <${VOCAB}> { <${scheme}> <${PRIMARY_LANGUAGE_PREDICATE_IRI}> ?old`);
		expect(updates[0]).toContain(`<${PRIMARY_LANGUAGE_PREDICATE_IRI}> "de"`);
	});

	it('updateConceptSchemePrimaryLanguage with an empty tag only clears it', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConceptSchemePrimaryLanguage(CORE, scheme, '');
		expect(updates[0]).toContain('DELETE WHERE');
		expect(updates[0]).not.toContain('INSERT DATA');
	});

	it('updateConceptSchemePrimaryLanguage refuses an invalid tag and an unknown scheme', async () => {
		vi.stubGlobal('fetch', mockFetch({ exists: true }).fn);
		await expect(connector().updateConceptSchemePrimaryLanguage(CORE, scheme, '??')).rejects.toThrow(/Invalid language tag/);
		vi.stubGlobal('fetch', mockFetch({ exists: false }).fn);
		await expect(connector().updateConceptSchemePrimaryLanguage(CORE, scheme, 'en')).rejects.toThrow(/not found/i);
	});
});

describe('SparqlConnector — scheme scope record (STORY-323, book p. 22)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const scheme = `${VOCAB}#GlossaryScheme`;

	it('fetchConceptSchemes reads the scope fields', async () => {
		const { fn } = mockFetch({
			select: () => [
				{ s: { value: scheme }, p: { value: SKOS.prefLabel }, o: { value: 'Glossary' } },
				{ s: { value: scheme }, p: { value: SCHEME_PURPOSE_PREDICATE_IRI }, o: { value: 'Shared business terms' } },
				{ s: { value: scheme }, p: { value: SCHEME_DECISIONS_PREDICATE_IRI }, o: { value: 'Which systems hold PII' } },
				{ s: { value: scheme }, p: { value: SCHEME_OUT_OF_SCOPE_PREDICATE_IRI }, o: { value: 'Product codes' } },
				{ s: { value: scheme }, p: { value: SCHEME_STAKEHOLDERS_PREDICATE_IRI }, o: { value: 'Data Office' } }
			]
		});
		vi.stubGlobal('fetch', fn);
		const [s] = await connector().fetchConceptSchemes(CORE);
		expect(s.scope).toEqual({
			purpose: 'Shared business terms',
			decisionsSupported: 'Which systems hold PII',
			outOfScope: 'Product codes',
			stakeholders: 'Data Office'
		});
	});

	it('updateConceptSchemeScope replaces the four fields in one request with escaped literals', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConceptSchemeScope(CORE, scheme, {
			purpose: 'Terms for "PII" work',
			decisionsSupported: '',
			outOfScope: 'Codes',
			stakeholders: 'Data Office'
		});
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain('"Terms for \\"PII\\" work"');
		expect(u).toContain('Data Office');
		expect(u).not.toContain('decisionsSupported> "');
		expect((u.match(/DELETE WHERE/g) ?? []).length).toBe(4);
	});

	it('updateConceptSchemeScope refuses an unknown scheme', async () => {
		vi.stubGlobal('fetch', mockFetch({ exists: false }).fn);
		await expect(
			connector().updateConceptSchemeScope(CORE, scheme, { purpose: 'x', decisionsSupported: '', outOfScope: '', stakeholders: '' })
		).rejects.toThrow(/not found/i);
	});
});

describe('SparqlConnector — scheme metadata (STORY-408)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const scheme = `${VOCAB}#GlossaryScheme`;
	const DC = 'http://purl.org/dc/terms/';

	it('fetchConceptSchemes reads the dct: properties, and none means empty strings', async () => {
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ s: { value: scheme }, p: { value: SKOS.prefLabel }, o: { value: 'Glossary' } },
				{ s: { value: scheme }, p: { value: `${DC}title` }, o: { value: 'Business glossary' } },
				{ s: { value: scheme }, p: { value: `${DC}creator` }, o: { value: 'Ann' } },
				{ s: { value: scheme }, p: { value: `${DC}publisher` }, o: { value: 'https://ex.org/o', type: 'uri' } },
				{ s: { value: scheme }, p: { value: `${DC}rights` }, o: { value: 'CC-BY' } },
				{ s: { value: scheme }, p: { value: `${DC}modified` }, o: { value: '2026-11-17T06:30:15Z' } },
				{ s: { value: `${VOCAB}#Other` }, p: { value: SKOS.prefLabel }, o: { value: 'Other' } }
			]
		}).fn);
		const [a, b] = await connector().fetchConceptSchemes(CORE);
		expect(a.metadata).toEqual({ title: 'Business glossary', creator: 'Ann', publisher: 'https://ex.org/o', rights: 'CC-BY', modified: '2026-11-17T06:30:15Z' });
		expect(b.metadata).toEqual({ title: '', creator: '', publisher: '', rights: '', modified: '' });
	});

	it('updateConceptSchemeMetadata writes IRIs as IRIs, literals escaped, and stamps modified itself', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConceptSchemeMetadata(CORE, scheme, {
			title: 'The "glossary"', creator: 'https://ex.org/o/ann', publisher: 'Data Office', rights: '', modified: '1999-01-01T00:00:00Z'
		});
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${DC}title> "The \\"glossary\\""`);
		expect(u).toContain(`<${DC}creator> <https://ex.org/o/ann>`);
		expect(u).toContain(`<${DC}publisher> "Data Office"`);
		expect(u).not.toContain(`<${DC}rights> "`);
		expect(u).not.toContain('1999-01-01');
		expect(u).toMatch(/modified> "\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"\^\^xsd:dateTime/);
	});

	it('updateConceptSchemeMetadata refuses an unsafe agent IRI and an unknown scheme, writing nothing', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		const meta = { title: '', creator: 'http://x/> } DROP', publisher: '', rights: '', modified: '' };
		await expect(connector().updateConceptSchemeMetadata(CORE, scheme, meta)).rejects.toThrow();
		expect(updates).toHaveLength(0);
		vi.stubGlobal('fetch', mockFetch({ exists: false }).fn);
		await expect(connector().updateConceptSchemeMetadata(CORE, scheme, { ...meta, creator: '' })).rejects.toThrow(/not found/i);
	});

	it('creating, editing and deleting a concept touch the scheme dct:modified in the same request', async () => {
		for (const run of [
			(c: SparqlConnector) => c.insertConcept(CORE, draft),
			(c: SparqlConnector) => c.updateConcept(CORE, `${VOCAB}#BankFinance`, draft),
			(c: SparqlConnector) => c.deleteConcept(CORE, `${VOCAB}#BankFinance`)
		]) {
			const { fn, updates } = mockFetch({ exists: true });
			vi.stubGlobal('fetch', fn);
			try { await run(connector()); } catch { /* insert refuses an existing IRI below */ }
			if (!updates.length) {
				const fresh = mockFetch({ exists: false });
				vi.stubGlobal('fetch', fresh.fn);
				await run(connector());
				updates.push(...fresh.updates);
			}
			expect(updates).toHaveLength(1);
			expect(updates[0]).toContain(`<${SKOS.inScheme}> ?scheme`);
			expect(updates[0]).toMatch(/\?scheme <http:\/\/purl\.org\/dc\/terms\/modified> "\d{4}-\d\d-\d\dT[\d:]+Z"\^\^xsd:dateTime/);
		}
	});
});

describe('SparqlConnector — concepts (STORY-322)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('insertConcept mints the IRI, writes every field with guards, and stamps created/modified', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		const iri = await connector().insertConcept(CORE, draft);

		expect(iri).toBe(`${VOCAB}#BankFinance`);
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${iri}> a <${SKOS.Concept}>`);
		expect(u).toContain(`<${SKOS.prefLabel}> "Bank"@en`);
		expect(u).toContain(`<${SKOS.altLabel}> "Credit \\"institution\\""@en`);
		expect(u).toContain(`<${SKOS.definition}> "A financial institution."`);
		expect(u).toContain(`<${SKOS.inScheme}> <${draft.schemeIri}>`);
		expect(u).toContain(`<${SKOS.topConceptOf}> <${draft.schemeIri}>`);
		expect(u).toContain(`<${CONCEPT_STATUS_PREDICATE_IRI}> "proposed"`);
		expect(u).toMatch(/dct:created|purl\.org\/dc\/terms\/created> "\d{4}-\d{2}-\d{2}"\^\^xsd:date/);
		expect(u).toMatch(/modified> "\d{4}-\d{2}-\d{2}"\^\^xsd:date/);
	});

	it('insertConcept writes each notation as an escaped plain literal and skips blanks (STORY-406)', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, { ...draft, notation: ['WH "01"', '  ', 'B2'] });
		expect(updates[0]).toContain(`<${SKOS.notation}> "WH \\"01\\""`);
		expect(updates[0]).toContain(`<${SKOS.notation}> "B2"`);
		expect(updates[0].match(/skos\/core#notation>/g)).toHaveLength(2);
	});

	it('updateConcept rewrites notation but keeps broader, related and mappings (STORY-406)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, `${VOCAB}#BankFinance`, { ...draft, notation: ['N1'] });
		expect(updates[0]).toContain(`<${SKOS.notation}> "N1"`);
		const keep = updates[0].match(/NOT IN \(([^)]*)\)/)![1];
		expect(keep).not.toContain(SKOS.notation);
		for (const p of [SKOS.related, SKOS.exactMatch]) expect(keep).toContain(p);
	});

	it('insertConcept writes examples and editorial notes escaped, and never a history note (STORY-407)', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, { ...draft, example: ['A "retail" bank'], editorialNote: ['Ask legal', ' '] });
		expect(updates[0]).toContain(`<${SKOS.example}> "A \\"retail\\" bank"`);
		expect(updates[0]).toContain(`<${SKOS.editorialNote}> "Ask legal"`);
		expect(updates[0].match(/core#editorialNote>/g)).toHaveLength(1);
		expect(updates[0]).not.toContain('historyNote');
		expect(updates[0]).not.toContain('changeNote');
	});

	it('updateConcept does not preserve example or editorial note, so an edit can remove them (STORY-407)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, `${VOCAB}#BankFinance`, { ...draft, example: ['E'] });
		const keep = updates[0].match(/NOT IN \(([^)]*)\)/)![1];
		expect(keep).not.toContain(SKOS.example);
		expect(keep).not.toContain(SKOS.editorialNote);
	});

	it('fetchConcepts reads examples and editorial notes (STORY-407)', async () => {
		const c = `${VOCAB}#X`;
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.example }, o: { value: 'E1' } },
				{ c: { value: c }, p: { value: SKOS.example }, o: { value: 'E2' } },
				{ c: { value: c }, p: { value: SKOS.editorialNote }, o: { value: 'N1' } }
			]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts[0].example).toEqual(['E1', 'E2']);
		expect(concepts[0].editorialNote).toEqual(['N1']);
	});

	it('fetchConcepts reads translation provenance marks (STORY-670)', async () => {
		const c = `${VOCAB}#X`;
		const bn = { value: '_:b0' };
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: TRANSLATION_PREDICATE_IRI }, o: bn,
					markField: { value: 'prefLabel' }, markLang: { value: 'de' }, markProvider: { value: 'DeepL' }, markAt: { value: '2026-12-17T10:00:00Z' } }
			]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts[0].translationMarks).toEqual([
			{ field: 'prefLabel', lang: 'de', provider: 'DeepL', at: '2026-12-17T10:00:00Z' }
		]);
	});

	it('fetchConcepts reads AI-assist provenance marks and never cross-reads them as translation marks (ai-writer STORY-005)', async () => {
		const c = `${VOCAB}#X`;
		const bn = { value: '_:b0' };
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: AI_ASSIST_PREDICATE_IRI }, o: bn,
					aiField: { value: 'definition' }, aiLang: { value: 'de' }, aiProvider: { value: 'Claude' }, aiAt: { value: '2026-12-19T10:00:00Z' } }
			]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts[0].aiAssistMarks).toEqual([
			{ field: 'definition', lang: 'de', provider: 'Claude', at: '2026-12-19T10:00:00Z' }
		]);
		expect(concepts[0].translationMarks).toEqual([]);
	});

	it('fetchConcepts reads notation (STORY-406)', async () => {
		const c = `${VOCAB}#X`;
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.notation }, o: { value: 'A1' } },
				{ c: { value: c }, p: { value: SKOS.notation }, o: { value: 'B2' } }
			]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts[0].notation).toEqual(['A1', 'B2']);
	});

	it('insertConcept writes one tagged triple per definition and scope-note language, untagged ones stay plain (STORY-480)', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, {
			...draft,
			definitions: [{ text: 'A bank.', lang: 'en' }, { text: 'Ein "Geldinstitut".', lang: 'de' }, { text: 'Plain.', lang: '' }],
			scopeNotes: [{ text: 'Retail only.', lang: 'en' }]
		});
		const u = updates[0];
		expect(u).toContain(`<${SKOS.definition}> "A bank."@en`);
		expect(u).toContain(`<${SKOS.definition}> "Ein \\"Geldinstitut\\"."@de`);
		expect(u).toContain(`<${SKOS.definition}> "Plain."`);
		expect(u).not.toContain('"Plain."@');
		expect(u).toContain(`<${SKOS.scopeNote}> "Retail only."@en`);
	});

	it('fetchConcepts collects every definition and scope note with its language instead of overwriting (STORY-480)', async () => {
		const c = `${VOCAB}#X`;
		vi.stubGlobal('fetch', mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.definition }, o: { value: 'A bank.' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.definition }, o: { value: 'Eine Bank.' }, lang: { value: 'de' } },
				{ c: { value: c }, p: { value: SKOS.definition }, o: { value: 'Untagged.' }, lang: { value: '' } },
				{ c: { value: c }, p: { value: SKOS.scopeNote }, o: { value: 'Note.' } }
			]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts[0].definitions).toEqual([
			{ text: 'A bank.', lang: 'en' },
			{ text: 'Eine Bank.', lang: 'de' },
			{ text: 'Untagged.', lang: '' }
		]);
		expect(concepts[0].scopeNotes).toEqual([{ text: 'Note.', lang: '' }]);
	});

	it('insertConcept rejects an invalid draft and an existing IRI before writing', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await expect(connector().insertConcept(CORE, { ...draft, prefLabels: [] })).rejects.toThrow(/preferred label/i);
		expect(updates).toHaveLength(0);

		vi.stubGlobal('fetch', mockFetch({ exists: true }).fn);
		await expect(connector().insertConcept(CORE, draft)).rejects.toThrow(/already exists/);
	});

	it('insertConcept refuses an unsafe scheme IRI', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().insertConcept(CORE, { ...draft, schemeIri: 'http://x/> } DROP' })).rejects.toThrow();
	});

	it('updateConcept keeps the IRI, created date and deprecation date, and bumps modified', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		const iri = `${VOCAB}#BankFinance`;
		await connector().updateConcept(CORE, iri, { ...draft, prefLabels: [{ text: 'Banking institution', lang: 'en' }] });

		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('FILTER(?p NOT IN (');
		expect(u).toContain('created');
		expect(u).toContain('deprecatedOn');
		expect(u).toContain(`<${iri}> a <${SKOS.Concept}>`);
		expect(u).toContain('"Banking institution"@en');
		expect(u).not.toContain(`${VOCAB}#BankingInstitution`);
	});

	it('updateConcept refuses a concept that does not exist', async () => {
		vi.stubGlobal('fetch', mockFetch({ exists: false }).fn);
		await expect(connector().updateConcept(CORE, `${VOCAB}#Nope`, draft)).rejects.toThrow(/not found/i);
	});

	it('updateConcept keeps translation provenance marks across an ordinary save (STORY-670)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, `${VOCAB}#BankFinance`, draft);
		const keep = updates[0].match(/NOT IN \(([^)]*)\)/)![1];
		expect(keep).toContain(TRANSLATION_PREDICATE_IRI);
	});

	it('updateConcept keeps AI-assist provenance marks across an ordinary save (ai-writer STORY-005)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, `${VOCAB}#BankFinance`, draft);
		const keep = updates[0].match(/NOT IN \(([^)]*)\)/)![1];
		expect(keep).toContain(AI_ASSIST_PREDICATE_IRI);
	});

	it('fetchConcepts is one paged query that reads every triple, not one row per label combination', async () => {
		const c = `${VOCAB}#BankFinance`;
		const { fn, queries } = mockFetch({
			select: () => [
				{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'Bank' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.altLabel }, o: { value: 'Credit house' }, lang: { value: 'en' } },
				{ c: { value: c }, p: { value: SKOS.definition }, o: { value: 'A financial institution.' }, lang: { value: '' } },
				{ c: { value: c }, p: { value: SKOS.inScheme }, o: { value: draft.schemeIri } },
				{ c: { value: c }, p: { value: SKOS.topConceptOf }, o: { value: draft.schemeIri } },
				{ c: { value: c }, p: { value: CONCEPT_STATUS_PREDICATE_IRI }, o: { value: 'active' } },
				{ c: { value: c }, p: { value: 'http://purl.org/dc/terms/created' }, o: { value: '2026-11-01' } }
			]
		});
		vi.stubGlobal('fetch', fn);
		const result = await connector().fetchConcepts(CORE, { limit: 50 });

		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain(`FROM <${VOCAB}>`);
		expect(queries[0]).toContain('LIMIT 51');
		expect(queries[0]).toContain('OFFSET 0');
		expect(result.hasMore).toBe(false);
		expect(result.concepts).toHaveLength(1);
		expect(result.concepts[0]).toMatchObject({
			iri: c,
			prefLabels: [{ text: 'Bank', lang: 'en' }],
			altLabels: [{ text: 'Credit house', lang: 'en' }],
			definitions: [{ text: 'A financial institution.', lang: '' }],
			schemeIri: draft.schemeIri,
			topConcept: true,
			status: 'active',
			created: '2026-11-01'
		});
	});

	it('fetchConcepts reports more when the page overflows by one concept and can filter by scheme', async () => {
		const mk = (n: number): Row[] => [
			{ c: { value: `${VOCAB}#C${n}` }, p: { value: SKOS.prefLabel }, o: { value: `C${n}` }, lang: { value: 'en' } }
		];
		const { fn, queries } = mockFetch({ select: () => [...mk(1), ...mk(2), ...mk(3)] });
		vi.stubGlobal('fetch', fn);
		const result = await connector().fetchConcepts(CORE, { limit: 2, offset: 4, schemeIri: draft.schemeIri });
		expect(result.concepts.map((c) => c.iri)).toEqual([`${VOCAB}#C1`, `${VOCAB}#C2`]);
		expect(result.hasMore).toBe(true);
		expect(queries[0]).toContain('OFFSET 4');
		expect(queries[0]).toContain(`<${SKOS.inScheme}> <${draft.schemeIri}>`);
	});

	it('fetchConcepts orders the page by preferred label, then IRI, in the query and in the result (STORY-443)', async () => {
		const row = (n: string, label: string): Row => ({
			c: { value: `${VOCAB}#${n}` }, p: { value: SKOS.prefLabel }, o: { value: label }, lang: { value: 'en' }
		});
		const { fn, queries } = mockFetch({ select: () => [row('A', 'zebra'), row('B', 'Apple'), row('C', 'apple')] });
		vi.stubGlobal('fetch', fn);
		const result = await connector().fetchConcepts(CORE);
		expect(queries[0]).toMatch(/ORDER BY\s+\?sortKey\s+\?c/);
		expect(result.concepts.map((c) => c.iri)).toEqual([`${VOCAB}#B`, `${VOCAB}#C`, `${VOCAB}#A`]);
	});

	it('fetchConcepts filters by search text and status on the server (STORY-443)', async () => {
		const { fn, queries } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().fetchConcepts(CORE, { search: '  Bank ', status: 'active' });
		expect(queries[0]).toContain('CONTAINS(LCASE(STR(?sv)), "bank")');
		expect(queries[0]).toContain(`<${SKOS.prefLabel}>`);
		expect(queries[0]).toContain(`<${SKOS.definition}>`);
		expect(queries[0]).toContain(`<${CONCEPT_STATUS_PREDICATE_IRI}> "active"`);
	});

	it('a search with quotes, backslashes or braces cannot change the query (STORY-443)', async () => {
		const { fn, queries } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().fetchConcepts(CORE, { search: 'a" } . ?x ?y ?z # \\' });
		expect(queries[0]).toContain('"a\\" } . ?x ?y ?z # \\\\"');
		expect(queries[0].match(/"a\\" \} \. \?x/g)).toHaveLength(1);
	});

	it('refuses a scheme IRI that could break out of the query (STORY-443)', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().fetchConcepts(CORE, { schemeIri: 'http://x/a> } DELETE' })).rejects.toThrow();
		await expect(connector().countConcepts(CORE, { schemeIri: 'http://x/a> } DELETE' })).rejects.toThrow();
	});

	it('refuses an unknown status filter (STORY-443)', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().fetchConcepts(CORE, { status: 'x" } #' as never })).rejects.toThrow(/status/i);
	});

	it('countConcepts counts the concepts matching scheme, search and status in one query (STORY-443)', async () => {
		const { fn, queries } = mockFetch({ select: () => [{ n: { value: '137' } }] });
		vi.stubGlobal('fetch', fn);
		const total = await connector().countConcepts(CORE, { schemeIri: draft.schemeIri, search: 'bank', status: 'approved' });
		expect(total).toBe(137);
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain('COUNT(DISTINCT ?c)');
		expect(queries[0]).toContain(`FROM <${VOCAB}>`);
		expect(queries[0]).toContain(`<${SKOS.inScheme}> <${draft.schemeIri}>`);
		expect(queries[0]).toContain('"bank"');
		expect(queries[0]).toContain('"approved"');
	});

	it('countConcepts is 0 when GraphDB returns no row (STORY-443)', async () => {
		vi.stubGlobal('fetch', mockFetch({ select: () => [] }).fn);
		expect(await connector().countConcepts(CORE)).toBe(0);
	});
});

describe('SparqlConnector — translation provenance (STORY-670)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const concept = `${VOCAB}#BankFinance`;

	it('markConceptTranslated writes one provenance blank node in the concept\'s own vocab graph', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptTranslated(CORE, concept, 'prefLabel', 'de', 'DeepL', '2026-12-17T10:00:00Z');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${concept}> <${TRANSLATION_PREDICATE_IRI}>`);
		expect(u).toContain(`<${TRANSLATION_FIELD_PREDICATE_IRI}> "prefLabel"`);
		expect(u).toContain(`<${TRANSLATION_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain(`<${TRANSLATION_PROVIDER_PREDICATE_IRI}> "DeepL"`);
		expect(u).toContain(`<${TRANSLATION_AT_PREDICATE_IRI}> "2026-12-17T10:00:00Z"^^xsd:dateTime`);
	});

	it('markConceptTranslated clears any existing mark for the same (field, lang) first, so re-translating never leaves two marks', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptTranslated(CORE, concept, 'prefLabel', 'de', 'Claude', '2026-12-17T11:00:00Z');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain('DELETE WHERE');
		expect(updates[0]).toContain(`<${concept}> <${TRANSLATION_PREDICATE_IRI}> ?bn`);
		expect(updates[0]).toContain(`?bn <${TRANSLATION_FIELD_PREDICATE_IRI}> "prefLabel"`);
		expect(updates[0]).toContain(`?bn <${TRANSLATION_LANG_PREDICATE_IRI}> "de"`);
	});

	it('markConceptTranslated escapes the provider name', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptTranslated(CORE, concept, 'definition', 'fr', 'Weird "Provider"', '2026-12-17T10:00:00Z');
		expect(updates[0]).toContain(`<${TRANSLATION_PROVIDER_PREDICATE_IRI}> "Weird \\"Provider\\""`);
	});

	it('clearConceptTranslationMark removes exactly the (field, lang) mark, not other marks on the same concept', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().clearConceptTranslationMark(CORE, concept, 'prefLabel', 'de');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${concept}> <${TRANSLATION_PREDICATE_IRI}> ?bn`);
		expect(u).toContain(`?bn <${TRANSLATION_FIELD_PREDICATE_IRI}> "prefLabel"`);
		expect(u).toContain(`?bn <${TRANSLATION_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain('?bn ?p ?o');
	});

	it('updateConcept writes the draft and marks a field translated in one update (STORY-671)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, concept, { ...draft, prefLabels: [...draft.prefLabels, { text: 'Bank', lang: 'de' }] }, {
			markTranslated: { field: 'prefLabel', lang: 'de', provider: 'Machine translation', at: '2026-12-17T10:00:00Z' }
		});
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('"Bank"@de');
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`?bn <${TRANSLATION_FIELD_PREDICATE_IRI}> "prefLabel"`);
		expect(u).toContain(`?bn <${TRANSLATION_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain(`<${TRANSLATION_PROVIDER_PREDICATE_IRI}> "Machine translation"`);
		expect(u).toContain(`<${TRANSLATION_AT_PREDICATE_IRI}> "2026-12-17T10:00:00Z"^^xsd:dateTime`);
	});

	it('updateConcept without markTranslated behaves exactly as before (one update, no mark ops)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, concept, draft);
		expect(updates).toHaveLength(1);
		expect(updates[0]).not.toContain(TRANSLATION_FIELD_PREDICATE_IRI);
	});
});

describe('SparqlConnector — AI-assist provenance (ai-writer STORY-005)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const concept = `${VOCAB}#BankFinance`;

	it('markConceptAiAssisted writes one provenance blank node in the concept\'s own vocab graph', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptAiAssisted(CORE, concept, 'definition', 'de', 'Claude', '2026-12-19T10:00:00Z');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${concept}> <${AI_ASSIST_PREDICATE_IRI}>`);
		expect(u).toContain(`<${AI_ASSIST_FIELD_PREDICATE_IRI}> "definition"`);
		expect(u).toContain(`<${AI_ASSIST_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain(`<${AI_ASSIST_PROVIDER_PREDICATE_IRI}> "Claude"`);
		expect(u).toContain(`<${AI_ASSIST_AT_PREDICATE_IRI}> "2026-12-19T10:00:00Z"^^xsd:dateTime`);
	});

	it('markConceptAiAssisted clears any existing mark for the same (field, lang) first, so re-applying never leaves two marks', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptAiAssisted(CORE, concept, 'definition', 'de', 'Claude', '2026-12-19T11:00:00Z');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain('DELETE WHERE');
		expect(updates[0]).toContain(`<${concept}> <${AI_ASSIST_PREDICATE_IRI}> ?bn`);
		expect(updates[0]).toContain(`?bn <${AI_ASSIST_FIELD_PREDICATE_IRI}> "definition"`);
		expect(updates[0]).toContain(`?bn <${AI_ASSIST_LANG_PREDICATE_IRI}> "de"`);
	});

	it('markConceptAiAssisted escapes the provider name', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().markConceptAiAssisted(CORE, concept, 'definition', 'fr', 'Weird "Provider"', '2026-12-19T10:00:00Z');
		expect(updates[0]).toContain(`<${AI_ASSIST_PROVIDER_PREDICATE_IRI}> "Weird \\"Provider\\""`);
	});

	it('clearConceptAiAssistMark removes exactly the (field, lang) mark, not other marks on the same concept', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().clearConceptAiAssistMark(CORE, concept, 'definition', 'de');
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`GRAPH <${VOCAB}>`);
		expect(u).toContain(`<${concept}> <${AI_ASSIST_PREDICATE_IRI}> ?bn`);
		expect(u).toContain(`?bn <${AI_ASSIST_FIELD_PREDICATE_IRI}> "definition"`);
		expect(u).toContain(`?bn <${AI_ASSIST_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain('?bn ?p ?o');
	});

	it('updateConcept writes the draft and marks a field ai-assisted in one update', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, concept, { ...draft, definitions: [{ text: 'Composed definition.', lang: 'de' }] }, {
			markAiAssisted: { field: 'definition', lang: 'de', provider: 'Claude', at: '2026-12-19T10:00:00Z' }
		});
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain('"Composed definition."@de');
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`?bn <${AI_ASSIST_FIELD_PREDICATE_IRI}> "definition"`);
		expect(u).toContain(`?bn <${AI_ASSIST_LANG_PREDICATE_IRI}> "de"`);
		expect(u).toContain(`<${AI_ASSIST_PROVIDER_PREDICATE_IRI}> "Claude"`);
		expect(u).toContain(`<${AI_ASSIST_AT_PREDICATE_IRI}> "2026-12-19T10:00:00Z"^^xsd:dateTime`);
	});

	it('updateConcept without markAiAssisted behaves exactly as before (one update, no mark ops)', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, concept, draft);
		expect(updates).toHaveLength(1);
		expect(updates[0]).not.toContain(AI_ASSIST_FIELD_PREDICATE_IRI);
	});

	it('updateConcept with both markTranslated and markAiAssisted writes both marks in one update', async () => {
		const { fn, updates } = mockFetch({ exists: true });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, concept, draft, {
			markTranslated: { field: 'prefLabel', lang: 'de', provider: 'DeepL', at: '2026-12-19T09:00:00Z' },
			markAiAssisted: { field: 'definition', lang: 'de', provider: 'Claude', at: '2026-12-19T10:00:00Z' }
		});
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`<${TRANSLATION_PROVIDER_PREDICATE_IRI}> "DeepL"`);
		expect(u).toContain(`<${AI_ASSIST_PROVIDER_PREDICATE_IRI}> "Claude"`);
	});
});

describe('SparqlConnector.bulkTranslateConcepts (STORY-673)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const a = `${VOCAB}#A`;
	const b = `${VOCAB}#B`;

	it('writes every entry\'s field value and provenance mark in one update', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().bulkTranslateConcepts(
			CORE,
			[
				{ conceptIri: a, field: 'prefLabel', lang: 'de', text: 'Kunde' },
				{ conceptIri: a, field: 'definition', lang: 'de', text: 'Ein Käufer.' },
				{ conceptIri: b, field: 'prefLabel', lang: 'de', text: 'Bestellung' }
			],
			'DeepL',
			'2026-12-17T10:00:00Z'
		);
		expect(updates).toHaveLength(1);
		const u = updates[0];
		expect(u).toContain(`<${a}> <${SKOS.prefLabel}> "Kunde"@de`);
		expect(u).toContain(`<${a}> <${SKOS.definition}> "Ein Käufer."@de`);
		expect(u).toContain(`<${b}> <${SKOS.prefLabel}> "Bestellung"@de`);
		expect(u).toContain(`<${TRANSLATION_PROVIDER_PREDICATE_IRI}> "DeepL"`);
		expect(u).toContain(`<${TRANSLATION_AT_PREDICATE_IRI}> "2026-12-17T10:00:00Z"^^xsd:dateTime`);
		// Each entry's markConceptTranslatedOps contributes a clear pattern plus the new mark, so 2 occurrences per entry.
		const escaped = TRANSLATION_FIELD_PREDICATE_IRI.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		expect((u.match(new RegExp(escaped, 'g')) ?? []).length).toBe(6);
	});

	it('clears any existing value for that (concept, field, lang) before inserting the new one', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().bulkTranslateConcepts(CORE, [{ conceptIri: a, field: 'prefLabel', lang: 'de', text: 'Kunde' }], 'DeepL', '2026-12-17T10:00:00Z');
		const u = updates[0];
		expect(u).toContain('DELETE WHERE');
		expect(u).toContain(`<${a}> <${SKOS.prefLabel}> ?old`);
	});

	it('touches the scheme once per concept even with several accepted fields on it', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().bulkTranslateConcepts(
			CORE,
			[
				{ conceptIri: a, field: 'prefLabel', lang: 'de', text: 'Kunde' },
				{ conceptIri: a, field: 'definition', lang: 'de', text: 'Ein Käufer.' }
			],
			'DeepL',
			'2026-12-17T10:00:00Z'
		);
		const pattern = `<${a}> <${SKOS.inScheme}> ?scheme`;
		const occurrences = updates[0].split(pattern).length - 1;
		expect(occurrences).toBe(1);
	});

	it('sends nothing for an empty entry list', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().bulkTranslateConcepts(CORE, [], 'DeepL', '2026-12-17T10:00:00Z');
		expect(fn).not.toHaveBeenCalled();
		expect(updates).toHaveLength(0);
	});

	it('refuses an unsafe concept IRI before any request', async () => {
		const { fn } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await expect(
			connector().bulkTranslateConcepts(CORE, [{ conceptIri: 'http://x/> } DROP', field: 'prefLabel', lang: 'de', text: 'x' }], 'DeepL', '2026-12-17T10:00:00Z')
		).rejects.toThrow();
		expect(fn).not.toHaveBeenCalled();
	});
});

describe('SparqlConnector — concept status (STORY-322)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const iri = `${VOCAB}#BankFinance`;
	const withStatus = (status: string) => () => [{ status: { value: status } }];

	it('moves one step and stamps modified', async () => {
		const { fn, updates } = mockFetch({ select: withStatus('proposed') });
		vi.stubGlobal('fetch', fn);
		await connector().setConceptStatus(CORE, iri, 'approved');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`<${CONCEPT_STATUS_PREDICATE_IRI}> "approved"`);
		expect(updates[0]).toContain('modified');
	});

	it('refuses a skipped step and writes nothing', async () => {
		const { fn, updates } = mockFetch({ select: withStatus('proposed') });
		vi.stubGlobal('fetch', fn);
		await expect(connector().setConceptStatus(CORE, iri, 'active')).rejects.toThrow(/proposed to active/);
		expect(updates).toHaveLength(0);
	});

	it('deprecation needs a reason and records reason, replacement and date, and deletes nothing', async () => {
		const { fn, updates } = mockFetch({ select: withStatus('active') });
		vi.stubGlobal('fetch', fn);
		await expect(connector().setConceptStatus(CORE, iri, 'deprecated', {})).rejects.toThrow(/reason/);
		expect(updates).toHaveLength(0);

		await connector().setConceptStatus(CORE, iri, 'deprecated', { reason: 'Merged "into" Client', replacedBy: `${VOCAB}#Client` });
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain('"Merged \\"into\\" Client"');
		expect(updates[0]).toContain(`<${VOCAB}#Client>`);
		expect(updates[0]).toMatch(/deprecatedOn> "\d{4}-\d{2}-\d{2}"\^\^xsd:date/);
		expect(updates[0]).not.toMatch(/DELETE WHERE \{[^}]*<[^>]+> \?p \?o/);
	});

	it('fails when the concept is not found', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().setConceptStatus(CORE, iri, 'approved')).rejects.toThrow(/not found/i);
	});
});

describe('SparqlConnector — deleting a concept (STORY-322)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const iri = `${VOCAB}#BankFinance`;

	it('refuses and reports linked classes and narrower concepts', async () => {
		const { fn, updates, queries } = mockFetch({
			select: (q) => {
				if (q.includes(CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI)) return [{ cls: { value: 'http://example.org/a#Bank' } }];
				if (q.includes(SKOS.broader)) return [{ n: { value: `${VOCAB}#Savings` } }];
				return [];
			}
		});
		vi.stubGlobal('fetch', fn);
		const result = await connector().deleteConcept(CORE, iri);

		expect(result).toEqual({ deleted: false, linkedClasses: ['http://example.org/a#Bank'], narrower: [`${VOCAB}#Savings`], collections: [] });
		expect(updates).toHaveLength(0);
		const classQuery = queries.find((q) => q.includes(CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI))!;
		expect(classQuery).toMatch(/SELECT DISTINCT/);
	});

	it('deletes directly when nothing references the concept', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		expect(await connector().deleteConcept(CORE, iri)).toEqual({ deleted: true, linkedClasses: [], narrower: [], collections: [] });
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`GRAPH <${VOCAB}>`);
		expect(updates[0]).toContain(`<${iri}> ?p ?o`);
	});

	it('force removes the class links, the broader links and the concept itself', async () => {
		const { fn, updates } = mockFetch({
			select: (q) => (q.includes(CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI) ? [{ cls: { value: 'http://example.org/a#Bank' } }] : [])
		});
		vi.stubGlobal('fetch', fn);
		const result = await connector().deleteConcept(CORE, iri, { force: true });
		expect(result.deleted).toBe(true);
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`?cls <${CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI}> <${iri}>`);
		expect(updates[0]).toContain(`<${SKOS.broader}> <${iri}>`);
		expect(updates[0]).toContain(`<${iri}> ?p ?o`);
	});

	it('refuses an unsafe IRI', async () => {
		vi.stubGlobal('fetch', mockFetch().fn);
		await expect(connector().deleteConcept(CORE, 'http://x/> } DROP')).rejects.toThrow();
	});
});

describe('SparqlConnector — skos:hasTopConcept kept beside skos:topConceptOf (STORY-445)', () => {
	afterEach(() => vi.unstubAllGlobals());
	const concept = `${VOCAB}#BankFinance`;
	const inverse = `<${draft.schemeIri}> <${SKOS.hasTopConcept}> <${concept}>`;
	const dropInverse = `DELETE WHERE { GRAPH <${VOCAB}> { ?s <${SKOS.hasTopConcept}> <${concept}> . } }`;

	it('insertConcept writes the inverse for a top concept and none otherwise', async () => {
		const top = mockFetch();
		vi.stubGlobal('fetch', top.fn);
		await connector().insertConcept(CORE, draft);
		expect(top.updates).toHaveLength(1);
		expect(top.updates[0]).toContain(`<${SKOS.topConceptOf}> <${draft.schemeIri}>`);
		expect(top.updates[0]).toMatch(new RegExp(`<${draft.schemeIri}> <${SKOS.hasTopConcept}> <[^>]+BankFinance>`));

		const plain = mockFetch();
		vi.stubGlobal('fetch', plain.fn);
		await connector().insertConcept(CORE, { ...draft, topConcept: false });
		expect(plain.updates[0]).not.toContain(SKOS.hasTopConcept);
	});

	it('updateConcept replaces the inverse in the same update', async () => {
		const top = mockFetch({ exists: true });
		vi.stubGlobal('fetch', top.fn);
		await connector().updateConcept(CORE, concept, draft);
		expect(top.updates).toHaveLength(1);
		expect(top.updates[0]).toContain(dropInverse);
		expect(top.updates[0]).toContain(`${inverse} .`);

		const un = mockFetch({ exists: true });
		vi.stubGlobal('fetch', un.fn);
		await connector().updateConcept(CORE, concept, { ...draft, topConcept: false });
		expect(un.updates[0]).toContain(dropInverse);
		expect(un.updates[0]).not.toContain(`${inverse} .`);
	});

	it('moving a concept to another scheme drops the old inverse and writes the new one', async () => {
		const m = mockFetch({ exists: true });
		vi.stubGlobal('fetch', m.fn);
		const other = `${VOCAB}#Other`;
		await connector().updateConcept(CORE, concept, { ...draft, schemeIri: other });
		expect(m.updates[0]).toContain(dropInverse);
		expect(m.updates[0]).toContain(`<${other}> <${SKOS.hasTopConcept}> <${concept}> .`);
	});

	it('setTopConcept writes both triples when marking and removes both when clearing', async () => {
		const on = mockFetch({ select: () => [{ s: { value: draft.schemeIri } }] });
		vi.stubGlobal('fetch', on.fn);
		await connector().setTopConcept(CORE, concept, true);
		expect(on.updates).toHaveLength(1);
		expect(on.updates[0]).toContain(dropInverse);
		expect(on.updates[0]).toContain(`<${concept}> <${SKOS.topConceptOf}> <${draft.schemeIri}>`);
		expect(on.updates[0]).toContain(`${inverse} .`);

		const off = mockFetch();
		vi.stubGlobal('fetch', off.fn);
		await connector().setTopConcept(CORE, concept, false);
		expect(off.updates).toHaveLength(1);
		expect(off.updates[0]).toContain(dropInverse);
		expect(off.updates[0]).toContain(`<${concept}> <${SKOS.topConceptOf}> ?s`);
		expect(off.updates[0]).not.toContain(`${inverse} .`);
	});

	it('deleteConcept removes the inverse too', async () => {
		const m = mockFetch();
		vi.stubGlobal('fetch', m.fn);
		await connector().deleteConcept(CORE, concept);
		expect(m.updates).toHaveLength(1);
		expect(m.updates[0]).toContain(dropInverse);
	});

	it('ensureHasTopConcept inserts the missing inverses in one update, once per connector', async () => {
		const m = mockFetch({ exists: true });
		vi.stubGlobal('fetch', m.fn);
		const c = connector();
		await c.ensureHasTopConcept(CORE);
		expect(m.updates).toHaveLength(1);
		expect(m.updates[0]).toContain(`?s <${SKOS.hasTopConcept}> ?c`);
		expect(m.updates[0]).toContain(`?c <${SKOS.topConceptOf}> ?s`);
		expect(m.updates[0]).toContain('FILTER NOT EXISTS');
		await c.ensureHasTopConcept(CORE);
		expect(m.updates).toHaveLength(1);
	});

	it('ensureHasTopConcept writes nothing when no inverse is missing', async () => {
		const m = mockFetch({ exists: false });
		vi.stubGlobal('fetch', m.fn);
		await connector().ensureHasTopConcept(CORE);
		expect(m.updates).toHaveLength(0);
	});
});

describe('SparqlConnector.countConceptsByScheme (STORY-448)', () => {
	afterEach(() => vi.unstubAllGlobals());
	it('counts the concepts per scheme in one query; concepts without a scheme are under the empty key', async () => {
		const { fn, queries } = mockFetch({
			select: () => [
				{ s: { value: `${VOCAB}#A` }, n: { value: '12' } },
				{ s: { value: `${VOCAB}#B` }, n: { value: '3' } },
				{ n: { value: '2' } }
			]
		});
		vi.stubGlobal('fetch', fn);
		const counts = await connector().countConceptsByScheme(CORE);
		expect(counts).toEqual({ [`${VOCAB}#A`]: 12, [`${VOCAB}#B`]: 3, '': 2 });
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain('GROUP BY ?s');
		expect(queries[0]).toContain(`FROM <${VOCAB}>`);
	});
});

describe('SparqlConnector — authority as a business unit (concept authority node)', () => {
	const unit = (iri: string, label: string) => ({ u: { value: iri }, label: { value: label } });
	const unitsQuery = (q: string) => q.includes(`<${BUSINESS_UNIT_CLASS_IRI}>`);

	it('fetchBusinessUnits reads the nodes of the class with their labels', async () => {
		vi.stubGlobal('fetch', mockFetch({ select: (q) => (unitsQuery(q) ? [unit(`${VOCAB}#DataOfficeBusinessUnit`, 'Data Office')] : []) }).fn);
		expect(await connector().fetchBusinessUnits(CORE)).toEqual([{ iri: `${VOCAB}#DataOfficeBusinessUnit`, label: 'Data Office' }]);
	});

	it('insertConcept links an existing unit and creates nothing', async () => {
		const iri = `${VOCAB}#DataOfficeBusinessUnit`;
		const { fn, updates } = mockFetch({ select: (q) => (unitsQuery(q) ? [unit(iri, 'Data Office')] : []) });
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, { ...draft, authority: 'Data Office', authorityIri: iri });
		expect(updates[0]).toContain(`<${CONCEPT_AUTHORITY_PREDICATE_IRI}> <${iri}>`);
		expect(updates[0]).not.toContain(`a <${BUSINESS_UNIT_CLASS_IRI}>`);
	});

	it('insertConcept creates the unit in the same update when the name is new', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, { ...draft, authority: 'Legal "Affairs"', authorityCreate: true });
		const unitIri = `${VOCAB}#LegalAffairsBusinessUnit`;
		expect(updates).toHaveLength(1);
		expect(updates[0]).toContain(`<${unitIri}> a <${BUSINESS_UNIT_CLASS_IRI}>`);
		expect(updates[0]).toContain('"Legal \\"Affairs\\""');
		expect(updates[0]).toContain(`<${CONCEPT_AUTHORITY_PREDICATE_IRI}> <${unitIri}>`);
	});

	it('a new name that equals an existing unit reuses it', async () => {
		const iri = `${VOCAB}#DataOfficeBusinessUnit`;
		const { fn, updates } = mockFetch({ exists: true, select: (q) => (unitsQuery(q) ? [unit(iri, 'Data Office')] : []) });
		vi.stubGlobal('fetch', fn);
		await connector().updateConcept(CORE, `${VOCAB}#Bank`, { ...draft, authority: 'data office', authorityCreate: true });
		expect(updates[0]).toContain(`<${CONCEPT_AUTHORITY_PREDICATE_IRI}> <${iri}>`);
		expect(updates[0]).not.toContain(`a <${BUSINESS_UNIT_CLASS_IRI}>`);
	});

	it('without a link the old text is written as before (no migration)', async () => {
		const { fn, updates } = mockFetch();
		vi.stubGlobal('fetch', fn);
		await connector().insertConcept(CORE, { ...draft, authority: 'Data Office' });
		expect(updates[0]).toContain(`<${CONCEPT_AUTHORITY_PREDICATE_IRI}> "Data Office"`);
	});

	it('fetchConcepts reads a linked authority with its name and an old text value as before', async () => {
		const iri = `${VOCAB}#DataOfficeBusinessUnit`;
		const a = `${VOCAB}#A`;
		const b = `${VOCAB}#B`;
		vi.stubGlobal('fetch', mockFetch({
			select: (q) =>
				unitsQuery(q)
					? [unit(iri, 'Data Office')]
					: [
							{ c: { value: a }, p: { value: SKOS.prefLabel }, o: { value: 'A' }, lang: { value: 'en' } },
							{ c: { value: a }, p: { value: CONCEPT_AUTHORITY_PREDICATE_IRI }, o: { type: 'uri', value: iri } },
							{ c: { value: b }, p: { value: SKOS.prefLabel }, o: { value: 'B' }, lang: { value: 'en' } },
							{ c: { value: b }, p: { value: CONCEPT_AUTHORITY_PREDICATE_IRI }, o: { type: 'literal', value: 'Old Office' } }
						]
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		const byLabel = (l: string) => concepts.find((c) => c.prefLabels[0].text === l)!;
		expect(byLabel('A')).toMatchObject({ authority: 'Data Office', authorityIri: iri });
		expect(byLabel('B').authority).toBe('Old Office');
		expect(byLabel('B').authorityIri).toBeUndefined();
	});
});

describe('SparqlConnector — multi-graph SKOS reads across vocabulary namespaces (STORY-633)', () => {
	afterEach(() => vi.unstubAllGlobals());

	const GOV = 'http://example.org/gov';
	const GOV_VOCAB = namespaceGraphs(GOV, { vocab: true }).vocab!;

	/** Rows for every graph actually named in the query's FROM clause, so a call that omits a graph never
	 *  sees that graph's rows — the "no cross-contamination" guarantee. */
	function multiGraphRows<T>(rowsByVocab: [string, T[]][]) {
		return (q: string) => rowsByVocab.filter(([vocab]) => q.includes(`FROM <${vocab}>`)).flatMap(([, rows]) => rows);
	}

	it('fetchConcepts merges concepts from two vocab namespaces with no duplicates and no cross-contamination', async () => {
		const a = `${VOCAB}#A`;
		const b = `${GOV_VOCAB}#B`;
		const { fn, queries } = mockFetch({
			select: multiGraphRows([
				[VOCAB, [{ c: { value: a }, p: { value: SKOS.prefLabel }, o: { value: 'A' }, lang: { value: 'en' } }]],
				[GOV_VOCAB, [{ c: { value: b }, p: { value: SKOS.prefLabel }, o: { value: 'B' }, lang: { value: 'en' } }]]
			])
		});
		vi.stubGlobal('fetch', fn);
		const { concepts } = await connector().fetchConcepts([CORE, GOV]);
		expect(queries[0]).toContain(`FROM <${VOCAB}>`);
		expect(queries[0]).toContain(`FROM <${GOV_VOCAB}>`);
		expect(concepts.map((c) => c.iri).sort()).toEqual([a, b]);
	});

	it('fetchConcepts behaves identically to before this story when called with a single base IRI', async () => {
		const c = `${VOCAB}#X`;
		vi.stubGlobal('fetch', mockFetch({
			select: multiGraphRows([[VOCAB, [{ c: { value: c }, p: { value: SKOS.prefLabel }, o: { value: 'X' }, lang: { value: 'en' } }]]])
		}).fn);
		const { concepts } = await connector().fetchConcepts(CORE);
		expect(concepts.map((c) => c.iri)).toEqual([c]);
	});

	it('fetchConcepts returns an empty result for an empty namespace list, without sending a request', async () => {
		const { fn } = mockFetch();
		vi.stubGlobal('fetch', fn);
		expect(await connector().fetchConcepts([])).toEqual({ concepts: [], hasMore: false });
		expect(fn).not.toHaveBeenCalled();
	});

	it('fetchConceptSchemes merges schemes from two vocab namespaces with no duplicates', async () => {
		const sa = `${VOCAB}#SchemeA`;
		const sb = `${GOV_VOCAB}#SchemeB`;
		vi.stubGlobal('fetch', mockFetch({
			select: multiGraphRows([
				[VOCAB, [{ s: { value: sa }, p: { value: SKOS.prefLabel }, o: { value: 'Scheme A' }, lang: { value: 'en' } }]],
				[GOV_VOCAB, [{ s: { value: sb }, p: { value: SKOS.prefLabel }, o: { value: 'Scheme B' }, lang: { value: 'en' } }]]
			])
		}).fn);
		const schemes = await connector().fetchConceptSchemes([CORE, GOV]);
		expect(schemes.map((s) => s.iri).sort()).toEqual([sa, sb]);
	});

	it('fetchConceptSchemes returns [] for an empty namespace list', async () => {
		expect(await connector().fetchConceptSchemes([])).toEqual([]);
	});

	it('fetchCollections merges collections from two vocab namespaces with no duplicates', async () => {
		const ca = `${VOCAB}#ColA`;
		const cb = `${GOV_VOCAB}#ColB`;
		const rows = multiGraphRows([
			[VOCAB, [
				{ c: { value: ca }, p: { value: 'rdf:type' }, o: { value: SKOS.Collection } },
				{ c: { value: ca }, p: { value: SKOS.prefLabel }, o: { value: 'Col A' }, lang: { value: 'en' } }
			]],
			[GOV_VOCAB, [
				{ c: { value: cb }, p: { value: 'rdf:type' }, o: { value: SKOS.Collection } },
				{ c: { value: cb }, p: { value: SKOS.prefLabel }, o: { value: 'Col B' }, lang: { value: 'en' } }
			]]
		]);
		// `memberList` only appears in the ordered-collection list-position query; neither fixture collection is ordered.
		vi.stubGlobal('fetch', mockFetch({ select: (q) => (q.includes('memberList') ? [] : rows(q)) }).fn);
		const collections = await connector().fetchCollections([CORE, GOV]);
		expect(collections.map((c) => c.iri).sort()).toEqual([ca, cb]);
	});

	it('fetchCollections returns [] for an empty namespace list', async () => {
		expect(await connector().fetchCollections([])).toEqual([]);
	});
});
