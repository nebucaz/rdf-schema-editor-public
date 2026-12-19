import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import QuestionWriterModal from './QuestionWriterModal.svelte';
import type { GroundingElement } from '#lib/services/question-writer-context.js';

const altResponse = (alternatives: string[]) =>
	new Response(JSON.stringify({ alternatives }), { status: 200, headers: { 'content-type': 'application/json' } });

const THREE = ['Which applications hold PII?', 'Which apps process personal data?', 'Which systems store PII?'];

const ELEMENTS: GroundingElement[] = [
	{ iri: 'urn:class:1', label: 'Application', kind: 'class' },
	{ iri: 'urn:concept:1', label: 'PII', kind: 'concept', definition: 'Personally identifiable information.' }
];

function setup(over: Record<string, unknown> = {}) {
	const onApply = vi.fn();
	const onClose = vi.fn();
	const fetchFn = vi.fn(async () => altResponse(THREE));
	const view = render(QuestionWriterModal, {
		props: { isOpen: true, elements: ELEMENTS, onApply, onClose, fetchFn, ...over }
	});
	return { onApply, onClose, fetchFn, view };
}

async function generate() {
	await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
	await waitFor(() => screen.getByDisplayValue(THREE[0]));
}

describe('QuestionWriterModal (competency-question-assistant STORY-011)', () => {
	it('renders the use-case textarea with a 4000-char limit', () => {
		setup();
		const textarea = screen.getByLabelText(/use case|capability/i) as HTMLTextAreaElement;
		expect(textarea.maxLength).toBe(4000);
	});

	it('calls the client with the built context and the typed use-case text, and renders three candidates', async () => {
		const { fetchFn } = setup();
		await fireEvent.input(screen.getByLabelText(/use case|capability/i), { target: { value: 'Audit PII exposure' } });
		await generate();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.context).toContain('PII');
		expect(body.context).toContain('Personally identifiable information.');
		expect(body.instructions).toBe('Audit PII exposure');
		for (const text of THREE) expect(screen.getByDisplayValue(text)).toBeTruthy();
	});

	it('clicking Apply on a candidate calls onApply synchronously with the (possibly edited) text and closes', async () => {
		const { onApply, onClose } = setup();
		await generate();
		const textarea = screen.getByDisplayValue(THREE[0]);
		await fireEvent.input(textarea, { target: { value: 'Edited question?' } });
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		expect(onApply).toHaveBeenCalledWith('Edited question?');
		expect(onClose).toHaveBeenCalled();
	});

	it('an error from the client surfaces a message, not a crash', async () => {
		const onApply = vi.fn();
		const onClose = vi.fn();
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ message: 'Question writer provider error: boom' }), { status: 502 }));
		render(QuestionWriterModal, { props: { isOpen: true, elements: ELEMENTS, onApply, onClose, fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/boom/);
		expect(onApply).not.toHaveBeenCalled();
	});

	it('Regenerate re-calls the client and replaces the three candidates', async () => {
		const onApply = vi.fn();
		const onClose = vi.fn();
		const fetchFn = vi
			.fn()
			.mockResolvedValueOnce(altResponse(THREE))
			.mockResolvedValueOnce(altResponse(['New one', 'New two', 'New three']));
		render(QuestionWriterModal, { props: { isOpen: true, elements: ELEMENTS, onApply, onClose, fetchFn } });
		await generate();
		await fireEvent.click(screen.getByRole('button', { name: /regenerate/i }));
		await waitFor(() => screen.getByDisplayValue('New one'));
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(screen.queryByDisplayValue(THREE[0])).toBeNull();
	});

	it('closing via onClose at any stage never calls onApply', async () => {
		const { onApply, onClose } = setup();
		await fireEvent.click(screen.getByRole('button', { name: /close/i }));
		expect(onClose).toHaveBeenCalled();
		expect(onApply).not.toHaveBeenCalled();
	});

	it('reopening after a previous session resets the use-case text, candidates and errors', async () => {
		const { view } = setup();
		await fireEvent.input(screen.getByLabelText(/use case|capability/i), { target: { value: 'Some text' } });
		await generate();
		await view.rerender({ isOpen: false });
		await view.rerender({ isOpen: true });
		expect(screen.getByLabelText(/use case|capability/i)).toHaveValue('');
		expect(screen.queryByDisplayValue(THREE[0])).toBeNull();
	});
});
