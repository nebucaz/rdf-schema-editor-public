import { describe, expect, it, vi } from 'vitest';
import { buildExportFiles, runVocabularyExport, DEFAULT_EXPORT_SETTINGS } from './skos-export-actions';
import { SCHEME, fixtureConcepts, fixtureVocabulary } from './skos-fixture';
import type { ConceptScheme } from './skos-concept';
import { SKOS_SHAPES_TURTLE } from './skos-shapes';

const now = new Date('2026-11-17T10:00:00Z');

describe('buildExportFiles (STORY-414)', () => {
	it('exports one scheme as Turtle with a name carrying the scheme and the date', () => {
		const [file, ...rest] = buildExportFiles(fixtureVocabulary(), { ...DEFAULT_EXPORT_SETTINGS, schemeIri: SCHEME }, now);
		expect(file.name).toBe('workforce-2026-11-17.ttl');
		expect(file.mime).toBe('text/turtle');
		expect(file.content).toContain('Workforce thesaurus');
		expect(file.content).not.toContain('Cafeteria');
		expect(rest).toEqual([]);
	});

	it('exports every scheme under a vocabulary name', () => {
		const [file] = buildExportFiles(fixtureVocabulary(), DEFAULT_EXPORT_SETTINGS, now);
		expect(file.name).toBe('vocabulary-2026-11-17.ttl');
		expect(file.content).toContain('Cafeteria');
	});

	it('adds the shapes as a companion file only with Turtle', () => {
		const files = buildExportFiles(fixtureVocabulary(), { ...DEFAULT_EXPORT_SETTINGS, schemeIri: SCHEME, includeShapes: true }, now);
		expect(files.map((f) => f.name)).toEqual(['workforce-2026-11-17.ttl', 'workforce-2026-11-17.shapes.ttl']);
		expect(files[1].content).toBe(SKOS_SHAPES_TURTLE);
		const csv = buildExportFiles(fixtureVocabulary(), { ...DEFAULT_EXPORT_SETTINGS, format: 'csv', schemeIri: SCHEME, includeShapes: true }, now);
		expect(csv.map((f) => f.name)).toEqual(['workforce-2026-11-17.csv']);
		expect(csv[0].mime).toBe('text/csv;charset=utf-8');
		expect(csv[0].content.startsWith('﻿scheme,iri')).toBe(true);
	});

	it('passes the Turtle options through, and ignores them for CSV', () => {
		const withNotes = buildExportFiles(fixtureVocabulary(), { ...DEFAULT_EXPORT_SETTINGS, schemeIri: SCHEME, includeEditorialNotes: true }, now)[0];
		expect(withNotes.content).toContain('Check the HR wording');
		const csv = buildExportFiles(fixtureVocabulary(), { ...DEFAULT_EXPORT_SETTINGS, format: 'csv', includeEditorialNotes: true }, now)[0];
		expect(csv.content).not.toContain('Check the HR wording');
	});
});

describe('runVocabularyExport (STORY-640)', () => {
	const NS_A = 'https://ns-a.example';
	const NS_B = 'https://ns-b.example';
	const emptyScope = { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' };
	const schemeA: ConceptScheme = { iri: `${NS_A}#SchemeA`, name: [{ text: 'Scheme A', lang: '' }], description: [], scope: emptyScope };
	const schemeB: ConceptScheme = { iri: `${NS_B}#SchemeB`, name: [{ text: 'Scheme B', lang: '' }], description: [], scope: emptyScope };
	const conceptA = { ...fixtureConcepts[0], iri: `${NS_A}#ConceptA`, prefLabels: [{ text: 'Concept A', lang: 'en' }], schemeIri: schemeA.iri };
	const conceptB = { ...fixtureConcepts[0], iri: `${NS_B}#ConceptB`, prefLabels: [{ text: 'Concept B', lang: 'en' }], schemeIri: schemeB.iri };

	function deps() {
		return {
			fetchConceptSchemes: vi.fn(async (b: string) => (b === NS_A ? [schemeA] : [schemeB])),
			fetchConcepts: vi.fn(async (b: string) => (b === NS_A ? [conceptA] : [conceptB])),
			fetchCollections: vi.fn(async () => []),
			fetchClassLinks: vi.fn(async () => [])
		};
	}

	it("loads and serializes only the given namespace's data", async () => {
		const d = deps();
		const [file] = await runVocabularyExport(d, { ...DEFAULT_EXPORT_SETTINGS, namespaceBaseIri: NS_A }, now);
		expect(file.content).toContain('Concept A');
		expect(file.content).not.toContain('Concept B');
		expect(d.fetchConceptSchemes).toHaveBeenCalledWith(NS_A);
		expect(d.fetchConcepts).toHaveBeenCalledWith(NS_A);
		expect(d.fetchCollections).toHaveBeenCalledWith(NS_A);
	});

	it('combining namespaceBaseIri and schemeIri narrows to exactly one scheme within one namespace', async () => {
		const d = deps();
		const [file] = await runVocabularyExport(d, { ...DEFAULT_EXPORT_SETTINGS, namespaceBaseIri: NS_B, schemeIri: schemeB.iri }, now);
		expect(file.name).toBe('scheme-b-2026-11-17.ttl');
		expect(file.content).toContain('Concept B');
		expect(file.content).not.toContain('Concept A');
	});

	it('only loads class links when classExactMatch is set', async () => {
		const d = deps();
		await runVocabularyExport(d, { ...DEFAULT_EXPORT_SETTINGS, namespaceBaseIri: NS_A }, now);
		expect(d.fetchClassLinks).not.toHaveBeenCalled();
		await runVocabularyExport(d, { ...DEFAULT_EXPORT_SETTINGS, namespaceBaseIri: NS_A, classExactMatch: true }, now);
		expect(d.fetchClassLinks).toHaveBeenCalledTimes(1);
	});
});
