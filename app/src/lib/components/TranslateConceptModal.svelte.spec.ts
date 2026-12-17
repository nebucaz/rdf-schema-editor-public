import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import TranslateConceptModal from './TranslateConceptModal.svelte';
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
	const fetchFn = vi.fn(async () => okResponse([{ id: 'prefLabel', text: 'Kunde' }, { id: 'definition', text: 'Eine Partei, die Waren kauft.' }]));
	render(TranslateConceptModal, { props: { isOpen: true, concept: concept(), onAccept, onClose, fetchFn, ...over } });
	return { onAccept, onClose, fetchFn };
}

async function chooseTargetAndFetch(targetLang = 'de') {
	await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: targetLang } });
	await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
	await waitFor(() => screen.getByDisplayValue('Kunde'));
}

describe('TranslateConceptModal (STORY-671)', () => {
	it('offers the common language tags, excluding the concept\'s own source language', () => {
		setup();
		const select = screen.getByLabelText('Target language') as HTMLSelectElement;
		const values = [...select.options].map((o) => o.value);
		expect(values).toContain('de');
		expect(values).not.toContain('en');
	});

	it('fetches a suggestion for prefLabel and definition in one call', async () => {
		const { fetchFn } = setup();
		await chooseTargetAndFetch();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.sourceLang).toBe('en');
		expect(body.targetLang).toBe('de');
		expect(body.items.map((i: { id: string }) => i.id).sort()).toEqual(['definition', 'prefLabel']);
	});

	it('prefers the scheme primary language\'s own text over array order (auto-translate-voc STORY-680)', async () => {
		const { fetchFn } = setup({
			concept: concept({
				prefLabels: [{ text: 'Kunde', lang: 'de' }, { text: 'Customer', lang: 'en' }],
				definitions: [{ text: 'Eine Partei.', lang: 'de' }, { text: 'A party.', lang: 'en' }]
			}),
			primaryLanguage: 'en'
		});
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'fr' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => expect(fetchFn).toHaveBeenCalled());
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.sourceLang).toBe('en');
		const byId = Object.fromEntries(body.items.map((i: { id: string; text: string }) => [i.id, i.text]));
		expect(byId.prefLabel).toBe('Customer');
		expect(byId.definition).toBe('A party.');
	});

	it('falls back to the implicit rule when the concept has no text in the primary language', async () => {
		const { fetchFn } = setup({ primaryLanguage: 'fr' });
		await chooseTargetAndFetch();
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(JSON.parse(String(init.body)).sourceLang).toBe('en');
	});

	it('shows the suggestion next to an existing value for that language, not in place of it', async () => {
		setup({ concept: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Abonnent', lang: 'de' }] }) });
		await chooseTargetAndFetch();
		expect(screen.getByText(/Abonnent/)).toBeTruthy();
		expect(screen.getByDisplayValue('Kunde')).toBeTruthy();
	});

	it('accepting a field calls onAccept with the field, language and (possibly edited) text', async () => {
		const { onAccept } = setup();
		await chooseTargetAndFetch();
		const [acceptPrefLabel] = screen.getAllByRole('button', { name: /^accept$/i });
		await fireEvent.click(acceptPrefLabel);
		await waitFor(() => expect(onAccept).toHaveBeenCalledWith('prefLabel', 'de', 'Kunde'));
	});

	it('discarding a field never calls onAccept', async () => {
		const { onAccept } = setup();
		await chooseTargetAndFetch();
		const [discardPrefLabel] = screen.getAllByRole('button', { name: /^discard$/i });
		await fireEvent.click(discardPrefLabel);
		expect(onAccept).not.toHaveBeenCalled();
	});

	it('lets a target language outside the common list be typed, validated via isValidLangTag', async () => {
		const { fetchFn } = setup();
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: '__other__' } });
		await fireEvent.input(screen.getByLabelText('Custom language tag'), { target: { value: 'cs' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => screen.getByDisplayValue('Kunde'));
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(JSON.parse(String(init.body)).targetLang).toBe('cs');
	});

	it('rejects an invalid custom language tag without calling fetch', async () => {
		const { fetchFn } = setup();
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: '__other__' } });
		await fireEvent.input(screen.getByLabelText('Custom language tag'), { target: { value: '???' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/invalid/i);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('pre-selects the target language from initialTargetLang (STORY-674)', () => {
		setup({ initialTargetLang: 'de' });
		expect(screen.getByLabelText('Target language')).toHaveValue('de');
	});

	it('pre-fills a custom tag not in the common list via the "Other" option (STORY-674)', () => {
		setup({ initialTargetLang: 'cs' });
		expect(screen.getByLabelText('Target language')).toHaveValue('__other__');
		expect(screen.getByLabelText('Custom language tag')).toHaveValue('cs');
	});

	it('shows a clear message on a provider/network error and never calls onAccept', async () => {
		const onAccept = vi.fn(async () => {});
		const onClose = vi.fn();
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ message: 'Translation provider error: boom' }), { status: 502 }));
		render(TranslateConceptModal, { props: { isOpen: true, concept: concept(), onAccept, onClose, fetchFn } });
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => screen.getByRole('alert'));
		expect(screen.getByRole('alert').textContent).toMatch(/boom/);
		expect(onAccept).not.toHaveBeenCalled();
	});
});
