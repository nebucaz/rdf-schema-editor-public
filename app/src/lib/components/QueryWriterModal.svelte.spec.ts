import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import QueryWriterModal from './QueryWriterModal.svelte';

const queryResponse = (query: string) =>
	new Response(JSON.stringify({ query }), { status: 200, headers: { 'content-type': 'application/json' } });

const KNOWN_IRIS = ['http://e/Application', 'http://e/PII', 'http://e/holdsPII'];
const CLEAN_QUERY = 'SELECT ?a WHERE { ?a a <http://e/Application> ; <http://e/holdsPII> <http://e/PII> }';
const DIRTY_QUERY = 'SELECT ?a WHERE { ?a a <http://e/Application> ; <http://e/holdsPII> <http://e/Unknown> }';

function setup(over: Record<string, unknown> = {}) {
	const onApply = vi.fn();
	const onClose = vi.fn();
	const fetchFn = vi.fn(async () => queryResponse(CLEAN_QUERY));
	const view = render(QueryWriterModal, {
		props: { isOpen: true, context: '## Question\n\nWhich apps hold PII?', knownIris: KNOWN_IRIS, onApply, onClose, fetchFn, ...over }
	});
	return { onApply, onClose, fetchFn, view };
}

async function generate() {
	await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
	await waitFor(() => screen.getByDisplayValue(CLEAN_QUERY));
}

describe('QueryWriterModal (competency-question-assistant STORY-012)', () => {
	it('Generate calls the mocked client with the built context', async () => {
		const { fetchFn } = setup();
		await generate();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.context).toBe('## Question\n\nWhich apps hold PII?');
	});

	it('renders a single editable candidate, not three', async () => {
		setup();
		await generate();
		expect(screen.getAllByRole('textbox').filter((el) => (el as HTMLTextAreaElement).value === CLEAN_QUERY)).toHaveLength(1);
		expect(screen.getAllByRole('button', { name: /^apply$/i })).toHaveLength(1);
	});

	it('shows a warning for an IRI absent from knownIris, none for one present', async () => {
		const fetchFn = vi.fn(async () => queryResponse(CLEAN_QUERY));
		render(QueryWriterModal, { props: { isOpen: true, context: 'ctx', knownIris: KNOWN_IRIS, onApply: vi.fn(), onClose: vi.fn(), fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await waitFor(() => screen.getByDisplayValue(CLEAN_QUERY));
		expect(screen.queryByText(/not in your selected elements/i)).toBeNull();
	});

	it('shows a non-blocking warning line naming an unknown IRI', async () => {
		const fetchFn = vi.fn(async () => queryResponse(DIRTY_QUERY));
		render(QueryWriterModal, { props: { isOpen: true, context: 'ctx', knownIris: KNOWN_IRIS, onApply: vi.fn(), onClose: vi.fn(), fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await waitFor(() => screen.getByDisplayValue(DIRTY_QUERY));
		expect(screen.getByText(/not in your selected elements/i).textContent).toMatch(/http:\/\/e\/Unknown/);
	});

	it('editing the candidate re-runs the warning check live', async () => {
		setup();
		await generate();
		const textarea = screen.getByDisplayValue(CLEAN_QUERY);
		expect(screen.queryByText(/not in your selected elements/i)).toBeNull();
		await fireEvent.input(textarea, { target: { value: DIRTY_QUERY } });
		expect(screen.getByText(/not in your selected elements/i)).toBeTruthy();
	});

	it('Apply calls onApply with the (possibly edited) candidate text regardless of the warning, and closes', async () => {
		const { onApply, onClose } = setup();
		await generate();
		const textarea = screen.getByDisplayValue(CLEAN_QUERY);
		await fireEvent.input(textarea, { target: { value: DIRTY_QUERY } });
		await fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));
		expect(onApply).toHaveBeenCalledWith(DIRTY_QUERY);
		expect(onClose).toHaveBeenCalled();
	});

	it('a client error surfaces a message, not a crash', async () => {
		const onApply = vi.fn();
		const onClose = vi.fn();
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ message: 'Question writer provider error: boom' }), { status: 502 }));
		render(QueryWriterModal, { props: { isOpen: true, context: 'ctx', knownIris: KNOWN_IRIS, onApply, onClose, fetchFn } });
		await fireEvent.click(screen.getByRole('button', { name: /generate/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/boom/);
		expect(onApply).not.toHaveBeenCalled();
	});

	it('Regenerate re-runs with the same context', async () => {
		const onApply = vi.fn();
		const onClose = vi.fn();
		const fetchFn = vi
			.fn()
			.mockResolvedValueOnce(queryResponse(CLEAN_QUERY))
			.mockResolvedValueOnce(queryResponse('SELECT ?x WHERE { ?x a <http://e/Application> }'));
		render(QueryWriterModal, { props: { isOpen: true, context: 'ctx', knownIris: KNOWN_IRIS, onApply, onClose, fetchFn } });
		await generate();
		await fireEvent.click(screen.getByRole('button', { name: /regenerate/i }));
		await waitFor(() => screen.getByDisplayValue('SELECT ?x WHERE { ?x a <http://e/Application> }'));
		expect(fetchFn).toHaveBeenCalledTimes(2);
		const [, initFirst] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const [, initSecond] = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
		expect(JSON.parse(String(initFirst.body)).context).toBe(JSON.parse(String(initSecond.body)).context);
	});

	it('closing via onClose at any stage never calls onApply', async () => {
		const { onApply, onClose } = setup();
		await fireEvent.click(screen.getByRole('button', { name: /close/i }));
		expect(onClose).toHaveBeenCalled();
		expect(onApply).not.toHaveBeenCalled();
	});
});
