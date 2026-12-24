import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ImportVocabularyModal from './ImportVocabularyModal.svelte';
import { FIXTURE_BASE, fixtureVocabulary } from '#lib/services/skos-fixture.js';
import type { ImportWrites } from '#lib/services/skos-import-apply.js';
import type { GateFinding } from '#lib/services/gates/types.js';

const c = (id: string) => `${FIXTURE_BASE}#${id}`;
const TTL = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <${FIXTURE_BASE}#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
ex:Brand a skos:Concept ; skos:prefLabel "Brand"@en ; foaf:name "ignored" .
ex:Manager a skos:Concept ; skos:prefLabel "Manager"@en ; skos:definition "A leader." .
ex:Contractor a skos:Concept ; skos:prefLabel "Freelancer"@en .
ex:Employees a skos:Concept ; skos:prefLabel "Employees"@en .
`;

const file = (name: string, text: string) => new File([text], name, { type: 'text/plain' });

function setup(over: Record<string, unknown> = {}) {
	const onApply = vi.fn(async (_w: ImportWrites, _ns?: string) => ({ logProblem: null as string | null, findings: [] as GateFinding[] }));
	const onClose = vi.fn();
	render(ImportVocabularyModal, { props: { isOpen: true, existing: fixtureVocabulary(), onApply, onClose, ...over } });
	return { onApply, onClose };
}
async function choose(name: string, text: string) {
	await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file(name, text)] } });
	// The file is read asynchronously; Preview is enabled once its text is in.
	await waitFor(() => expect((screen.getByRole('button', { name: 'Preview import' }) as HTMLButtonElement).disabled).toBe(false));
	await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
}

describe('ImportVocabularyModal (STORY-418)', () => {
	it('previews a Turtle file with counts per category and writes nothing yet', async () => {
		const { onApply } = setup();
		await choose('terms.ttl', TTL);
		expect(await screen.findByRole('tab', { name: 'New (2)' })).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'Changed (1)' })).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'Conflicting (1)' })).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'Similar (1)' })).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'Skipped (1)' })).toBeTruthy();
		expect(onApply).not.toHaveBeenCalled();
	});

	it('shows skipped content as a visible banner', async () => {
		setup();
		await choose('terms.ttl', TTL);
		expect(await screen.findByText(/1 triple was not imported/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('tab', { name: 'Skipped (1)' }));
		expect(screen.getByText(/Not SKOS/)).toBeTruthy();
	});

	it('applies the default selection: new entries in, changed and conflicting entries kept as they are', async () => {
		const { onApply } = setup();
		await choose('terms.ttl', TTL);
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
		const writes = onApply.mock.calls[0][0];
		expect(writes.source).toBe('terms.ttl');
		expect(writes.concepts.map((w) => w.iri).sort()).toEqual([c('Brand'), c('Employees')].sort());
	});

	it('takes the imported version when the user chooses it, and skips an unticked new entry', async () => {
		const { onApply } = setup();
		await choose('terms.ttl', TTL);
		await fireEvent.click(await screen.findByLabelText('Import Brand'));
		await fireEvent.click(screen.getByRole('tab', { name: 'Changed (1)' }));
		await fireEvent.change(screen.getByLabelText('Decision for Manager'), { target: { value: 'take' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const writes = onApply.mock.calls[0][0];
		expect(writes.concepts.map((w) => [w.iri, w.mode]).sort()).toEqual([[c('Employees'), 'insert'], [c('Manager'), 'update']].sort());
	});

	it('marks a similar concept as the same as an existing one', async () => {
		const { onApply } = setup();
		await choose('terms.ttl', TTL);
		await fireEvent.click(await screen.findByRole('tab', { name: 'Similar (1)' }));
		await fireEvent.change(screen.getByLabelText('Same as for Employees'), { target: { value: c('Employee') } });
		await fireEvent.click(screen.getByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const writes = onApply.mock.calls[0][0];
		expect(writes.concepts.find((w) => w.iri === c('Employee'))).toMatchObject({ mode: 'update' });
		expect(writes.concepts.some((w) => w.iri === c('Employees'))).toBe(false);
	});

	it('shows the result and the gate findings with Open links after Apply', async () => {
		const findings = [{ gateId: 'concept-without-definition', stage: 'vocabulary', severity: 'warning', elementIri: c('Brand'), message: 'Brand has no definition' }];
		setup({ onApply: vi.fn(async () => ({ logProblem: 'Saved, but the change log entry failed: down', findings })) });
		await choose('terms.ttl', TTL);
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		expect(await screen.findByText(/Imported "terms.ttl"/)).toBeTruthy();
		expect(screen.getByText('Brand has no definition')).toBeTruthy();
		expect(screen.getByText(/change log entry failed/)).toBeTruthy();
		const open = screen.getByRole('link', { name: 'Open' }) as HTMLAnchorElement;
		expect(open.getAttribute('href')).toContain(`/vocabulary?concept=${encodeURIComponent(c('Brand'))}`);
	});

	it('shows a parse error and stays on the file step', async () => {
		const { onApply } = setup();
		await choose('broken.ttl', 'this is not turtle');
		expect(await screen.findByText(/Not valid Turtle/)).toBeTruthy();
		expect(screen.queryByRole('tab', { name: /New/ })).toBeNull();
		expect(onApply).not.toHaveBeenCalled();
	});

	it('reads a CSV file and offers a mapping for columns it does not know', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'Begriff,Erklaerung\r\nTerm,Meaning\r\n')] } });
		expect(await screen.findByLabelText('Column Begriff')).toBeTruthy();
		await fireEvent.change(screen.getByLabelText('Column Begriff'), { target: { value: 'prefLabel' } });
		await fireEvent.change(screen.getByLabelText('Language for column Begriff'), { target: { value: 'de' } });
		await fireEvent.change(screen.getByLabelText('Column Erklaerung'), { target: { value: 'definition' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('tab', { name: 'New (1)' })).toBeTruthy();
	});
});

describe('Import language controls (STORY-624)', () => {
	it('offers an Import language field for a CSV file and for Turtle alike (STORY-684)', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel\r\nFoo\r\n')] } });
		expect(await screen.findByLabelText('Import language')).toBeTruthy();
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', TTL)] } });
		await screen.findByText('Where it lands');
		expect(screen.getByLabelText('Import language')).toBeTruthy();
	});

	it('leaving the import language blank preserves today\'s exact behaviour (untagged columns import untagged)', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel,definition\r\nFoo,Desc\r\n')] } });
		await screen.findByText('Where it lands');
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.concepts[0].draft.prefLabels).toEqual([{ text: 'Foo', lang: '' }]);
		expect(w.concepts[0].draft.definitions).toEqual([{ text: 'Desc', lang: '' }]);
	});

	it('tags every column lacking its own @lang with the dialog-level default, leaving an explicitly-tagged column alone', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel,definition@en\r\nFoo,Desc\r\n')] } });
		await fireEvent.input(await screen.findByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.concepts[0].draft.prefLabels).toEqual([{ text: 'Foo', lang: 'de' }]);
		expect(w.concepts[0].draft.definitions).toEqual([{ text: 'Desc', lang: 'en' }]);
	});

	it('maps an unknown column to any field plus a freely-typed language tag', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'Begriff,Notiz\r\nFoo,Une note\r\n')] } });
		await fireEvent.change(await screen.findByLabelText('Column Begriff'), { target: { value: 'prefLabel' } });
		await fireEvent.change(await screen.findByLabelText('Column Notiz'), { target: { value: 'definition' } });
		await fireEvent.input(screen.getByLabelText('Language for column Notiz'), { target: { value: 'fr' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.concepts[0].draft.definitions).toEqual([{ text: 'Une note', lang: 'fr' }]);
	});

	it('rejects an invalid dialog-level language tag before Preview import can proceed', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel\r\nFoo\r\n')] } });
		await fireEvent.input(await screen.findByLabelText('Import language'), { target: { value: '!!not-valid' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid language tag/);
		expect(onApply).not.toHaveBeenCalled();
	});

	it('rejects an invalid per-column language tag before Preview import can proceed', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'Begriff\r\nFoo\r\n')] } });
		await fireEvent.change(await screen.findByLabelText('Column Begriff'), { target: { value: 'prefLabel' } });
		await fireEvent.input(screen.getByLabelText('Language for column Begriff'), { target: { value: '!!bad' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid language tag/);
		expect(onApply).not.toHaveBeenCalled();
	});

	it('carries the Import language field into writes.primaryLanguage (auto-translate-voc STORY-680)', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel\r\nFoo\r\n')] } });
		await fireEvent.input(await screen.findByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		expect(onApply.mock.calls[0][0].primaryLanguage).toBe('de');
	});

	it('leaves writes.primaryLanguage unset when no Import language is given', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.csv', 'prefLabel\r\nFoo\r\n')] } });
		await screen.findByLabelText('Import language');
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		expect(onApply.mock.calls[0][0].primaryLanguage).toBeUndefined();
	});
});

describe('Import language for Turtle (STORY-684)', () => {
	const TTL_UNTAGGED = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <${FIXTURE_BASE}#> .
ex:Brand a skos:Concept ; skos:prefLabel "Brand" ; skos:definition "A mark." .
`;

	it('leaving it blank for a Turtle file preserves today\'s exact behavior (untagged literals import untagged)', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await choose('terms.ttl', TTL_UNTAGGED);
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.concepts[0].draft.prefLabels).toEqual([{ text: 'Brand', lang: '' }]);
		expect(w.concepts[0].draft.definitions).toEqual([{ text: 'A mark.', lang: '' }]);
		expect(w.primaryLanguage).toBeUndefined();
	});

	it('setting it and previewing a Turtle file tags every untagged literal with that language', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', TTL_UNTAGGED)] } });
		await screen.findByText('Where it lands');
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.concepts[0].draft.prefLabels).toEqual([{ text: 'Brand', lang: 'de' }]);
		expect(w.concepts[0].draft.definitions).toEqual([{ text: 'A mark.', lang: 'de' }]);
	});

	it('an invalid language tag blocks Preview import for Turtle, the same way it already does for CSV', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', TTL_UNTAGGED)] } });
		await screen.findByText('Where it lands');
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: '!!not-valid' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid language tag/);
		expect(onApply).not.toHaveBeenCalled();
	});

	it('sets the new scheme\'s primaryLanguage to the chosen Import language on a Turtle import', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		const ttlWithScheme = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix ex: <${FIXTURE_BASE}#> .
ex:S a skos:ConceptScheme ; rdfs:label "Glossary" .
ex:Brand a skos:Concept ; skos:prefLabel "Brand" ; skos:inScheme ex:S .
`;
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', ttlWithScheme)] } });
		await screen.findByText('Where it lands');
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.primaryLanguage).toBe('de');
		expect(w.schemes[0].scheme.name).toEqual([{ text: 'Glossary', lang: 'de' }]);
	});
});

describe('Preview marks auto-tagged literals (STORY-685)', () => {
	const TTL_MIXED = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <${FIXTURE_BASE}#> .
ex:Brand a skos:Concept ; skos:prefLabel "Brand" .
ex:Manager a skos:Concept ; skos:prefLabel "Manager"@en ; skos:definition "A leader." .
`;

	async function previewWithLanguage(lang: string) {
		setup({ existing: lang ? fixtureVocabulary() : { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', TTL_MIXED)] } });
		await screen.findByText('Where it lands');
		if (lang) await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: lang } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
	}

	it('marks a new entry with a defaulted literal, next to its title, without a per-label list', async () => {
		await previewWithLanguage('de');
		const brandRow = (await screen.findByLabelText('Import Brand')).closest('li')!;
		expect(brandRow.textContent).toMatch(/default language/i);
	});

	it('does not mark a new entry when no default language was given at all', async () => {
		await previewWithLanguage('');
		const brandRow = (await screen.findByLabelText('Import Brand')).closest('li')!;
		expect(brandRow.textContent).not.toMatch(/default language/i);
	});

	it('marks the defaulted PropertyChange line on the Changed tab, leaving the explicitly-tagged line unmarked', async () => {
		await previewWithLanguage('de');
		await fireEvent.click(await screen.findByRole('tab', { name: /^Changed/ }));
		const managerItem = screen.getByText('Manager').closest('li')!;
		expect(managerItem.textContent).toMatch(/definition.*default language/is);
	});

	it('shows no defaulted markers anywhere when "Import language" is left blank', async () => {
		await previewWithLanguage('');
		expect(screen.queryByText(/default language/i)).toBeNull();
	});
});

const HIERARCHY_EXAMPLE_PATH = path.resolve(process.cwd(), '../examples/Taxonomy_Examplte.xlsx');

describe('Hierarchical import dialog UI (STORY-628)', () => {
	const xlsxFile = (name: string) =>
		new File([readFileSync(HIERARCHY_EXAMPLE_PATH)], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
	const pickXlsx = async () => {
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [xlsxFile('Taxonomy_Examplte.xlsx')] } });
		await screen.findByText(/Hierarchical \(Group\/Term\)/);
		await screen.findByLabelText('New scheme name');
	};
	const GROUP_TERM_CSV = 'Group,Term,Definition\r\nIKT,,IKT Beschreibt\r\n,Betriebsnahe Software,gruppiert laufzeitbezogene Softwareobjekte\r\n';

	it('detects the real .xlsx example as the hierarchical format and always requires a taxonomy name', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		expect(screen.getByLabelText('New scheme name')).toBeTruthy();
		expect(screen.queryByLabelText('Scheme for every concept')).toBeNull();
	});

	it('explains the hierarchical format creates one new scheme, instead of the generic choose-a-scheme hint', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		expect(screen.getByText(/Every row becomes a concept in one new scheme/)).toBeTruthy();
		expect(screen.queryByText(/You can also choose the IRIs and the scheme/)).toBeNull();
	});

	it('auto-detects an equivalent Group/Term/Definition CSV as the hierarchical format', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('taxonomy.csv', GROUP_TERM_CSV)] } });
		expect(await screen.findByText(/Hierarchical \(Group\/Term\)/)).toBeTruthy();
		expect(await screen.findByLabelText('New scheme name')).toBeTruthy();
	});

	it('blocks Preview import with the shared "new scheme" message when the taxonomy name is blank', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Give the new scheme a name');
	});

	it('shows all 13 concepts as New alongside the one new scheme', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('tab', { name: 'New (14)' })).toBeTruthy();
	});

	// STORY-630 regression: the real example now contains a Datenspeicherung Plattform/Datenspeicherung-Plattform
	// space/dash typo that mints the same concept IRI twice. Before the fix, two plan entries sharing that IRI
	// crashed this keyed {#each} with Svelte's each_key_duplicate; this confirms Preview instead renders cleanly
	// with the duplicate-iri error in the existing error banner.
	it('shows the duplicate-iri error for the Datenspeicherung Plattform/-Plattform typo in Preview instead of crashing', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		// STORY-631: errors now live in the Import Log tab, which is also the default tab whenever there are
		// errors -- assert the tab itself is selected, not just that the text is somewhere in the document.
		expect(await screen.findByRole('tab', { name: /^Import Log/, selected: true })).toBeTruthy();
		const alert = await screen.findByText(/mints the same IRI/);
		expect(alert).toBeTruthy();
		expect(alert.textContent).toMatch(/"Datenspeicherung Plattform"/);
		expect(alert.textContent).toMatch(/"Datenspeicherung-Plattform"/);
		expect(await screen.findByRole('tab', { name: 'New (14)' })).toBeTruthy();
	});

	it('tags every concept and the new scheme with the chosen import language', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.schemes[0].scheme.name).toEqual([{ text: 'IKT Taxonomie', lang: 'de' }]);
		const ikt = w.concepts.find((c: { iri: string }) => c.iri.endsWith('#Ikt'));
		expect(ikt?.draft.prefLabels).toEqual([{ text: 'IKT', lang: 'de' }]);
	});

	it('shows the "Hypervisor (ESX)" disambiguation split as an info note in Preview, before Apply', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByText(/is imported as "Hypervisor" with disambiguation "ESX"/)).toBeTruthy();
	});

	it('applies the import writing one scheme and all 13 concepts, with the parenthesised name split into a label and disambiguation', async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Apply import' }));
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		const w = onApply.mock.calls[0][0];
		expect(w.schemes).toHaveLength(1);
		expect(w.concepts).toHaveLength(13);
		expect(w.rejected).toHaveLength(0);
		const hypervisor = w.concepts.find((c: { draft: { disambiguation: string } }) => c.draft.disambiguation === 'ESX');
		expect(hypervisor?.draft.prefLabels).toEqual([{ text: 'Hypervisor', lang: '' }]);
	});

	it('surfaces a STORY-626 validation issue (missing definition) in the Preview step before anything is written', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		const csv = 'Group,Term,Definition\r\nIKT,,\r\n,Betriebsnahe Software,gruppiert laufzeitbezogene Softwareobjekte\r\n';
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('taxonomy.csv', csv)] } });
		await screen.findByText(/Hierarchical \(Group\/Term\)/);
		await fireEvent.input(await screen.findByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByText(/has no definition/)).toBeTruthy();
	});

	it('resets taxonomy-name/language state cleanly when switching from the hierarchical format to Turtle', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await pickXlsx();
		await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.input(screen.getByLabelText('Import language'), { target: { value: 'de' } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('terms.ttl', TTL)] } });
		await screen.findByText('Where it lands');
		expect(screen.queryByLabelText('New scheme name')).toBeNull();
		expect((screen.getByLabelText('Import language') as HTMLInputElement).value).toBe('');
		await fireEvent.change(screen.getByLabelText('Scheme for every concept'), { target: { value: '__new__' } });
		expect((screen.getByLabelText('New scheme name') as HTMLInputElement).value).toBe('');
	});
});

describe('Import Log tab (STORY-631)', () => {
	// One missing-definition error (IKT never gets its own definition) and one disambiguation-split info
	// note (Hypervisor (ESX) has a definition, so only the parenthesised-name split fires) -- deliberately
	// minimal and isolated so the Import Log tab's count/content can be asserted precisely.
	const MIXED_CSV = 'Group,Term,Definition\r\nIKT,,\r\n,Hypervisor (ESX),Ein Hypervisor\r\n';
	const previewMixedCsv = async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('taxonomy.csv', MIXED_CSV)] } });
		await screen.findByText(/Hierarchical \(Group\/Term\)/);
		await fireEvent.input(await screen.findByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
	};

	it('shows a combined errors+info count on the Import Log tab', async () => {
		await previewMixedCsv();
		expect(await screen.findByRole('tab', { name: 'Import Log (2)' })).toBeTruthy();
	});

	it('defaults to the Import Log tab when there are errors, showing the error and the info note together', async () => {
		await previewMixedCsv();
		expect(await screen.findByRole('tab', { name: 'Import Log (2)', selected: true })).toBeTruthy();
		const issue = await screen.findByText(/has no definition/);
		expect(issue.closest('ul.entries')).toBeTruthy();
		const info = screen.getByText(/is imported as "Hypervisor" with disambiguation/);
		expect(info.closest('ul.entries')).toBeTruthy();
	});

	it('shows an always-visible summary pointing at Import Log without needing to click any tab', async () => {
		await previewMixedCsv();
		expect(await screen.findByText(/1 issue found — see Import Log/)).toBeTruthy();
	});

	it('does not show the error or info text on the New tab', async () => {
		await previewMixedCsv();
		await fireEvent.click(await screen.findByRole('tab', { name: /^New/ }));
		expect(screen.queryByText(/has no definition/)).toBeNull();
		expect(screen.queryByText(/is imported as "Hypervisor"/)).toBeNull();
	});

	it('defaults to the New tab, unchanged, when there are no errors', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] } });
		const cleanCsv = 'Group,Term,Definition\r\nIKT,,IKT Beschreibt\r\n,Betriebsnahe Software,def\r\n';
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('taxonomy.csv', cleanCsv)] } });
		await screen.findByText(/Hierarchical \(Group\/Term\)/);
		await fireEvent.input(await screen.findByLabelText('New scheme name'), { target: { value: 'IKT Taxonomie' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		expect(await screen.findByRole('tab', { name: /^New/, selected: true })).toBeTruthy();
	});

	// Resolved via path.join rather than `new URL('./ImportVocabularyModal.svelte', import.meta.url)`: that
	// two-argument literal pattern is statically rewritten by Vite's asset-URL handling because this exact
	// file is already in the module graph (it's the component under test), which turns it into a non-file
	// URL and makes fileURLToPath throw.
	const componentSource = () => readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'ImportVocabularyModal.svelte'), 'utf8');

	it('styles tabs as bordered, panel-attached tabs instead of a plain underline, matching VocabularyTabs/OntologyTabs', () => {
		const source = componentSource();
		const buttonBlock = source.match(/\.tabs button \{[^}]*\}/)?.[0] ?? '';
		expect(buttonBlock).toMatch(/border-radius:\s*6px 6px 0 0/);
		const activeBlock = source.match(/\.tabs button\[aria-selected='true'\] \{[^}]*\}/)?.[0] ?? '';
		expect(activeBlock).toMatch(/background:\s*var\(--color-bg-secondary\)/);
		expect(activeBlock).toMatch(/border-color:\s*var\(--color-border\)/);
	});

	it('keeps the entries panel a fixed height so switching to an empty tab does not collapse the modal', () => {
		const source = componentSource();
		const entriesBlock = source.match(/\.entries \{[^}]*\}/)?.[0] ?? '';
		expect(entriesBlock).toMatch(/height:\s*18rem/);
		expect(entriesBlock).not.toMatch(/max-height/);
		expect(entriesBlock).toMatch(/overflow:\s*auto/);
	});

	it('leaves the Skipped tab/banner behavior unchanged', async () => {
		const { onApply } = setup();
		await choose('terms.ttl', TTL);
		expect(await screen.findByText(/1 triple was not imported/)).toBeTruthy();
		await fireEvent.click(await screen.findByRole('tab', { name: 'Skipped (1)' }));
		expect(screen.getByText(/Not SKOS/)).toBeTruthy();
		expect(onApply).not.toHaveBeenCalled();
	});
});

describe('import stays out of the review pages (STORY-418)', () => {
	it('no review page references the import wizard', () => {
		const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
		for (const rel of ['../../routes/review/+page.svelte', '../../routes/review/concept/+page.svelte', '../../routes/review/pipeline/+page.svelte', '../../routes/review/questions/+page.svelte']) {
			expect(read(rel), rel).not.toMatch(/ImportVocabularyModal|skos-import/);
		}
	});

	describe('Where it lands', () => {
		const SAMPLE = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <http://sample.example/demo#> .
ex:S a skos:ConceptScheme ; skos:prefLabel "Sample"@en .
ex:One a skos:Concept ; skos:prefLabel "One"@en ; skos:inScheme ex:S .
ex:Two a skos:Concept ; skos:prefLabel "Two"@en ; skos:inScheme ex:S ; skos:broader ex:One .
`;
		const open = async () => {
			await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('demo.ttl', SAMPLE)] } });
			await screen.findByText('Where it lands');
		};
		const apply = async () => {
			await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
			await fireEvent.click(await screen.findByRole('button', { name: /Apply import/ }));
		};

		it('offers the file\'s IRI start and writes the concepts under the own IRIs', async () => {
			const { onApply } = setup({ coreBaseIri: 'https://my.example/core' });
			await open();
			await fireEvent.click(screen.getByLabelText('Use my own IRIs instead of the file\'s'));
			expect((screen.getByLabelText('IRI start in the file') as HTMLInputElement).value).toBe('http://sample.example/demo#');
			expect((screen.getByLabelText('Replace it with') as HTMLInputElement).value).toBe('https://my.example/core#');
			await apply();
			await waitFor(() => expect(onApply).toHaveBeenCalled());
			const w = onApply.mock.calls[0][0];
			expect(w.concepts.map((x) => x.iri).sort()).toEqual(['https://my.example/core#One', 'https://my.example/core#Two']);
			expect(w.schemes.map((x) => x.iri)).toEqual(['https://my.example/core#S']);
		});

		it('puts every concept into a new scheme with the given name and does not write the file\'s scheme', async () => {
			const { onApply } = setup({ coreBaseIri: 'https://my.example/core' });
			await open();
			await fireEvent.change(screen.getByLabelText('Scheme for every concept'), { target: { value: '__new__' } });
			await fireEvent.input(screen.getByLabelText('New scheme name'), { target: { value: 'My scheme' } });
			await apply();
			await waitFor(() => expect(onApply).toHaveBeenCalled());
			const w = onApply.mock.calls[0][0];
			expect(w.schemes).toHaveLength(1);
			expect(w.schemes[0].iri).not.toContain('sample.example');
			expect(new Set(w.concepts.map((x) => x.draft.schemeIri))).toEqual(new Set([w.schemes[0].iri]));
		});

		it('refuses a half-filled choice with a message, before any preview', async () => {
			setup();
			await open();
			await fireEvent.change(screen.getByLabelText('Scheme for every concept'), { target: { value: '__new__' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
			expect(await screen.findByRole('alert')).toHaveTextContent('Give the new scheme a name');
		});
	});
});

describe('Namespace targeting (STORY-639)', () => {
	const NS_A = 'https://ns-a.example';
	const NS_B = 'https://ns-b.example';
	const NS_C = 'https://ns-c.example';
	const SAMPLE = `@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <http://sample.example/demo#> .
ex:One a skos:Concept ; skos:prefLabel "One"@en .
`;
	const open = async () => {
		await fireEvent.change(screen.getByLabelText('Vocabulary file'), { target: { files: [file('demo.ttl', SAMPLE)] } });
		await screen.findByText('Where it lands');
	};
	const apply = async () => {
		await fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
		await fireEvent.click(await screen.findByRole('button', { name: /Apply import/ }));
	};

	it('shows a namespace selector listing every vocab namespace, defaulting to the active one', async () => {
		setup({
			existing: { schemes: [], concepts: [], collections: [] },
			coreBaseIri: NS_A,
			vocabNamespaces: [{ baseIri: NS_A, prefix: 'nsA' }, { baseIri: NS_B, prefix: 'nsB' }]
		});
		await open();
		const select = screen.getByLabelText('Vocabulary namespace') as HTMLSelectElement;
		expect(select.value).toBe(NS_A);
		expect(Array.from(select.options).map((o) => o.value)).toEqual([NS_A, NS_B]);
	});

	it('no longer claims the destination is fixed', async () => {
		setup({ existing: { schemes: [], concepts: [], collections: [] }, coreBaseIri: NS_A, vocabNamespaces: [{ baseIri: NS_A, prefix: 'nsA' }] });
		await open();
		expect(screen.queryByText(/Always the vocabulary graph of this repository/)).toBeNull();
	});

	it('selecting a different vocab namespace and applying writes into that namespace', async () => {
		const { onApply } = setup({
			existing: { schemes: [], concepts: [], collections: [] },
			coreBaseIri: NS_A,
			vocabNamespaces: [{ baseIri: NS_A, prefix: 'nsA' }, { baseIri: NS_B, prefix: 'nsB' }]
		});
		await open();
		await fireEvent.change(screen.getByLabelText('Vocabulary namespace'), { target: { value: NS_B } });
		await apply();
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		expect(onApply.mock.calls[0][1]).toBe(NS_B);
	});

	it('reloads the preview baseline for the newly selected namespace', async () => {
		const onSelectNamespace = vi.fn(async () => ({
			schemes: [{ iri: `${NS_B}#SchemeB`, name: [{ text: 'B Scheme', lang: '' }], description: [], scope: { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' } }],
			concepts: [],
			collections: []
		}));
		setup({
			existing: { schemes: [], concepts: [], collections: [] },
			coreBaseIri: NS_A,
			vocabNamespaces: [{ baseIri: NS_A, prefix: 'nsA' }, { baseIri: NS_B, prefix: 'nsB' }],
			onSelectNamespace
		});
		await open();
		await fireEvent.change(screen.getByLabelText('Vocabulary namespace'), { target: { value: NS_B } });
		await waitFor(() => expect(onSelectNamespace).toHaveBeenCalledWith(NS_B));
		expect(await screen.findByText('B Scheme')).toBeTruthy();
	});

	it('flags a namespace with no vocab graph yet as vocabulary-owning before applying into it', async () => {
		const order: string[] = [];
		const onMarkVocabulary = vi.fn(async () => {
			order.push('mark');
		});
		const onApply = vi.fn(async (_w: ImportWrites, _ns?: string) => {
			order.push('apply');
			return { logProblem: null as string | null, findings: [] as GateFinding[] };
		});
		render(ImportVocabularyModal, {
			props: {
				isOpen: true,
				existing: { schemes: [], concepts: [], collections: [] },
				coreBaseIri: NS_A,
				vocabNamespaces: [{ baseIri: NS_A, prefix: 'nsA' }],
				otherNamespaces: [{ baseIri: NS_C, prefix: 'nsC' }],
				onMarkVocabulary,
				onApply,
				onClose: vi.fn()
			}
		});
		await open();
		await fireEvent.change(screen.getByLabelText('Vocabulary namespace'), { target: { value: NS_C } });
		await waitFor(() => expect(onMarkVocabulary).toHaveBeenCalledWith(NS_C));
		await apply();
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		expect(onApply.mock.calls[0][1]).toBe(NS_C);
		expect(order).toEqual(['mark', 'apply']);
	});

	it("a single-vocab-namespace repository's import still targets that namespace, with one pre-selected option", async () => {
		const { onApply } = setup({ existing: { schemes: [], concepts: [], collections: [] }, coreBaseIri: NS_A });
		await open();
		const select = screen.getByLabelText('Vocabulary namespace') as HTMLSelectElement;
		expect(Array.from(select.options).map((o) => o.value)).toEqual([NS_A]);
		await apply();
		await waitFor(() => expect(onApply).toHaveBeenCalled());
		expect(onApply.mock.calls[0][1]).toBe(NS_A);
	});
});
