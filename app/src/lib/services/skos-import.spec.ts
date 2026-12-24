import { describe, expect, it } from 'vitest';
import { ImportRefused, buildImportPlan, parseSkosTurtle, type ImportPlan } from './skos-import';
import { serializeSkosTurtle } from './skos-export';
import { FIXTURE_BASE, SCHEME, fixtureVocabulary } from './skos-fixture';

const c = (id: string) => `${FIXTURE_BASE}#${id}`;
const P = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix dct: <http://purl.org/dc/terms/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix ex: <${FIXTURE_BASE}#> .
`;
import type { SkosVocabulary } from './skos-export';
const empty: SkosVocabulary = { schemes: [], concepts: [], collections: [] };
const plan = (turtle: string, existing = empty) => buildImportPlan(parseSkosTurtle(P + turtle), existing);
const entry = (p: ImportPlan, iri: string) => p.entries.find((e) => e.iri === iri)!;

describe('scheme names from skos:prefLabel (per-language, STORY-622)', () => {
	const parse = (t: string) => parseSkosTurtle(P + t);

	it('uses skos:prefLabel as the scheme name when there is no rdfs:label, without reporting it as skipped', () => {
		const p = parse('ex:S a skos:ConceptScheme ; skos:prefLabel "Lifecycle"@en .');
		expect(p.schemes[0].name).toEqual([{ text: 'Lifecycle', lang: 'en' }]);
		expect(p.skipped).toEqual([]);
	});

	it('reads every language of skos:prefLabel, not just one', () => {
		const p = parse('ex:S a skos:ConceptScheme ; skos:prefLabel "Lifecycle"@en , "Lebenszyklus"@de .');
		expect(p.schemes[0].name).toEqual([{ text: 'Lifecycle', lang: 'en' }, { text: 'Lebenszyklus', lang: 'de' }]);
	});

	it('prefers rdfs:label over skos:prefLabel of the same (untagged) language, whatever the order', () => {
		const p = parse('ex:S a skos:ConceptScheme ; skos:prefLabel "Pref" ; rdfs:label "Label" .');
		expect(p.schemes[0].name).toEqual([{ text: 'Label', lang: '' }]);
	});

	it('keeps an skos:prefLabel of a different language untouched beside an rdfs:label', () => {
		const p = parse('ex:S a skos:ConceptScheme ; skos:prefLabel "Pref"@en ; rdfs:label "Label" .');
		expect(p.schemes[0].name).toEqual(expect.arrayContaining([{ text: 'Pref', lang: 'en' }, { text: 'Label', lang: '' }]));
	});
});

describe('parseSkosTurtle and buildImportPlan (STORY-415)', () => {
	const file = `
ex:S a skos:ConceptScheme ; rdfs:label "Glossary" ; dct:title "Business glossary" .
ex:A a skos:Concept ; skos:prefLabel "Alpha"@en ; skos:definition "First." ; skos:inScheme ex:S ; skos:topConceptOf ex:S ; skos:notation "A1" ;
   skos:altLabel "Alef"@en ; skos:exactMatch <http://other.example/Alpha> .
ex:B a skos:Concept ; skos:prefLabel "Beta"@en ; skos:inScheme ex:S ; skos:broader ex:A .
`;

	it('turns a file into new entries with counts, keeping IRIs as given', () => {
		const p = plan(file);
		expect(p.counts).toMatchObject({ new: 3, changed: 0, unchanged: 0, conflicting: 0 });
		expect(p.entries.map((e) => e.iri)).toEqual([c('S'), c('A'), c('B')]);
		const a = entry(p, c('A'));
		expect(a).toMatchObject({ kind: 'concept', status: 'new' });
		expect(a.kind === 'concept' && a.imported).toMatchObject({
			prefLabels: [{ text: 'Alpha', lang: 'en' }], altLabels: [{ text: 'Alef', lang: 'en' }], definitions: [{ text: 'First.', lang: '' }],
			notation: ['A1'], schemeIri: c('S'), topConcept: true, mappings: [{ kind: 'exactMatch', target: 'http://other.example/Alpha' }]
		});
	});

	it('folds narrower into broader, and accepts one half of related, reporting it as info', () => {
		const p = plan(`
ex:A a skos:Concept ; skos:prefLabel "A"@en ; skos:narrower ex:B ; skos:related ex:C .
ex:B a skos:Concept ; skos:prefLabel "B"@en .
ex:C a skos:Concept ; skos:prefLabel "C"@en .`);
		const b = entry(p, c('B'));
		expect(b.kind === 'concept' && b.imported.broader).toEqual([c('A')]);
		const a = entry(p, c('A'));
		expect(a.kind === 'concept' && a.imported.related).toEqual([c('C')]);
		const cc = entry(p, c('C'));
		expect(cc.kind === 'concept' && cc.imported.related).toEqual([c('A')]);
		expect(p.info.map((i) => i.code)).toEqual(expect.arrayContaining(['one-sided-related', 'one-sided-hierarchy']));
		expect(p.errors).toEqual([]);
	});

	it('shows a changed definition per language, and a new language as an addition (STORY-481)', () => {
		const existing = fixtureVocabulary();
		existing.concepts = existing.concepts.map((x) => (x.iri === c('Employee') ? { ...x, definitions: [{ text: 'A person employed by the organisation.', lang: 'en' }] } : x));
		const p = plan(`
ex:Employee a skos:Concept ; skos:prefLabel "Employee"@en ;
  skos:definition "A worker."@en , "Eine angestellte Person."@de .`, existing);
		const e = entry(p, c('Employee'));
		expect(e.status).toBe('changed');
		expect(e.changes.filter((x) => x.property.startsWith('definition')).map((x) => [x.property, x.before, x.after]).sort()).toEqual([
			['definition@de', '', 'Eine angestellte Person.'],
			['definition@en', 'A person employed by the organisation.', 'A worker.']
		]);
	});

	it('compares with the loaded vocabulary: unchanged, changed per property, conflicting', () => {
		const existing = fixtureVocabulary();
		const p = plan(`
ex:Employee a skos:Concept ; skos:prefLabel "Employee"@en ; skos:definition "A person employed by the organisation." .
ex:Manager a skos:Concept ; skos:prefLabel "Manager"@en ; skos:definition "A leader." ; skos:altLabel "Boss"@en .
ex:Contractor a skos:Concept ; skos:prefLabel "Freelancer"@en .
ex:Brand a skos:Concept ; skos:prefLabel "Brand"@en .`, existing);
		expect(entry(p, c('Employee')).status).toBe('unchanged');
		const manager = entry(p, c('Manager'));
		expect(manager.status).toBe('changed');
		expect(manager.changes.map((x) => x.property).sort()).toEqual(['altLabel', 'definition']);
		expect(manager.changes.find((x) => x.property === 'definition')).toMatchObject({ before: 'An employee who leads others.', after: 'A leader.' });
		const contractor = entry(p, c('Contractor'));
		expect(contractor.status).toBe('conflicting');
		expect(contractor.reason).toMatch(/preferred label.*en/i);
		expect(entry(p, c('Brand')).status).toBe('new');
		expect(p.counts).toMatchObject({ unchanged: 1, changed: 1, conflicting: 1, new: 1 });
	});

	it('a field the file leaves out never counts as a change', () => {
		const p = plan(`ex:Manager a skos:Concept ; skos:prefLabel "Manager"@en .`, fixtureVocabulary());
		expect(entry(p, c('Manager')).status).toBe('unchanged');
	});

	describe('scheme diff, per language (STORY-622)', () => {
		it('reports one PropertyChange per language that differs, naming the language that changed', () => {
			const existing = fixtureVocabulary();
			const p = plan(`<${SCHEME}> a skos:ConceptScheme ; skos:prefLabel "Workforce" , "Belegschaft"@de .`, existing);
			const s = entry(p, SCHEME);
			expect(s.status).toBe('changed');
			expect(s.changes).toEqual([{ property: 'name@de', before: '', after: 'Belegschaft' }]);
		});

		it('is unchanged when every language of the name/description already matches', () => {
			const existing = fixtureVocabulary();
			const p = plan(`<${SCHEME}> a skos:ConceptScheme ; skos:prefLabel "Workforce" ; rdfs:comment "People who work here." .`, existing);
			expect(entry(p, SCHEME).status).toBe('unchanged');
		});

		it('a scheme new to the vocabulary is "new" with the LangText[] import carried through unchanged', () => {
			const p = plan('ex:S a skos:ConceptScheme ; skos:prefLabel "Lifecycle"@en , "Lebenszyklus"@de .');
			const s = entry(p, c('S'));
			expect(s.status).toBe('new');
			expect(s.kind === 'scheme' && s.imported.name).toEqual([{ text: 'Lifecycle', lang: 'en' }, { text: 'Lebenszyklus', lang: 'de' }]);
		});
	});

	it('flags a notation already used in the same scheme as conflicting', () => {
		const p = plan(`
ex:Boss a skos:Concept ; skos:prefLabel "Boss"@en ; skos:inScheme <${SCHEME}> ; skos:notation "E-1" .
ex:Other a skos:Concept ; skos:prefLabel "Other"@en ; skos:inScheme ex:Else ; skos:notation "E-1" .`, fixtureVocabulary());
		expect(entry(p, c('Boss')).status).toBe('conflicting');
		expect(entry(p, c('Boss')).reason).toMatch(/notation E-1/);
		expect(entry(p, c('Other')).status).toBe('new');
	});

	it('lists similar existing concepts for a new one, as a homonym or duplicate candidate', () => {
		const p = plan(`ex:Employees a skos:Concept ; skos:prefLabel "Employees"@en .`, fixtureVocabulary());
		expect(p.similar).toEqual([expect.objectContaining({ importedIri: c('Employees'), existingIri: c('Employee') })]);
	});

	it('lists unsupported constructs under skipped with a reason, grouped, never silently dropped', () => {
		const p = plan(`
@prefix skosxl: <http://www.w3.org/2008/05/skos-xl#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
ex:A a skos:Concept ; skos:prefLabel "A"@en ; skosxl:prefLabel ex:L1 ; skos:madeUp "x" ; foaf:name "Anna" ; dct:created "2026-01-01" .
ex:Thing a foaf:Person ; foaf:name "Bo" .`);
		const reasons = Object.fromEntries(p.skipped.map((s) => [s.predicate, s.reason]));
		expect(reasons['http://www.w3.org/2008/05/skos-xl#prefLabel']).toMatch(/SKOS-XL/);
		expect(reasons['http://www.w3.org/2004/02/skos/core#madeUp']).toMatch(/unknown/i);
		expect(reasons['http://xmlns.com/foaf/0.1/name']).toMatch(/not SKOS/i);
		expect(p.skipped.find((s) => s.predicate === 'http://xmlns.com/foaf/0.1/name')!.count).toBe(2);
		expect(p.skipped.some((s) => s.predicate === 'http://purl.org/dc/terms/created')).toBe(true);
	});

	it('reports a node that is a concept and a scheme, or a concept and a collection, as an error and leaves it out', () => {
		const p = plan(`
ex:X a skos:Concept, skos:ConceptScheme ; skos:prefLabel "X"@en .
ex:Y a skos:Concept, skos:Collection ; skos:prefLabel "Y"@en .
ex:Z a skos:Concept ; skos:prefLabel "Z"@en .`);
		expect(p.errors.map((e) => e.code)).toEqual(['disjoint-types', 'disjoint-types']);
		expect(p.entries.map((e) => e.iri)).toEqual([c('Z')]);
	});

	it('reports a reflexive relation as an error and drops that link', () => {
		const p = plan(`ex:A a skos:Concept ; skos:prefLabel "A"@en ; skos:broader ex:A ; skos:related ex:A .`);
		expect(p.errors.map((e) => e.code)).toEqual(['reflexive-relation', 'reflexive-relation']);
		const a = entry(p, c('A'));
		expect(a.kind === 'concept' && [a.imported.broader, a.imported.related]).toEqual([[], []]);
	});

	it('notes a relation to a concept that neither the file nor the vocabulary defines', () => {
		const p = plan(`ex:A a skos:Concept ; skos:prefLabel "A"@en ; skos:broader ex:Missing .`);
		expect(p.info.some((i) => i.code === 'undefined-concept' && i.message.includes('Missing'))).toBe(true);
	});

	it('reads an ordered and an unordered collection with its members', () => {
		const p = plan(`
ex:Col a skos:Collection ; skos:prefLabel "Col"@en ; skos:member ex:A .
ex:Ord a skos:OrderedCollection ; skos:prefLabel "Ord"@en ; skos:memberList ( ex:B ex:A ) .
ex:A a skos:Concept ; skos:prefLabel "A"@en .
ex:B a skos:Concept ; skos:prefLabel "B"@en .`);
		const ord = entry(p, c('Ord'));
		expect(ord.kind === 'collection' && ord.imported).toMatchObject({ ordered: true, members: [c('B'), c('A')] });
		expect(entry(p, c('Col')).kind).toBe('collection');
	});

	it('refuses an unsafe IRI, an oversized literal and files over the caps with a message', () => {
		const escaped = 'ex:A a skos:Concept ; skos:exactMatch <http://x/a' + String.fromCharCode(92) + 'u007Bb> .';
		expect(() => parseSkosTurtle(P + escaped)).toThrow(ImportRefused);
		expect(() => parseSkosTurtle(P + `ex:A a skos:Concept ; skos:prefLabel "${'x'.repeat(5000)}"@en .`)).toThrow(ImportRefused);
		expect(() => parseSkosTurtle('ex:A a skos:Concept .')).toThrow(/Turtle/);
		expect(() => parseSkosTurtle(P + 'ex:A a skos:Concept .', { maxBytes: 10 })).toThrow(/too large/i);
		expect(() => parseSkosTurtle(P + 'ex:A a skos:Concept . ex:B a skos:Concept .', { maxConcepts: 1 })).toThrow(/more than 1 concepts/);
	});

	it('is pure and deterministic: the same text gives the same plan', () => {
		expect(plan(file)).toEqual(plan(file));
	});

	it('takes the STORY-411 export as input: nothing in the vocabulary is new or changed', () => {
		const existing = fixtureVocabulary();
		const exported = serializeSkosTurtle(existing, {});
		const p = buildImportPlan(parseSkosTurtle(exported), existing);
		expect(p.errors).toEqual([]);
		expect(p.counts).toMatchObject({ new: 0, changed: 0, conflicting: 0 });
		expect(p.counts.unchanged).toBe(existing.concepts.length + existing.collections.length + existing.schemes.length);
	});
});

describe('parseSkosTurtle default import language (STORY-682)', () => {
	const parse = (t: string, language?: string) => parseSkosTurtle(P + t, {}, language === undefined ? undefined : { language });

	it('omitting options preserves today\'s exact behavior (untagged literal stays lang: "")', () => {
		const p = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha" .');
		expect(p.concepts[0].prefLabels).toEqual([{ text: 'Alpha', lang: '' }]);
	});

	it('passing an empty options object preserves today\'s exact behavior', () => {
		const p = parse('ex:A a skos:Concept ; skos:prefLabel "Alpha" .');
		expect(p.concepts[0].prefLabels).toEqual([{ text: 'Alpha', lang: '' }]);
	});

	it('tags an untagged prefLabel/altLabel/hiddenLabel/definition/scopeNote with the default language', () => {
		const p = parse(`
ex:A a skos:Concept ; skos:prefLabel "Alpha" ; skos:altLabel "Alf" ; skos:hiddenLabel "Alf2" ;
  skos:definition "First." ; skos:scopeNote "Note." .`, 'de');
		expect(p.concepts[0]).toMatchObject({
			prefLabels: [{ text: 'Alpha', lang: 'de' }],
			altLabels: [{ text: 'Alf', lang: 'de' }],
			hiddenLabels: [{ text: 'Alf2', lang: 'de' }],
			definitions: [{ text: 'First.', lang: 'de' }],
			scopeNotes: [{ text: 'Note.', lang: 'de' }]
		});
	});

	it('leaves a concept literal that already carries an explicit @lang untouched', () => {
		const p = parse('ex:A a skos:Concept ; skos:prefLabel "Alpha"@en .', 'de');
		expect(p.concepts[0].prefLabels).toEqual([{ text: 'Alpha', lang: 'en' }]);
	});

	it('tags an untagged scheme name (rdfs:label/skos:prefLabel) and description (rdfs:comment) the same way', () => {
		const p = parse('ex:S a skos:ConceptScheme ; rdfs:label "Glossary" ; rdfs:comment "A glossary." .', 'de');
		expect(p.schemes[0].name).toEqual([{ text: 'Glossary', lang: 'de' }]);
		expect(p.schemes[0].description).toEqual([{ text: 'A glossary.', lang: 'de' }]);
	});

	it('leaves an already-tagged scheme name/description untouched', () => {
		const p = parse('ex:S a skos:ConceptScheme ; rdfs:label "Glossary"@en ; rdfs:comment "A glossary."@en .', 'de');
		expect(p.schemes[0].name).toEqual([{ text: 'Glossary', lang: 'en' }]);
		expect(p.schemes[0].description).toEqual([{ text: 'A glossary.', lang: 'en' }]);
	});

	it('never applies the default to notation, example, editorialNote or the Dublin Core fields', () => {
		const p = parse(`
ex:A a skos:Concept ; skos:prefLabel "Alpha"@en ; skos:notation "A1" ; skos:example "e.g." ; skos:editorialNote "note" .
ex:S a skos:ConceptScheme ; rdfs:label "Glossary"@en ; dct:title "T" ; dct:creator "C" ; dct:publisher "P" ; dct:rights "R" .`, 'de');
		expect(p.concepts[0]).toMatchObject({ notation: ['A1'], example: ['e.g.'], editorialNote: ['note'] });
		expect(p.schemes[0]).toMatchObject({ title: 'T', creator: 'C', publisher: 'P', rights: 'R' });
	});

	it('does not add a same-subject/same-predicate collision guard: a defaulted duplicate surfaces via validateConceptDraft, unchanged', () => {
		// Untagged + an explicit @de prefLabel defaulting to 'de' collide; parseSkosTurtle itself applies no guard --
		// both literals are carried through as-is (pushUnique keeps distinct LangText values) for validateConceptDraft to reject later.
		const p = parse('ex:A a skos:Concept ; skos:prefLabel "Alpha" , "Alpha-DE"@de .', 'de');
		expect(p.concepts[0].prefLabels).toEqual(expect.arrayContaining([{ text: 'Alpha', lang: 'de' }, { text: 'Alpha-DE', lang: 'de' }]));
	});
});

describe('parseSkosTurtle defaulted-literal provenance (STORY-685)', () => {
	it('records every untagged literal the default tagged, naming the base property (no @lang suffix)', () => {
		const p = parseSkosTurtle(P + `
ex:S a skos:ConceptScheme ; rdfs:label "Glossary" ; rdfs:comment "A glossary." .
ex:A a skos:Concept ; skos:prefLabel "Alpha" ; skos:definition "First." .`, {}, { language: 'de' });
		expect(p.defaultedLiterals).toEqual(expect.arrayContaining([
			{ iri: c('S'), property: 'name', lang: 'de' },
			{ iri: c('S'), property: 'description', lang: 'de' },
			{ iri: c('A'), property: 'prefLabel', lang: 'de' },
			{ iri: c('A'), property: 'definition', lang: 'de' }
		]));
		expect(p.defaultedLiterals).toHaveLength(4);
	});

	it('never records an already-tagged literal as defaulted', () => {
		const p = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha"@en .', {}, { language: 'de' });
		expect(p.defaultedLiterals).toEqual([]);
	});

	it('records nothing when no default language is given (today\'s exact behavior, no markers anywhere)', () => {
		const p = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha" .');
		expect(p.defaultedLiterals).toEqual([]);
	});

	it('merges the collection extraction site\'s defaulted-literal record into its own', () => {
		const p = parseSkosTurtle(P + 'ex:Col a skos:Collection ; skos:prefLabel "Col" .', {}, { language: 'de' });
		expect(p.defaultedLiterals).toEqual([{ iri: c('Col'), property: 'prefLabel', lang: 'de' }]);
	});
});

describe('buildImportPlan flags defaulted literals (STORY-685)', () => {
	it('marks a new concept/scheme/collection entry\'s hasDefaultedLanguage when any of its literals was defaulted', () => {
		const parsed = parseSkosTurtle(`${P}
ex:S a skos:ConceptScheme ; rdfs:label "Glossary" .
ex:A a skos:Concept ; skos:prefLabel "Alpha" ; skos:inScheme ex:S .
ex:Col a skos:Collection ; skos:prefLabel "Col" .`, {}, { language: 'de' });
		const result = buildImportPlan(parsed, empty);
		expect(entry(result, c('S')).hasDefaultedLanguage).toBe(true);
		expect(entry(result, c('A')).hasDefaultedLanguage).toBe(true);
		expect(entry(result, c('Col')).hasDefaultedLanguage).toBe(true);
	});

	it('leaves hasDefaultedLanguage unset on a new entry when no literal was defaulted', () => {
		const parsed = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha"@en .', {}, { language: 'de' });
		const result = buildImportPlan(parsed, empty);
		expect(entry(result, c('A')).hasDefaultedLanguage).toBeFalsy();
	});

	it('marks a changed concept\'s per-language PropertyChange as defaulted, naming the same language line, and leaves the other language untouched', () => {
		const existing = fixtureVocabulary();
		const parsed = parseSkosTurtle(`${P}
ex:Employee a skos:Concept ; skos:prefLabel "Employee"@en ;
  skos:definition "Ein Arbeiter." , "A new text."@en .`, {}, { language: 'de' });
		const result = buildImportPlan(parsed, existing);
		const e = entry(result, c('Employee'));
		const de = e.changes.find((x) => x.property === 'definition@de');
		const en = e.changes.find((x) => x.property === 'definition@en');
		expect(de?.defaulted).toBe(true);
		expect(en?.defaulted).toBeFalsy();
	});

	it('marks a changed scheme\'s per-language PropertyChange as defaulted the same way', () => {
		const existing = fixtureVocabulary();
		const parsed = parseSkosTurtle(`${P}<${SCHEME}> a skos:ConceptScheme ; skos:prefLabel "Belegschaft" .`, {}, { language: 'de' });
		const result = buildImportPlan(parsed, existing);
		const s = entry(result, SCHEME);
		expect(s.changes).toEqual([{ property: 'name@de', before: '', after: 'Belegschaft', defaulted: true }]);
	});

	it('shows no defaulted markers anywhere when no default language was given, identical to today\'s rendering', () => {
		const existing = fixtureVocabulary();
		const parsed = parseSkosTurtle(P + `
ex:Employee a skos:Concept ; skos:prefLabel "Employee"@en ; skos:definition "A worker." .
ex:New a skos:Concept ; skos:prefLabel "New"@en .`, {}, {});
		const result = buildImportPlan(parsed, existing);
		expect(result.entries.every((e) => !e.hasDefaultedLanguage)).toBe(true);
		expect(result.entries.flatMap((e) => e.changes).every((ch) => !ch.defaulted)).toBe(true);
	});

	it('writes an ordinary tagged literal with no hidden metadata; the marker is preview-only', () => {
		const parsed = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha" .', {}, { language: 'de' });
		const result = buildImportPlan(parsed, empty);
		const a = entry(result, c('A'));
		expect(a.kind === 'concept' && a.imported.prefLabels).toEqual([{ text: 'Alpha', lang: 'de' }]);
		expect(a.kind === 'concept' && Object.keys(a.imported.prefLabels[0])).toEqual(['text', 'lang']);
	});
});

describe('parseSkosTurtle threads its default language into collections (STORY-683)', () => {
	it('tags an untagged collection prefLabel with the same options.language parseSkosTurtle was given', () => {
		const p = parseSkosTurtle(P + 'ex:Col a skos:Collection ; skos:prefLabel "Col" .', {}, { language: 'de' });
		expect(p.collections[0].prefLabels).toEqual([{ text: 'Col', lang: 'de' }]);
	});

	it('leaves a collection prefLabel untagged when no default language is given, as today', () => {
		const p = parseSkosTurtle(P + 'ex:Col a skos:Collection ; skos:prefLabel "Col" .');
		expect(p.collections[0].prefLabels).toEqual([{ text: 'Col', lang: '' }]);
	});
});

describe('ParsedImport.similar merges into the plan (STORY-626)', () => {
	it('carries a reader-supplied similar match (e.g. an in-file near-duplicate) alongside new-vs-existing matches', () => {
		const parsed = parseSkosTurtle(P + 'ex:A a skos:Concept ; skos:prefLabel "Alpha"@en .');
		const withSimilar = { ...parsed, similar: [{ importedIri: c('A'), existingIri: c('B'), match: 'similar' as const, via: 'preferred' as const, label: 'Beta' }] };
		const p = buildImportPlan(withSimilar, empty);
		expect(p.similar).toEqual([{ importedIri: c('A'), existingIri: c('B'), match: 'similar', via: 'preferred', label: 'Beta' }]);
		expect(p.counts.similar).toBe(1);
	});
});
