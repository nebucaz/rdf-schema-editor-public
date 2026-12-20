import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import EntityForm from './EntityForm.svelte';
import type { FetchedNamespace, NameableEntity } from '#lib/services/sparql-connector.js';
import type { Concept } from '#lib/services/skos-concept.js';

const CORE = 'http://example.org/core';
const ARO = 'http://example.org/aro-eac-mvp';
const namespaceOptions = [
	{ baseIri: CORE, prefix: 'core', description: '' },
	{ baseIri: ARO, prefix: 'aro-eac-mvp', description: '' }
] as unknown as FetchedNamespace[];
const coreBla: NameableEntity = { iri: `${CORE}#Bla`, label: 'Bla', kind: 'class' };
const aroBla: NameableEntity = { iri: `${ARO}#Bla`, label: 'Bla', kind: 'class' };
const other: NameableEntity = { iri: `${CORE}#Blub`, label: 'Blub', kind: 'class' };

function setup(over: Record<string, unknown> = {}) {
	const props = {
		submitLabel: 'Create',
		namespaceOptions,
		initialNamespaceBaseIri: CORE,
		existingOptions: [coreBla, aroBla, other],
		onSubmit: vi.fn().mockResolvedValue(undefined),
		onSelectExisting: vi.fn().mockResolvedValue(undefined),
		onCancel: vi.fn(),
		...over
	};
	render(EntityForm, { props });
	return props;
}
const nameInput = () => screen.getByPlaceholderText('e.g. Person') as HTMLInputElement;
const pickerOptions = () => within(screen.getByRole('listbox')).getAllByRole('option');
const type = (v: string) => fireEvent.input(nameInput(), { target: { value: v } });

describe('EntityForm — existing-element picker', () => {
	it('lists same-named entries from both namespaces, distinguishable by prefix', async () => {
		setup();
		await type('Bla');
		const options = pickerOptions();
		expect(options).toHaveLength(2);
		expect(options[0].textContent).toContain('core');
		expect(options[1].textContent).toContain('aro-eac-mvp');
	});

	it('adds exactly the entry that was picked, not the first same-named match', async () => {
		const props = setup();
		await type('Bla');
		await fireEvent.click(pickerOptions()[1]);
		await fireEvent.click(screen.getByRole('button', { name: 'Add Existing' }));
		expect(props.onSelectExisting).toHaveBeenCalledWith(aroBla);
		expect(props.onSubmit).not.toHaveBeenCalled();
	});

	it('adds the core entry when that one is picked', async () => {
		const props = setup();
		await type('Bla');
		await fireEvent.click(pickerOptions()[0]);
		await fireEvent.click(screen.getByRole('button', { name: 'Add Existing' }));
		expect(props.onSelectExisting).toHaveBeenCalledWith(coreBla);
	});

	it('still offers "Add New" in the selected namespace when the picked entry lives elsewhere', async () => {
		const props = setup();
		await type('Bla');
		await fireEvent.click(pickerOptions()[1]);
		await fireEvent.click(screen.getByRole('button', { name: 'Add New' }));
		expect(props.onSubmit).toHaveBeenCalled();
		expect(props.onSelectExisting).not.toHaveBeenCalled();
	});

	it('drops the pick when the name is edited and falls back to label matching', async () => {
		const props = setup();
		await type('Bla');
		await fireEvent.click(pickerOptions()[1]);
		await type('Blub');
		await fireEvent.click(screen.getByRole('button', { name: 'Add Existing' }));
		expect(props.onSelectExisting).toHaveBeenCalledWith(other);
	});

	it('supports keyboard selection', async () => {
		const props = setup();
		await type('Bla');
		await fireEvent.keyDown(nameInput(), { key: 'ArrowDown' });
		await fireEvent.keyDown(nameInput(), { key: 'ArrowDown' });
		await fireEvent.keyDown(nameInput(), { key: 'Enter' });
		await fireEvent.click(screen.getByRole('button', { name: 'Add Existing' }));
		expect(props.onSelectExisting).toHaveBeenCalledWith(aroBla);
	});

	/** fix-import: a Turtle-imported class keeps the literal IRI of the ontology it came from, which
	 *  need not share an authority with the registered namespace its triples were filed under (graph
	 *  membership, not IRI prefix, decides that) — `namespaceBaseIri` must still resolve its prefix. */
	it('resolves the namespace of an entity whose IRI uses a different authority than its namespace (fix-import)', async () => {
		const imported: NameableEntity = {
			iri: 'https://ontology.abc.ch/enterprise/core/v0.1#Entity',
			label: 'Entity',
			kind: 'class',
			namespaceBaseIri: CORE
		};
		setup({ existingOptions: [imported] });
		await type('Entity');
		const options = pickerOptions();
		expect(options).toHaveLength(1);
		expect(options[0].textContent).toContain('core');
	});

	it('still shows no namespace tag when neither namespaceBaseIri nor the IRI itself matches any registered namespace', async () => {
		const orphan: NameableEntity = {
			iri: 'https://ontology.abc.ch/enterprise/core/v0.1#Entity',
			label: 'Entity',
			kind: 'class'
		};
		setup({ existingOptions: [orphan] });
		await type('Entity');
		const options = pickerOptions();
		expect(options).toHaveLength(1);
		expect(options[0].textContent?.trim()).toBe('Entity Class');
	});
});

describe('EntityForm — defining concept (ontology-pipeline STORY-325)', () => {
	const concept: Concept = {
		iri: 'http://e/core/vocab#Customer',
		prefLabels: [{ text: 'Customer', lang: 'en' }],
		altLabels: [], hiddenLabels: [], definitions: [{ text: 'A party that buys.', lang: '' }], scopeNotes: [], disambiguation: '',
		schemeIri: '', topConcept: false, status: 'active', source: '', authority: '',
		replacedBy: '', deprecationReason: '', created: '', modified: '', deprecatedOn: ''
	};

	it('offers no concept field when there is no vocabulary at all', () => {
		setup();
		expect(screen.queryByLabelText('Defined by concept')).toBeNull();
	});

	it('offers the concept field once a vocabulary exists, even with no concepts in it yet', () => {
		setup({ vocabularyExists: true });
		expect(screen.getByLabelText('Defined by concept')).toBeTruthy();
	});

	it('suggests a matching concept while the new class is named and submits the chosen one', async () => {
		const props = setup({ concepts: [concept], existingOptions: [] });
		await type('Customers');
		await fireEvent.click(screen.getByRole('button', { name: 'Use Customer' }));
		expect(screen.getByText('A party that buys.')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Create' }));
		const args = (props.onSubmit as ReturnType<typeof vi.fn>).mock.calls[0];
		expect(args[0]).toBe('Customers');
		expect(args[7]).toBe(concept.iri);
	});

	it('submits an empty concept when none is chosen, and keeps the initial one when editing', async () => {
		const none = setup({ concepts: [concept], existingOptions: [] });
		await type('Order');
		await fireEvent.click(screen.getByRole('button', { name: 'Create' }));
		expect((none.onSubmit as ReturnType<typeof vi.fn>).mock.calls[0][7]).toBe('');
	});
});

describe('EntityForm — defining concept when editing (ontology-pipeline STORY-325)', () => {
	it('shows the linked concept and submits its removal', async () => {
		const concept: Concept = {
			iri: 'http://e/core/vocab#Customer',
			prefLabels: [{ text: 'Customer', lang: 'en' }],
			altLabels: [], hiddenLabels: [], definitions: [{ text: 'A party that buys.', lang: '' }], scopeNotes: [], disambiguation: '',
			schemeIri: '', topConcept: false, status: 'active', source: '', authority: '',
			replacedBy: '', deprecationReason: '', created: '', modified: '', deprecatedOn: ''
		};
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		render(EntityForm, {
			props: { mode: 'edit', iri: `${CORE}#Person`, initialName: 'Person', concepts: [concept], initialConceptIri: concept.iri, submitLabel: 'Save', onSubmit, onCancel: vi.fn() }
		});
		expect(screen.getByText('A party that buys.')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(onSubmit.mock.calls[0][7]).toBe('');
	});
});

describe('EntityForm — gate findings of the class (ontology-pipeline STORY-327)', () => {
	it('lists the findings about the class being edited', () => {
		render(EntityForm, {
			props: {
				mode: 'edit',
				iri: `${CORE}#Person`,
				initialName: 'Person',
				gateFindings: [
					{ gateId: 'definition-drift', stage: 'ontology', severity: 'warning', elementIri: `${CORE}#Person`, message: 'The description differs from the concept.' }
				],
				submitLabel: 'Save',
				onSubmit: vi.fn(),
				onCancel: vi.fn()
			}
		});
		expect(screen.getByText('The description differs from the concept.')).toBeTruthy();
	});

	it('shows nothing without findings', () => {
		setup();
		expect(screen.queryByLabelText('Gate findings')).toBeNull();
	});
});

describe('EntityForm — Backstage kind hidden (STORY-644)', () => {
	it('renders no Backstage kind field in create mode', () => {
		setup();
		expect(screen.queryByLabelText('Backstage kind')).toBeNull();
		expect(screen.queryByPlaceholderText('Optional — e.g. Component')).toBeNull();
	});

	it('renders no Backstage kind field in edit mode either', () => {
		render(EntityForm, {
			props: {
				mode: 'edit',
				iri: `${CORE}#Person`,
				initialName: 'Person',
				initialBackstageKind: 'Component',
				submitLabel: 'Save',
				onSubmit: vi.fn().mockResolvedValue(undefined),
				onCancel: vi.fn()
			}
		});
		expect(screen.queryByLabelText('Backstage kind')).toBeNull();
	});

	it('still submits the pre-existing backstageKind unchanged, though it is no longer shown', async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		render(EntityForm, {
			props: {
				mode: 'edit',
				iri: `${CORE}#Person`,
				initialName: 'Person',
				initialBackstageKind: 'Component',
				submitLabel: 'Save',
				onSubmit,
				onCancel: vi.fn()
			}
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		// args: name, description, color, namespaceBaseIri, backstageKind, conceptNamespace, subclassAttributeValues, definedByConcept
		expect(onSubmit.mock.calls[0][4]).toBe('Component');
	});
});

describe('EntityForm — disjoint classes (ontologist STORY-504)', () => {
	const cat: NameableEntity = { iri: `${CORE}#Cat`, label: 'Cat', kind: 'class' };
	const dog: NameableEntity = { iri: `${CORE}#Dog`, label: 'Dog', kind: 'class' };
	const fish: NameableEntity = { iri: `${ARO}#Fish`, label: 'Fish', kind: 'class' };

	function edit(over: Record<string, unknown> = {}) {
		const props = {
			mode: 'edit' as const,
			iri: cat.iri,
			initialName: 'Cat',
			submitLabel: 'Save',
			namespaceOptions,
			disjointWith: [{ iri: dog.iri, name: 'Dog' }],
			disjointCandidates: [cat, dog, fish],
			onAddDisjoint: vi.fn().mockResolvedValue(undefined),
			onRemoveDisjoint: vi.fn().mockResolvedValue(undefined),
			onSubmit: vi.fn().mockResolvedValue(undefined),
			onCancel: vi.fn(),
			...over
		};
		render(EntityForm, { props });
		return props;
	}
	const addInput = () => screen.getByPlaceholderText('Add a disjoint class') as HTMLInputElement;

	it('shows the declared partners and removes one immediately', async () => {
		const props = edit();
		expect(screen.getByText('Dog')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Remove disjoint Dog' }));
		expect(props.onRemoveDisjoint).toHaveBeenCalledWith(dog.iri);
		expect(screen.queryByText('Dog')).toBeNull();
	});

	it('offers other classes only, across namespaces, and adds the picked one immediately', async () => {
		const props = edit();
		await fireEvent.input(addInput(), { target: { value: 'i' } });
		const options = within(screen.getByRole('listbox', { name: 'Disjoint class suggestions' })).getAllByRole('option');
		// Cat (itself) and Dog (already declared) are left out
		expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('Fish')]);
		await fireEvent.click(options[0]);
		expect(props.onAddDisjoint).toHaveBeenCalledWith(fish.iri);
		expect(screen.getByRole('button', { name: 'Remove disjoint Fish' })).toBeTruthy();
	});

	it('shows an error and keeps the list when the write fails', async () => {
		edit({ onRemoveDisjoint: vi.fn().mockRejectedValue(new Error('boom')) });
		await fireEvent.click(screen.getByRole('button', { name: 'Remove disjoint Dog' }));
		expect(await screen.findByText('boom')).toBeTruthy();
		expect(screen.getByText('Dog')).toBeTruthy();
	});

	it('is hidden in create mode and without handlers', () => {
		setup();
		expect(screen.queryByPlaceholderText('Add a disjoint class')).toBeNull();
	});
});
