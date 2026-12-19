import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import CompetencyQuestionForm from './CompetencyQuestionForm.svelte';
import type { CompetencyQuestion, CompetencyQuestionDraft } from '#lib/services/competency-question.js';

const elements = [
	{ iri: 'http://e/Application', label: 'Application', namespaceBaseIri: 'http://ns1' },
	{ iri: 'http://e/holds', label: 'holds', namespaceBaseIri: 'http://ns1' }
];
const savedQueries = [{ iri: 'http://e/SavedQ', label: 'Saved Q' }];

function setup(initial?: CompetencyQuestion) {
	const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
	const onCancel = vi.fn();
	render(CompetencyQuestionForm, { props: { initial, elements, savedQueries, onSave, onCancel } });
	return { onSave, onCancel };
}

const save = () => screen.getByRole('button', { name: 'Save' });
const type = (label: string, value: string) =>
	fireEvent.input(screen.getByLabelText(label), { target: { value } });

describe('CompetencyQuestionForm', () => {
	it('shows the validation messages and does not save an incomplete question', async () => {
		const { onSave } = setup();
		await fireEvent.click(save());
		expect(screen.getByText('The question must not be empty.')).toBeTruthy();
		expect(screen.getByText('Enter the SPARQL query or choose a saved query.')).toBeTruthy();
		expect(onSave).not.toHaveBeenCalled();
	});

	it('rejects an ASK query for a row expectation and a SELECT for a true/false expectation', async () => {
		const { onSave } = setup();
		await type('Question', 'Which apps hold PII?');
		await type('SPARQL query', 'ASK { ?s ?p ?o }');
		await fireEvent.click(save());
		expect(screen.getByText('A row expectation needs a SELECT query.')).toBeTruthy();

		await fireEvent.change(screen.getByLabelText('Expected result'), { target: { value: 'ask-true' } });
		await fireEvent.click(save());
		expect(onSave).toHaveBeenCalledTimes(1);

		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		expect(screen.getByText('A true/false expectation needs an ASK query.')).toBeTruthy();
		expect(onSave).toHaveBeenCalledTimes(1);
	});

	it('requires a whole minimum row count of at least 1', async () => {
		setup();
		await type('Question', 'q');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await type('Minimum rows', '0');
		await fireEvent.click(save());
		expect(screen.getByText('The minimum row count must be a whole number of at least 1.')).toBeTruthy();
	});

	it('saves a complete draft with linked elements, a saved query and owner', async () => {
		const { onSave } = setup();
		await type('Question', '  Which apps hold PII?  ');
		await fireEvent.change(screen.getByLabelText('Query source'), { target: { value: 'saved' } });
		await fireEvent.change(screen.getByLabelText('Saved query'), { target: { value: 'http://e/SavedQ' } });
		await fireEvent.click(screen.getByLabelText('Application'));
		await type('Owner', 'Ada');
		await type('Last reviewed', '2026-11-01');
		await fireEvent.click(save());

		expect(onSave).toHaveBeenCalledWith({
			question: 'Which apps hold PII?',
			expected: { kind: 'minRows', count: 1 },
			query: { kind: 'saved', iri: 'http://e/SavedQ' },
			linkedElements: ['http://e/Application'],
			owner: 'Ada',
			lastReviewed: '2026-11-01'
		});
	});

	it('has no stray aiAssistMarks key in the submitted draft when no assist action was used', async () => {
		const { onSave } = setup();
		await type('Question', 'q');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft).not.toHaveProperty('aiAssistMarks');
	});

	it('starts from the question being edited', () => {
		setup({
			iri: 'http://e/Q',
			question: 'Existing?',
			expected: { kind: 'ask', value: false },
			query: { kind: 'sparql', text: 'ASK { ?s ?p ?o }' },
			linkedElements: ['http://e/holds'],
			owner: 'Bo',
			lastReviewed: ''
		});
		expect((screen.getByLabelText('Question') as HTMLTextAreaElement).value).toBe('Existing?');
		expect((screen.getByLabelText('Expected result') as HTMLSelectElement).value).toBe('ask-false');
		expect((screen.getByLabelText('holds') as HTMLInputElement).checked).toBe(true);
	});

	it('puts the elements picker before the Question field and explains why to check one first', () => {
		setup();
		const fieldset = screen.getByRole('group', { name: 'Linked classes and properties' });
		const question = screen.getByLabelText('Question');
		expect(fieldset.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(screen.getByText(/check at least one element here before drafting/i)).toBeTruthy();
	});

	it('shows a save error and keeps the form', async () => {
		const onSave = vi.fn(async () => {
			throw new Error('already exists');
		});
		render(CompetencyQuestionForm, {
			props: { elements, savedQueries, onSave, onCancel: vi.fn() }
		});
		await type('Question', 'q');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		expect((await screen.findByRole('alert')).textContent).toContain('already exists');
	});
});

describe('"Suggest questions" assist action (competency-question-assistant STORY-011)', () => {
	const SUGGEST_LABEL = 'Suggest questions';

	it('is present and enabled when questionWriterEnabled is true', () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: true } });
		expect(screen.getByRole('button', { name: SUGGEST_LABEL })).toBeEnabled();
	});

	it('is present but disabled with an explanatory title when questionWriterEnabled is false', () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: false } });
		const button = screen.getByRole('button', { name: SUGGEST_LABEL });
		expect(button).toBeDisabled();
		expect(button.title).toMatch(/not configured/i);
	});

	it('applying a candidate fills the Question field and the submitted draft carries a question mark', async () => {
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ alternatives: ['Which apps hold PII?', 'b', 'c'] }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave, onCancel: vi.fn(), questionWriterEnabled: true } });

		await fireEvent.click(screen.getByRole('button', { name: SUGGEST_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue('Which apps hold PII?'));
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);

		expect((screen.getByLabelText('Question') as HTMLTextAreaElement).value).toBe('Which apps hold PII?');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft.aiAssistMarks).toEqual([{ field: 'question', lang: '', provider: expect.any(String), at: expect.any(String) }]);
		vi.unstubAllGlobals();
	});

	it('typing into the Question textarea after an apply clears that mark before submit', async () => {
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ alternatives: ['Which apps hold PII?', 'b', 'c'] }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave, onCancel: vi.fn(), questionWriterEnabled: true } });

		await fireEvent.click(screen.getByRole('button', { name: SUGGEST_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue('Which apps hold PII?'));
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		await type('Question', 'Which apps hold PII and are internet-facing?');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft).not.toHaveProperty('aiAssistMarks');
		vi.unstubAllGlobals();
	});
});

describe('"Draft the query" assist action (competency-question-assistant STORY-012)', () => {
	const DRAFT_LABEL = 'Draft the query';

	it('is absent when the query source is not "Own SPARQL"', async () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: true } });
		await fireEvent.change(screen.getByLabelText('Query source'), { target: { value: 'saved' } });
		expect(screen.queryByRole('button', { name: DRAFT_LABEL })).toBeNull();
	});

	it('is disabled with an explanatory title when no element is checked', () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: true } });
		const button = screen.getByRole('button', { name: DRAFT_LABEL });
		expect(button).toBeDisabled();
		expect(button.title).toMatch(/check at least one element/i);
	});

	it('is disabled with a title when questionWriterEnabled is false, even with an element checked', async () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: false } });
		await fireEvent.click(screen.getByLabelText('Application'));
		const button = screen.getByRole('button', { name: DRAFT_LABEL });
		expect(button).toBeDisabled();
		expect(button.title).toMatch(/not configured/i);
	});

	it('is enabled once an element is checked and the source is "Own SPARQL"', async () => {
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave: vi.fn(), onCancel: vi.fn(), questionWriterEnabled: true } });
		await fireEvent.click(screen.getByLabelText('Application'));
		expect(screen.getByRole('button', { name: DRAFT_LABEL })).toBeEnabled();
	});

	it('applying a candidate fills the SPARQL field and the submitted draft carries a query mark', async () => {
		const DRAFTED = 'SELECT ?a WHERE { ?a a <http://e/Application> }';
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ query: DRAFTED }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave, onCancel: vi.fn(), questionWriterEnabled: true } });

		await type('Question', 'Which apps hold PII?');
		await fireEvent.click(screen.getByLabelText('Application'));
		await fireEvent.click(screen.getByRole('button', { name: DRAFT_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue(DRAFTED));
		await fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));

		expect((screen.getByLabelText('SPARQL query') as HTMLTextAreaElement).value).toBe(DRAFTED);
		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft.aiAssistMarks).toEqual([{ field: 'query', lang: '', provider: expect.any(String), at: expect.any(String) }]);
		vi.unstubAllGlobals();
	});

	it('typing into the SPARQL textarea after an apply clears that mark before submit', async () => {
		const DRAFTED = 'SELECT ?a WHERE { ?a a <http://e/Application> }';
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ query: DRAFTED }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave, onCancel: vi.fn(), questionWriterEnabled: true } });

		await type('Question', 'Which apps hold PII?');
		await fireEvent.click(screen.getByLabelText('Application'));
		await fireEvent.click(screen.getByRole('button', { name: DRAFT_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue(DRAFTED));
		await fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));
		await type('SPARQL query', 'SELECT ?a WHERE { ?a a <http://e/Application> ; ?p ?o }');
		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft).not.toHaveProperty('aiAssistMarks');
		vi.unstubAllGlobals();
	});

	it('both question and query marks can coexist on one submitted draft when both actions were used', async () => {
		const fetchFn = vi
			.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify({ alternatives: ['Which apps hold PII?', 'b', 'c'] }), { status: 200, headers: { 'content-type': 'application/json' } }))
			.mockResolvedValueOnce(new Response(JSON.stringify({ query: 'SELECT ?a WHERE { ?a a <http://e/Application> }' }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements, savedQueries, onSave, onCancel: vi.fn(), questionWriterEnabled: true } });

		await fireEvent.click(screen.getByRole('button', { name: 'Suggest questions' }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue('Which apps hold PII?'));
		await fireEvent.click(screen.getAllByRole('button', { name: /^apply$/i })[0]);

		await fireEvent.click(screen.getByLabelText('Application'));
		await fireEvent.click(screen.getByRole('button', { name: DRAFT_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue('SELECT ?a WHERE { ?a a <http://e/Application> }'));
		await fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));

		await fireEvent.click(save());
		const draft = onSave.mock.calls[0][0];
		expect(draft.aiAssistMarks).toEqual(
			expect.arrayContaining([
				{ field: 'question', lang: '', provider: expect.any(String), at: expect.any(String) },
				{ field: 'query', lang: '', provider: expect.any(String), at: expect.any(String) }
			])
		);
		expect(draft.aiAssistMarks).toHaveLength(2);
		vi.unstubAllGlobals();
	});
});

describe('elements picker namespace filter (competency-question-assistant follow-up)', () => {
	const multiNsElements = [
		{ iri: 'http://e/Application', label: 'Application (class)', namespaceBaseIri: 'http://ns1' },
		{ iri: 'http://e/holds', label: 'holds (relation)', namespaceBaseIri: 'http://ns1' },
		{ iri: 'http://e/Dept', label: 'Department (class)', namespaceBaseIri: 'http://ns2' }
	];
	const namespaces = [
		{ iri: 'http://ns1', label: 'crm' },
		{ iri: 'http://ns2', label: 'org' }
	];

	it('shows no namespace filter when every element shares one namespace', () => {
		setup();
		expect(screen.queryByLabelText('Namespace')).toBeNull();
	});

	it('shows a namespace filter with "All" plus one option per namespace present, labeled by prefix', () => {
		render(CompetencyQuestionForm, { props: { elements: multiNsElements, namespaces, savedQueries, onSave: vi.fn(), onCancel: vi.fn() } });
		const select = screen.getByLabelText('Namespace') as HTMLSelectElement;
		expect([...select.options].map((o) => o.textContent)).toEqual(['All', 'crm', 'org']);
	});

	it('narrows the checkbox grid to the selected namespace, without affecting already-checked elements', async () => {
		const onSave = vi.fn(async (_draft: CompetencyQuestionDraft) => {});
		render(CompetencyQuestionForm, { props: { elements: multiNsElements, namespaces, savedQueries, onSave, onCancel: vi.fn() } });

		// Check an ns1 element while "All" is selected.
		await fireEvent.click(screen.getByLabelText('Application (class)'));

		// Switch the filter to ns2: ns1 elements disappear from the grid…
		await fireEvent.change(screen.getByLabelText('Namespace'), { target: { value: 'http://ns2' } });
		expect(screen.queryByLabelText('Application (class)')).toBeNull();
		expect(screen.queryByLabelText('holds (relation)')).toBeNull();
		expect(screen.getByLabelText('Department (class)')).toBeTruthy();

		// …but the earlier check on the now-hidden element is still carried in the submitted draft.
		await type('Question', 'q');
		await type('SPARQL query', 'SELECT ?a WHERE { ?a ?p ?o }');
		await fireEvent.click(save());
		expect(onSave.mock.calls[0][0].linkedElements).toEqual(['http://e/Application']);
	});
});
