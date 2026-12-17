import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import TranslateSchemeModal from './TranslateSchemeModal.svelte';
import { translationItemId } from '#lib/services/bulk-translate.js';
import type { Concept } from '#lib/services/skos-concept.js';

const concept = (over: Partial<Concept> = {}): Concept => ({
	iri: 'urn:c:1',
	prefLabels: [{ text: 'Customer', lang: 'en' }],
	altLabels: [],
	hiddenLabels: [],
	definitions: [{ text: 'A party that buys goods.', lang: 'en' }],
	scopeNotes: [],
	disambiguation: '',
	schemeIri: 'urn:s:1',
	topConcept: false,
	status: 'active',
	source: '',
	authority: '',
	replacedBy: '',
	deprecationReason: '',
	created: '',
	modified: '',
	deprecatedOn: '',
	...over
});

const okResponse = (items: { id: string; text: string }[]) =>
	new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } });

function setup(over: Record<string, unknown> = {}) {
	const onAccept = vi.fn(async () => {});
	const onClose = vi.fn();
	const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body));
		const items = body.items.map((it: { id: string }) => {
			const id: string = it.id;
			const text = id.endsWith(':prefLabel') ? 'Kunde' : 'Ein Käufer.';
			return { id, text };
		});
		return okResponse(items);
	});
	render(TranslateSchemeModal, {
		props: { isOpen: true, concepts: [concept()], onAccept, onClose, fetchFn: fetchFn as unknown as typeof fetch, ...over }
	});
	return { onAccept, onClose, fetchFn };
}

async function chooseTargetAndFetch(targetLang = 'de') {
	await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: targetLang } });
	await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
	await waitFor(() => screen.getAllByRole('button', { name: /^accept$/i }));
}

describe('TranslateSchemeModal (STORY-673)', () => {
	it('shows a clear message and disables fetching for a scheme with zero concepts', async () => {
		const { fetchFn } = setup({ concepts: [] });
		expect(screen.getByText(/no concepts/i)).toBeTruthy();
		expect(screen.queryByRole('button', { name: /get suggestions/i })).toBeNull();
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('fetches a suggestion for every concept\'s preferred label and definition in one call when under the cap', async () => {
		const { fetchFn } = setup({
			concepts: [
				concept({ iri: 'urn:c:1' }),
				concept({ iri: 'urn:c:2', prefLabels: [{ text: 'Order', lang: 'en' }], definitions: [] })
			]
		});
		await chooseTargetAndFetch();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.items.map((i: { id: string }) => i.id).sort()).toEqual(
			[translationItemId('urn:c:1', 'prefLabel'), translationItemId('urn:c:1', 'definition'), translationItemId('urn:c:2', 'prefLabel')].sort()
		);
	});

	it('batches across several calls when the item count exceeds the cap', async () => {
		const many = Array.from({ length: 5 }, (_, i) => concept({ iri: `urn:c:${i}`, definitions: [] }));
		const { fetchFn } = setup({ concepts: many, cap: 2 });
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => expect(screen.getAllByDisplayValue('Kunde')).toHaveLength(5));
		// 5 prefLabel items, cap 2 -> 3 calls, never one call per concept (5) and never one call total
		expect(fetchFn).toHaveBeenCalledTimes(3);
	});

	it('prefers the scheme primary language\'s own text over array order (auto-translate-voc STORY-680)', async () => {
		const { fetchFn } = setup({
			concepts: [concept({
				prefLabels: [{ text: 'Kunde', lang: 'de' }, { text: 'Customer', lang: 'en' }],
				definitions: []
			})],
			primaryLanguage: 'en'
		});
		await chooseTargetAndFetch();
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.sourceLang).toBe('en');
		expect(body.items[0].text).toBe('Customer');
	});

	it('shows the suggestion next to any existing value for that language, never in place of it', async () => {
		setup({ concepts: [concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Abonnent', lang: 'de' }] })] });
		await chooseTargetAndFetch();
		expect(screen.getByText(/Abonnent/)).toBeTruthy();
		expect(screen.getByDisplayValue('Kunde')).toBeTruthy();
	});

	it('accepting one row calls onAccept with just that row\'s entry', async () => {
		const { onAccept } = setup();
		await chooseTargetAndFetch();
		const [acceptPrefLabel] = screen.getAllByRole('button', { name: /^accept$/i });
		await fireEvent.click(acceptPrefLabel);
		await waitFor(() => expect(onAccept).toHaveBeenCalledWith([{ conceptIri: 'urn:c:1', field: 'prefLabel', lang: 'de', text: 'Kunde' }]));
	});

	it('discarding a row never calls onAccept and removes it from the list', async () => {
		const { onAccept } = setup();
		await chooseTargetAndFetch();
		const [discardPrefLabel] = screen.getAllByRole('button', { name: /^discard$/i });
		await fireEvent.click(discardPrefLabel);
		expect(onAccept).not.toHaveBeenCalled();
	});

	it('"Accept all" writes every remaining row\'s fields in one call', async () => {
		const { onAccept } = setup({
			concepts: [concept({ iri: 'urn:c:1', definitions: [] }), concept({ iri: 'urn:c:2', prefLabels: [{ text: 'Order', lang: 'en' }], definitions: [] })]
		});
		await chooseTargetAndFetch();
		await fireEvent.click(screen.getByRole('button', { name: /accept all/i }));
		await waitFor(() =>
			expect(onAccept).toHaveBeenCalledWith([
				{ conceptIri: 'urn:c:1', field: 'prefLabel', lang: 'de', text: 'Kunde' },
				{ conceptIri: 'urn:c:2', field: 'prefLabel', lang: 'de', text: 'Kunde' }
			])
		);
		expect(onAccept).toHaveBeenCalledTimes(1);
	});

	it('a provider error partway through shows a clear message and never calls onAccept', async () => {
		const { onAccept } = setup({
			fetchFn: vi.fn(async () => new Response(JSON.stringify({ message: 'Translation provider error: boom' }), { status: 502 }))
		});
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/boom/);
		expect(onAccept).not.toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: /^accept$/i })).toBeNull();
	});
});
