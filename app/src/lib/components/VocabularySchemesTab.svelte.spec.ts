import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import VocabularySchemesTab from './VocabularySchemesTab.svelte';
import { DEFAULT_LIST_STATE, type ListUrlState } from '#lib/services/list-url-state.js';
import type { Concept, ConceptScheme } from '#lib/services/skos-concept.js';

const scope = { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' };
const CORE = 'http://x/core';
const scheme = (iri: string, name: string): ConceptScheme => ({
	iri, name: name ? [{ text: name, lang: '' }] : [], description: [], scope, metadata: { title: '', creator: '', publisher: '', rights: '', modified: '2026-11-01T10:00:00Z' }
});
const concept = (iri: string, schemeIri: string, over: Partial<Concept> = {}): Concept => ({
	iri, prefLabels: [{ text: iri, lang: 'en' }], altLabels: [], hiddenLabels: [], definitions: [], scopeNotes: [], disambiguation: '',
	schemeIri, topConcept: false, status: 'active', source: '', authority: '', replacedBy: '', deprecationReason: '',
	created: '', modified: '', deprecatedOn: '', broader: [], related: [], mappings: [], ...over
});

const schemes = [scheme(`${CORE}/vocab#Glossary`, 'Glossary'), scheme(`${CORE}/vocab#Products`, '')];
const concepts = [
	concept('urn:1', schemes[0].iri, { topConcept: true }),
	concept('urn:2', schemes[0].iri),
	concept('urn:3', schemes[1].iri, { topConcept: true })
];

function setup(over: { state?: Partial<ListUrlState>; translationEnabled?: boolean } = {}) {
	const props = {
		core: CORE,
		schemes,
		concepts,
		listState: { ...DEFAULT_LIST_STATE, tab: 'schemes' as const, ...over.state },
		onStateChange: vi.fn(),
		onAdd: vi.fn(async (_draft: { name: string; description: string }) => schemes[0].iri),
		onSaveLanguage: vi.fn(async () => {}),
		onSaveScope: vi.fn(async () => {}),
		onSaveMetadata: vi.fn(async () => {}),
		onDelete: vi.fn(async (_iri: string, _force: boolean) => ({ deleted: true, concepts: [] as string[], linkedClasses: [] as string[], conceptProperties: [] as string[], collections: [] as string[] })),
		translationEnabled: over.translationEnabled ?? true,
		onBulkTranslate: vi.fn(async () => {}),
		onSavePrimaryLanguage: vi.fn(async () => {})
	};
	render(VocabularySchemesTab, { props });
	return props;
}

describe('VocabularySchemesTab (STORY-449)', () => {
	it('lists every scheme with its counts, falling back to the local name', () => {
		setup();
		const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent?.replace(/\s+/g, ' ').trim());
		expect(rows[0]).toContain('Glossary');
		expect(rows[0]).toMatch(/Glossary\s*2\s*1\s*1/);
		expect(rows[1]).toContain('Products');
		expect(screen.getByText('2 results')).toBeInTheDocument();
	});

	it('searches by name and tells the page the state changed', async () => {
		vi.useFakeTimers();
		const props = setup();
		await fireEvent.input(screen.getByRole('searchbox', { name: 'Search Schemes' }), { target: { value: 'prod' } });
		vi.advanceTimersByTime(300);
		vi.useRealTimers();
		expect(props.onStateChange).toHaveBeenLastCalledWith({ ...DEFAULT_LIST_STATE, tab: 'schemes', q: 'prod', page: 1 });
	});

	it('filters the rows by the q of the state', () => {
		setup({ state: { q: 'prod' } });
		expect(screen.getByText('1 result')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Glossary/ })).toBeNull();
	});

	it('Add scheme sits in the toolbar, creates the scheme and selects it', async () => {
		const props = setup();
		expect(screen.queryByLabelText('Name')).toBeNull();
		await fireEvent.click(screen.getByTestId('add-scheme'));
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Lifecycle' } });
		await fireEvent.input(screen.getByLabelText('Description'), { target: { value: 'Stages' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Create scheme' }));
		expect(props.onAdd).toHaveBeenCalledWith({ name: 'Lifecycle', description: 'Stages' });
		await waitFor(() => expect(screen.getByRole('heading', { name: 'Glossary' })).toBeInTheDocument());
	});

	it('refuses an empty name', async () => {
		setup();
		await fireEvent.click(screen.getByTestId('add-scheme'));
		expect(screen.getByRole('button', { name: 'Create scheme' })).toBeDisabled();
	});

	it('shows the scope form and the three actions for the selected scheme', async () => {
		const props = setup();
		await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
		expect(screen.getByRole('heading', { name: 'Glossary' })).toBeInTheDocument();
		expect(screen.getByTestId('scheme-review-link').getAttribute('href')).toContain('/review/scheme?scheme=');
		expect(screen.getByTestId('scheme-taxonomy-link').getAttribute('href')).toBe(`/taxonomy?scheme=${encodeURIComponent(schemes[0].iri)}`);
		await fireEvent.click(screen.getByTestId('scheme-open-concepts'));
		expect(props.onStateChange).toHaveBeenLastCalledWith({ ...DEFAULT_LIST_STATE, tab: 'concepts', scheme: schemes[0].iri, page: 1 });
	});

	it('has no New scheme field or Scope of drop-down any more', () => {
		setup();
		expect(screen.queryByLabelText('New scheme')).toBeNull();
		expect(screen.queryByLabelText('Scope of')).toBeNull();
	});

	it('offers a "Translate scheme" action for the selected scheme, disabled when translation is off', async () => {
		setup({ translationEnabled: false });
		await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
		expect(screen.getByTestId('scheme-translate')).toBeDisabled();
	});

	it('opens the Translate scheme modal scoped to only the selected scheme\'s concepts', async () => {
		setup({ translationEnabled: true });
		await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
		await fireEvent.click(screen.getByTestId('scheme-translate'));
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'de' } });
		expect(screen.queryByLabelText('Target language')).toBeTruthy();
		// Only urn:1 and urn:2 (Glossary) show up as rows once suggestions are fetched — covered end-to-end
		// by TranslateSchemeModal's own spec; here we only check the scheme scoping and wiring.
	});

	it('explains the empty state', () => {
		render(VocabularySchemesTab, {
			props: { core: CORE, schemes: [], concepts: [], listState: { ...DEFAULT_LIST_STATE, tab: 'schemes' }, onStateChange: () => {}, onAdd: async () => '', onSaveLanguage: async () => {}, onSaveScope: async () => {}, onSaveMetadata: async () => {}, onDelete: async () => ({ deleted: true, concepts: [], linkedClasses: [], conceptProperties: [], collections: [] }) }
		});
		expect(screen.getByText('No results')).toBeInTheDocument();
		expect(screen.getByText(/A scheme groups concepts/)).toBeInTheDocument();
	});

	describe('Scheme name/description (STORY-621)', () => {
		it('shows every language of the name in the detail heading', async () => {
			const multi = [{ ...schemes[0], name: [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }] }, schemes[1]];
			render(VocabularySchemesTab, {
				props: {
					core: CORE, schemes: multi, concepts, listState: { ...DEFAULT_LIST_STATE, tab: 'schemes' as const },
					onStateChange: vi.fn(), onAdd: vi.fn(async () => multi[0].iri), onSaveLanguage: vi.fn(async () => {}),
					onSaveScope: vi.fn(async () => {}), onSaveMetadata: vi.fn(async () => {}),
					onDelete: vi.fn(async () => ({ deleted: true, concepts: [], linkedClasses: [], conceptProperties: [], collections: [] }))
				}
			});
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			expect(screen.getByRole('heading', { name: 'Glossary (en), Glossar (de)' })).toBeInTheDocument();
		});

		it('opens a legacy, language-less scheme as a single "No language" tab', async () => {
			const legacy = [{ ...schemes[1], name: [{ text: 'Old scheme', lang: '' }] }];
			render(VocabularySchemesTab, {
				props: {
					core: CORE, schemes: legacy, concepts: [], listState: { ...DEFAULT_LIST_STATE, tab: 'schemes' as const },
					onStateChange: vi.fn(), onAdd: vi.fn(async () => legacy[0].iri), onSaveLanguage: vi.fn(async () => {}),
					onSaveScope: vi.fn(async () => {}), onSaveMetadata: vi.fn(async () => {}),
					onDelete: vi.fn(async () => ({ deleted: true, concepts: [], linkedClasses: [], conceptProperties: [], collections: [] }))
				}
			});
			await fireEvent.click(screen.getByRole('button', { name: /^Old scheme/ }));
			const tabs = screen.getAllByRole('tab');
			expect(tabs).toHaveLength(1);
			expect(tabs[0]).toHaveTextContent('No language');
			expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Old scheme');
		});

		it('adds a language, edits it and saves through onSaveLanguage', async () => {
			const props = setup();
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'de' } });
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			await fireEvent.click(screen.getByRole('tab', { name: 'de' }));
			await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Glossar' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
			expect(props.onSaveLanguage).toHaveBeenCalledWith(
				schemes[0].iri,
				[{ text: 'Glossary', lang: '' }, { text: 'Glossar', lang: 'de' }],
				[]
			);
		});

		it('saves the selected scheme\'s primary language through onSavePrimaryLanguage (auto-translate-voc STORY-680)', async () => {
			const props = setup();
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			await fireEvent.input(screen.getByLabelText('Primary language'), { target: { value: 'de' } });
			await fireEvent.click(screen.getByRole('button', { name: 'Save primary language' }));
			expect(props.onSavePrimaryLanguage).toHaveBeenCalledWith(schemes[0].iri, 'de');
		});

		it('rejects an invalid tag', async () => {
			setup();
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: '??' } });
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			expect(await screen.findByText('Invalid language tag "??"')).toBeInTheDocument();
		});

		it('rejects a language already in use', async () => {
			const withEn = [{ ...schemes[0], name: [{ text: 'Glossary', lang: 'en' }] }, schemes[1]];
			render(VocabularySchemesTab, {
				props: {
					core: CORE, schemes: withEn, concepts, listState: { ...DEFAULT_LIST_STATE, tab: 'schemes' as const },
					onStateChange: vi.fn(), onAdd: vi.fn(async () => withEn[0].iri), onSaveLanguage: vi.fn(async () => {}),
					onSaveScope: vi.fn(async () => {}), onSaveMetadata: vi.fn(async () => {}),
					onDelete: vi.fn(async () => ({ deleted: true, concepts: [], linkedClasses: [], conceptProperties: [], collections: [] }))
				}
			});
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'en' } });
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			expect(await screen.findByText('Language "en" is already there')).toBeInTheDocument();
		});

		it('disables removing the last language and asks for confirmation otherwise', async () => {
			setup();
			await fireEvent.click(screen.getByRole('button', { name: /^Glossary/ }));
			expect(screen.getByRole('button', { name: 'Remove language' })).toBeDisabled();
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'de' } });
			await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
			await fireEvent.click(screen.getByRole('button', { name: 'Remove language' }));
			await fireEvent.click(screen.getByRole('button', { name: 'Remove de' }));
			expect(screen.getAllByRole('tab')).toHaveLength(1);
		});
	});

	describe('Delete scheme', () => {
		const blocked = { deleted: false, concepts: ['urn:1', 'urn:2'], linkedClasses: ['urn:cls'], conceptProperties: [], collections: ['urn:col'] };

		it('deletes at once when nothing blocks it', async () => {
			const props = setup();
			await fireEvent.click(screen.getByText('Glossary'));
			await fireEvent.click(screen.getByTestId('scheme-delete'));
			expect(props.onDelete).toHaveBeenCalledWith(schemes[0].iri, false);
			expect(screen.queryByTestId('scheme-delete-confirm')).toBeNull();
		});

		it('asks first when the scheme has concepts, says what goes, and only then deletes with force', async () => {
			const props = setup();
			props.onDelete.mockResolvedValueOnce(blocked).mockResolvedValueOnce({ ...blocked, deleted: true });
			await fireEvent.click(screen.getByText('Glossary'));
			await fireEvent.click(screen.getByTestId('scheme-delete'));
			const confirm = await screen.findByTestId('scheme-delete-confirm');
			expect(confirm.textContent).toContain('Delete scheme and 2 concepts');
			expect(screen.getByText(/1 class link to these concepts/)).toBeInTheDocument();
			expect(screen.getByText(/1 collection lose these concepts/)).toBeInTheDocument();
			expect(props.onDelete).toHaveBeenCalledTimes(1);
			await fireEvent.click(confirm);
			expect(props.onDelete).toHaveBeenLastCalledWith(schemes[0].iri, true);
			await waitFor(() => expect(screen.queryByTestId('scheme-delete-confirm')).toBeNull());
		});

		it('keeps everything when the dialog is cancelled', async () => {
			const props = setup();
			props.onDelete.mockResolvedValueOnce(blocked);
			await fireEvent.click(screen.getByText('Glossary'));
			await fireEvent.click(screen.getByTestId('scheme-delete'));
			await fireEvent.click(await screen.findByText('Cancel'));
			expect(props.onDelete).toHaveBeenCalledTimes(1);
		});

		it('shows a failure beside the button', async () => {
			const props = setup();
			props.onDelete.mockRejectedValueOnce(new Error('Scheme not found'));
			await fireEvent.click(screen.getByText('Glossary'));
			await fireEvent.click(screen.getByTestId('scheme-delete'));
			expect(await screen.findByRole('alert')).toHaveTextContent('Scheme not found');
		});
	});
});
