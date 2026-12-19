import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ConceptWriterModal from './ConceptWriterModal.svelte';

const altResponse = (alternatives: string[]) =>
	new Response(JSON.stringify({ alternatives }), { status: 200, headers: { 'content-type': 'application/json' } });

const THREE = ['A party that buys goods.', 'An entity that purchases goods or services.', 'One who acquires goods for consideration.'];

function setup(over: Record<string, unknown> = {}) {
	const onApply = vi.fn(async () => {});
	const onClose = vi.fn();
	const fetchFn = vi.fn(async () => altResponse(THREE));
	const view = render(ConceptWriterModal, {
		props: {
			isOpen: true,
			context: '# Concept\n\nTitle: Customer',
			currentDefinition: 'A party that buys goods.',
			onApply,
			onClose,
			fetchFn,
			...over
		}
	});
	return { onApply, onClose, fetchFn, view };
}

async function generate() {
	await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
	await waitFor(() => screen.getByDisplayValue(THREE[0]));
}

describe('ConceptWriterModal (ai-writer STORY-008)', () => {
	it('calls the client with the given context and instructions, and renders three candidates', async () => {
		const { fetchFn } = setup();
		await fireEvent.input(screen.getByLabelText(/what should the definition say/i), { target: { value: 'Make it shorter' } });
		await generate();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.context).toBe('# Concept\n\nTitle: Customer');
		expect(body.instructions).toBe('Make it shorter');
		for (const text of THREE) expect(screen.getByDisplayValue(text)).toBeTruthy();
	});

	it('editing a candidate then Apply calls onApply with the edited text, not the original', async () => {
		const { onApply } = setup();
		await generate();
		const textarea = screen.getByDisplayValue(THREE[0]);
		await fireEvent.input(textarea, { target: { value: 'Edited definition' } });
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		await waitFor(() => expect(onApply).toHaveBeenCalledWith('Edited definition'));
	});

	it('applying a candidate closes the modal on success', async () => {
		const { onClose } = setup();
		await generate();
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		await waitFor(() => expect(onClose).toHaveBeenCalled());
	});

	it('a failed Generate shows an error and leaves the instructions textarea usable', async () => {
		const onApply = vi.fn(async () => {});
		const onClose = vi.fn();
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ message: 'Concept writer provider error: boom' }), { status: 502 }));
		render(ConceptWriterModal, {
			props: { isOpen: true, context: 'ctx', currentDefinition: '', onApply, onClose, fetchFn }
		});
		await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/boom/);
		const textarea = screen.getByLabelText(/what should the definition say/i) as HTMLTextAreaElement;
		expect(textarea).not.toBeDisabled();
		expect(onApply).not.toHaveBeenCalled();
	});

	it('a failed Apply shows an error without closing the modal', async () => {
		const onApply = vi.fn(async () => {
			throw new Error('Saving failed');
		});
		const onClose = vi.fn();
		const fetchFn = vi.fn(async () => altResponse(THREE));
		render(ConceptWriterModal, {
			props: { isOpen: true, context: 'ctx', currentDefinition: '', onApply, onClose, fetchFn }
		});
		await generate();
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/Saving failed/);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('Regenerate re-calls the client and replaces the three candidates', async () => {
		const onApply = vi.fn(async () => {});
		const onClose = vi.fn();
		const fetchFn = vi
			.fn()
			.mockResolvedValueOnce(altResponse(THREE))
			.mockResolvedValueOnce(altResponse(['New one', 'New two', 'New three']));
		render(ConceptWriterModal, {
			props: { isOpen: true, context: 'ctx', currentDefinition: '', onApply, onClose, fetchFn }
		});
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

	it('closing after generating candidates still never calls onApply', async () => {
		const { onApply, onClose } = setup();
		await generate();
		await fireEvent.click(screen.getByRole('button', { name: /close/i }));
		expect(onClose).toHaveBeenCalled();
		expect(onApply).not.toHaveBeenCalled();
	});

	it('reopening after a previous session resets instructions, candidates and errors', async () => {
		const { view } = setup();
		await fireEvent.input(screen.getByLabelText(/what should the definition say/i), { target: { value: 'Some instructions' } });
		await generate();
		await view.rerender({ isOpen: false });
		await view.rerender({ isOpen: true });
		expect(screen.getByLabelText(/what should the definition say/i)).toHaveValue('');
		expect(screen.queryByDisplayValue(THREE[0])).toBeNull();
	});
});
