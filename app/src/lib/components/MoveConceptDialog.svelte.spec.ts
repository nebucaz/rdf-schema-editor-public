import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import MoveConceptDialog from './MoveConceptDialog.svelte';
import type { Concept } from '#lib/services/skos-concept.js';
import type { FetchedNamespace } from '#lib/services/sparql-connector.js';
import { CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI } from '#lib/utils/iri.js';

const ns = (baseIri: string, prefix: string, vocabulary = true) =>
	({ baseIri, prefix, description: null, color: null, publisher: null, license: null, locked: false, defaultHidden: false, listedInFilter: true, vocabulary }) as FetchedNamespace;

const CORE = 'http://e/core';
const OTHER = 'http://e/other';
const namespaces = [ns(CORE, 'core'), ns(OTHER, 'other'), ns('http://e/hr', 'hr', false)];

const c = (id: string, over: Partial<Concept> = {}): Concept => ({
	iri: `${CORE}/vocab#${id}`, prefLabels: [{ text: id, lang: 'en' }], altLabels: [], hiddenLabels: [], definitions: [], scopeNotes: [], disambiguation: '',
	schemeIri: '', topConcept: false, status: 'active', source: '', authority: '', replacedBy: '', deprecationReason: '', created: '',
	modified: '', deprecatedOn: '', ...over
});

function open(overrides: Record<string, unknown> = {}) {
	const concept = c('Customer');
	const onConfirm = vi.fn().mockResolvedValue(undefined);
	const onCancel = vi.fn();
	render(MoveConceptDialog, {
		props: {
			concept,
			concepts: [concept],
			classes: [],
			conceptPropertyIris: [],
			collections: [],
			incomingReferences: [],
			currentNamespaceBaseIri: CORE,
			namespaces,
			onConfirm,
			onCancel,
			...overrides
		}
	});
	return { concept, onConfirm, onCancel };
}

describe('MoveConceptDialog (STORY-654)', () => {
	it('lists only vocabulary-flagged namespaces, excluding the concept\'s own current namespace', () => {
		open();
		const options = screen.getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
		expect(options).toEqual([OTHER]);
	});

	it('shows the saved-queries caveat unconditionally', () => {
		open();
		expect(screen.getByText(/saved workbench quer/i)).toBeTruthy();
	});

	it('selecting a target renders the plan preview and confirming calls onConfirm with it', async () => {
		const { onConfirm } = open({
			classes: [{ iri: 'http://e#K', label: 'K' }],
			incomingReferences: [{ subjectIri: 'http://e#K', predicateIri: CLASS_DEFINED_BY_CONCEPT_PREDICATE_IRI }]
		});
		await fireEvent.change(screen.getByLabelText('Move to namespace'), { target: { value: OTHER } });
		await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
		expect(onConfirm).toHaveBeenCalledTimes(1);
		const plan = onConfirm.mock.calls[0][0];
		expect(plan.targetNamespaceBaseIri).toBe(OTHER);
		expect(plan.error).toBeNull();
	});

	it('shows an error from onConfirm without closing the dialog', async () => {
		const onConfirm = vi.fn().mockRejectedValue(new Error('Something is wrong'));
		open({ onConfirm });
		await fireEvent.change(screen.getByLabelText('Move to namespace'), { target: { value: OTHER } });
		await fireEvent.click(screen.getByRole('button', { name: 'Move' }));
		expect(await screen.findByText('Something is wrong')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Move' })).toBeTruthy();
	});

	it('shows "no other namespace" and disables confirming when none exists to move to', () => {
		open({ namespaces: [ns(CORE, 'core')] });
		expect(screen.queryByRole('combobox')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Move' })).toBeNull();
	});
});
