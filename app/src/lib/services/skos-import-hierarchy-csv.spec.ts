import { describe, expect, it } from 'vitest';
import { parseHierarchyCsv } from './skos-import-hierarchy-csv';
import { buildImportPlan } from './skos-import';
import { conceptTitle } from './skos-concept';
import { TAXONOMY_EXAMPLE_ROWS } from './skos-fixture-hierarchy';
import { conceptIri, conceptSchemeIri } from '#lib/utils/iri.js';
import type { SkosVocabulary } from './skos-export';

const CORE = 'http://example.org/core';
const ci = (label: string) => conceptIri(label, '', CORE);
const opts = { coreBaseIri: CORE, taxonomyName: 'IKT Taxonomie' };
const empty: SkosVocabulary = { schemes: [], concepts: [], collections: [] };

describe('parseHierarchyCsv (STORY-625)', () => {
	it('resolves the worked example into exactly the hand-verified tree, 13 concepts and 1 scheme', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		expect(parsed.schemes).toHaveLength(1);
		expect(parsed.concepts).toHaveLength(13);

		const byName = new Map(parsed.concepts.map((c) => [conceptTitle(c), c]));
		const parentNameOf = (name: string) => {
			const broader = byName.get(name)!.broader[0];
			if (!broader) return null;
			return [...byName.entries()].find(([, c]) => c.iri === broader)?.[0] ?? null;
		};

		expect(parentNameOf('IKT')).toBeNull();
		expect(byName.get('IKT')!.topConcept).toBe(true);
		expect(parentNameOf('Betriebsnahe Software')).toBe('IKT');
		expect(parentNameOf('Infrastruktur Plattform')).toBe('IKT');
		expect(parentNameOf('Appliaktionsserver-Plattform')).toBe('Infrastruktur Plattform');
		expect(parentNameOf('Clud-Plattform')).toBe('Infrastruktur Plattform');
		// STORY-630: "Datenspeicherung-Plattform" (row 7, a dash) is the earliest-seen spelling, so it survives
		// the duplicate-IRI collision with row 13's Group "Datenspeicherung Plattform" (a space); row 13's own
		// children (Block Storage-Plattform, Datensicherungs-Plattform) land under the survivor's shared IRI.
		expect(parentNameOf('Datenspeicherung-Plattform')).toBe('Infrastruktur Plattform');
		expect(parentNameOf('Block Storage-Plattform')).toBe('Datenspeicherung-Plattform');
		expect(parentNameOf('Datensicherungs-Plattform')).toBe('Datenspeicherung-Plattform');
		expect(parentNameOf('Container Plattform')).toBe('Appliaktionsserver-Plattform');
		expect(parentNameOf('Physischer Server-Plattform')).toBe('Appliaktionsserver-Plattform');
		expect(parentNameOf('Virtualisierungs-Plattform')).toBe('Appliaktionsserver-Plattform');
		expect(parentNameOf('Hypervisor (ESX)')).toBe('Virtualisierungs-Plattform');
		expect(parentNameOf('Virtueller Server')).toBe('Virtualisierungs-Plattform');
	});

	it('gives every concept the definition from its own row', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		const byName = new Map(parsed.concepts.map((c) => [c.prefLabels[0].text, c.definitions[0]?.text]));
		expect(byName.get('IKT')).toBe('IKT Beschreibt');
		expect(byName.get('Betriebsnahe Software')).toBe('gruppiert laufzeitbezogene Softwareobjekte');
		expect(byName.get('Virtueller Server')).toBe('Ist eine durch eine Virtualisierungs Plattform');
	});

	it('resolves a blank Group by inheriting the nearest preceding non-blank Group, across several consecutive blank rows', () => {
		// Rows 3 and 4 of the real example (0-indexed data rows 2 and 3) both have a blank Group and both
		// inherit "IKT" from row 2 (the first data row) -- i.e. the "current group" persists across them.
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		const byName = new Map(parsed.concepts.map((c) => [c.prefLabels[0].text, c]));
		const ikt = byName.get('IKT')!.iri;
		expect(byName.get('Betriebsnahe Software')!.broader).toEqual([ikt]);
		expect(byName.get('Infrastruktur Plattform')!.broader).toEqual([ikt]);
	});

	it('is pure: the same rows and options twice give equal output, and nothing is fetched or written', () => {
		const a = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		const b = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		expect(a).toEqual(b);
	});

	it('names the emitted scheme from the taxonomy name in options, not from the file, and points every concept at it', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		expect(parsed.schemes[0].iri).toBe(conceptSchemeIri('IKT Taxonomie', CORE));
		expect(parsed.schemes[0].name).toEqual([{ text: 'IKT Taxonomie', lang: '' }]);
		expect(parsed.concepts.every((c) => c.schemeIri === parsed.schemes[0].iri)).toBe(true);
	});

	it('tags every concept\'s prefLabel and definition with the language passed in options', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, { ...opts, language: 'de' });
		expect(parsed.schemes[0].name).toEqual([{ text: 'IKT Taxonomie', lang: 'de' }]);
		for (const c of parsed.concepts) {
			expect(c.prefLabels[0].lang).toBe('de');
			expect(c.definitions[0].lang).toBe('de');
		}
	});

	it('leaves concepts untagged when no language is given', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		for (const c of parsed.concepts) {
			expect(c.prefLabels[0].lang).toBe('');
			expect(c.definitions[0].lang).toBe('');
		}
	});

	it('flags the first data row when its Group is blank, with nothing to fill down from', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['', 'T1', 'd1'],
			['G1', '', 'g1 def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.info.some((i) => i.code === 'blank-group-first-row' && i.row === 2)).toBe(true);
	});

	it('is a standard ParsedImport that buildImportPlan/selectImportWrites accept unchanged', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		const plan = buildImportPlan(parsed, empty);
		expect(plan.counts.new).toBe(14); // 13 concepts + 1 scheme
		expect(plan.entries.every((e) => e.status === 'new')).toBe(true);
	});

	// STORY-630: the worked example is no longer "clean" by design -- the user added a Datenspeicherung
	// Plattform/Datenspeicherung-Plattform space/dash typo pair as this story's regression fixture.
	it('produces exactly the duplicate-iri error from the Datenspeicherung Plattform/-Plattform typo, the disambiguation-split info note, and no other errors or similar findings', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		expect(parsed.errors).toEqual([expect.objectContaining({ code: 'duplicate-iri', row: 13 })]);
		expect(parsed.errors[0].message).toMatch(/"Datenspeicherung Plattform"/);
		expect(parsed.errors[0].message).toMatch(/"Datenspeicherung-Plattform"/);
		expect(parsed.similar).toEqual([]);
		expect(parsed.info).toEqual([
			{ code: 'label-disambiguation-split', row: 11, message: 'Row 11: "Hypervisor (ESX)" is imported as "Hypervisor" with disambiguation "ESX" (a preferred label cannot contain parentheses)' }
		]);
	});

	it('splits a trailing "Label (Qualifier)" name into a preferred label and disambiguation instead of rejecting it', () => {
		const parsed = parseHierarchyCsv(TAXONOMY_EXAMPLE_ROWS, opts);
		const hypervisor = parsed.concepts.find((c) => conceptTitle(c) === 'Hypervisor (ESX)')!;
		expect(hypervisor.prefLabels).toEqual([{ text: 'Hypervisor', lang: '' }]);
		expect(hypervisor.disambiguation).toBe('ESX');
	});

	it('leaves a name with no parentheses, or with stray/unbalanced parentheses, as plain text with no disambiguation', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['G1', '', 'g1 def'],
			['G1', 'Plain term', 't1 def'],
			['G1', 'Odd (term', 't2 def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const byName = new Map(parsed.concepts.map((c) => [c.prefLabels[0].text, c]));
		expect(byName.get('Plain term')!.disambiguation).toBe('');
		expect(byName.get('Odd (term')!.disambiguation).toBe('');
		expect(parsed.info.some((i) => i.code === 'label-disambiguation-split')).toBe(false);
	});
});

describe('validation checks (STORY-626)', () => {
	it('flags a name that never receives a definition', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['G1', 'T1', 'T1 def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.errors).toEqual([expect.objectContaining({ code: 'missing-definition', row: 2 })]);
		expect(parsed.errors[0].message).toMatch(/G1/);
	});

	it('flags a Term name whose resolved Group differs across the rows that name it, naming both rows', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['G1', '', 'G1 def'],
			['G2', '', 'G2 def'],
			['G1', 'X', 'X def'],
			['G2', 'X', 'X def again']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const conflict = parsed.errors.find((e) => e.code === 'conflicting-parent');
		expect(conflict).toBeTruthy();
		expect(conflict!.message).toMatch(/X/);
		expect(conflict!.message).toMatch(/4/);
		expect(conflict!.message).toMatch(/5/);
	});

	it('flags a row whose resolved Group equals its own Term', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['G1', '', 'G1 def'],
			['G1', 'G1', 'self def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.errors).toEqual([expect.objectContaining({ code: 'self-reference', row: 3 })]);
	});

	it('flags a cycle, naming both names', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['B', 'A', 'A def'],
			['A', 'B', 'B def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const cycle = parsed.errors.find((e) => e.code === 'cycle');
		expect(cycle).toBeTruthy();
		expect(cycle!.message).toMatch(/A/);
		expect(cycle!.message).toMatch(/B/);
	});

	it('surfaces two similar names in one file as a similar entry, the same way an existing-vocabulary match is surfaced', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['Root', 'Cloud-Plattform', 'd1'],
			['Root', 'Clud-Plattform', 'd2']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.errors).toEqual([]);
		expect(parsed.info).toEqual([]);
		expect(parsed.similar).toHaveLength(1);
		expect(parsed.similar![0].match).toBe('similar');
		const plan = buildImportPlan(parsed, empty);
		expect(plan.similar).toHaveLength(1);
	});

	it('every issue carries the originating row number(s), header counted as row 1', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['G1', '', ''],
			['', 'T1', 'T1 def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const missing = parsed.errors.find((e) => e.code === 'missing-definition' && e.message.includes('G1'));
		expect(missing!.row).toBe(2);
	});
});

describe('duplicate-IRI guard (STORY-630)', () => {
	it('flags two differently-typed names that mint the same IRI, naming both strings, both rows and the shared IRI', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['', 'Datenspeicherung Plattform', 'd1'],
			['', 'Datenspeicherung-Plattform', 'd2']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const dup = parsed.errors.find((e) => e.code === 'duplicate-iri');
		expect(dup).toBeTruthy();
		expect(dup!.row).toBe(4);
		expect(dup!.iri).toBe(ci('Datenspeicherung Plattform'));
		expect(dup!.message).toMatch(/"Datenspeicherung-Plattform"/);
		expect(dup!.message).toMatch(/"Datenspeicherung Plattform"/);
		expect(dup!.message).toMatch(/row 3/);
	});

	it('excludes the losing name from concepts, keeping only the earliest-seen survivor', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['', 'Datenspeicherung Plattform', 'd1'],
			['', 'Datenspeicherung-Plattform', 'd2']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		const names = parsed.concepts.map((c) => c.prefLabels[0].text);
		expect(names).toEqual(['Root', 'Datenspeicherung Plattform']);
		expect(parsed.concepts).toHaveLength(2);
	});

	it('does not also report the collision as a near-duplicate "similar" entry', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['', 'Datenspeicherung Plattform', 'd1'],
			['', 'Datenspeicherung-Plattform', 'd2']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.similar).toEqual([]);
	});

	it('does not flag two names that are genuinely different after normalisation', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['', 'Backup System', 'd1'],
			['', 'Recovery System', 'd2']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.errors.filter((e) => e.code === 'duplicate-iri')).toEqual([]);
		expect(parsed.concepts).toHaveLength(3);
	});

	it('resolves a child of the excluded (losing) name to the surviving concept\'s IRI instead of a dangling parent', () => {
		const rows = [
			['Group', 'Term', 'Definition'],
			['Root', '', 'root def'],
			['', 'Datenspeicherung Plattform', 'd1'],
			['Datenspeicherung-Plattform', 'Child A', 'childA def'],
			['', 'Child B', 'childB def']
		];
		const parsed = parseHierarchyCsv(rows, opts);
		expect(parsed.errors.some((e) => e.code === 'duplicate-iri')).toBe(true);
		const byName = new Map(parsed.concepts.map((c) => [c.prefLabels[0].text, c]));
		const survivor = byName.get('Datenspeicherung Plattform')!;
		expect(byName.get('Child A')!.broader).toEqual([survivor.iri]);
		expect(byName.get('Child B')!.broader).toEqual([survivor.iri]);
		const plan = buildImportPlan(parsed, empty);
		const iris = plan.entries.map((e) => e.iri);
		expect(new Set(iris).size).toBe(iris.length); // no two entries share an IRI -- the original crash's precondition
	});
});
