import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ConceptForm from './ConceptForm.svelte';
import type { Concept } from '#lib/services/skos-concept.js';

const concept = (over: Partial<Concept> = {}): Concept => ({
	iri: 'urn:c:1',
	prefLabels: [{ text: 'Customer', lang: 'en' }],
	altLabels: [{ text: 'Client', lang: 'en' }],
	hiddenLabels: [],
	definitions: [{ text: 'A party that buys goods.', lang: '' }],
	scopeNotes: [],
	disambiguation: '',
	schemeIri: 'urn:s:1',
	topConcept: false,
	status: 'active',
	source: '',
	authority: '',
	replacedBy: '',
	deprecationReason: '',
	created: '2026-11-01',
	modified: '2026-11-01',
	deprecatedOn: '',
	...over
});

const schemes = [{ iri: 'urn:s:1', name: [{ text: 'Glossary', lang: '' }], description: [], scope: { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' } }];

function setup(props: Record<string, unknown> = {}) {
	const onSave = vi.fn(async () => {});
	const onCancel = vi.fn();
	const onAddAlternative = vi.fn(async () => {});
	render(ConceptForm, { props: { schemes, existing: [concept()], onSave, onCancel, onAddAlternative, ...props } });
	return { onSave, onCancel, onAddAlternative };
}

const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

describe('ConceptForm (STORY-323)', () => {
	it('suggests an existing concept while the preferred label is typed and offers "add as alternative label"', async () => {
		const { onAddAlternative } = setup({ existing: [concept()] });
		await type('Preferred label', 'Customers');
		expect(screen.getByText(/Similar concept/i)).toBeTruthy();
		expect(screen.getByText('Customer')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Add as alternative label' }));
		expect(onAddAlternative).toHaveBeenCalledWith('urn:c:1', 'Customers', 'en');
	});

	it('shows no suggestion for an unrelated label', async () => {
		setup();
		await type('Preferred label', 'Warehouse');
		expect(screen.queryByText(/Similar concept/i)).toBeNull();
	});

	it('does not suggest the concept being edited', async () => {
		setup({ initial: concept() });
		expect(screen.queryByText(/Similar concept/i)).toBeNull();
	});

	it('shows validation messages and does not save an incomplete concept', async () => {
		const { onSave } = setup();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(screen.getByText('A preferred label is required')).toBeTruthy();
		expect(onSave).not.toHaveBeenCalled();
	});

	it('refuses parentheses in the preferred label and points to the disambiguation field', async () => {
		const { onSave } = setup();
		await type('Preferred label', 'Bank (finance)');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(screen.getByText(/must not contain parentheses/)).toBeTruthy();
		expect(onSave).not.toHaveBeenCalled();
	});

	it('prompts for a scope note when a disambiguation is entered', async () => {
		setup();
		expect(screen.queryByText(/Add a scope note/i)).toBeNull();
		await type('Disambiguation', 'finance');
		expect(screen.getByText(/Add a scope note/i)).toBeTruthy();
		await type('Scope note', 'The institution, not the river bank');
		expect(screen.queryByText(/Add a scope note/i)).toBeNull();
	});

	it('shows the genus and differentia hint next to the definition', () => {
		setup();
		expect(screen.getByText(/what kind of thing it is.*what sets it apart/i)).toBeTruthy();
	});

	it('has a Notation field, one code per line, empty lines dropped (STORY-406)', async () => {
		const { onSave } = setup({ existing: [] });
		await type('Preferred label', 'Warehouse');
		await type('Notation (one per line)', 'WH-01\n\n WH-02 ');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const saved = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(saved.notation).toEqual(['WH-01', 'WH-02']);
	});

	it('keeps definitions in other languages and the language of the shown one when editing (STORY-480)', async () => {
		const defs = [{ text: 'A buyer.', lang: 'en' }, { text: 'Ein Käufer.', lang: 'de' }];
		const { onSave } = setup({ initial: concept({ definitions: defs }) });
		await type('Definition', 'A party that buys.');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const saved = (onSave.mock.calls[0] as unknown as [{ definitions: unknown }])[0];
		expect(saved.definitions).toEqual([{ text: 'A party that buys.', lang: 'en' }, { text: 'Ein Käufer.', lang: 'de' }]);
	});

	it('writes an untagged definition back untagged (STORY-480)', async () => {
		const { onSave } = setup({ initial: concept() });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const saved = (onSave.mock.calls[0] as unknown as [{ definitions: unknown }])[0];
		expect(saved.definitions).toEqual([{ text: 'A party that buys goods.', lang: '' }]);
	});

	it('shows the stored notation when editing (STORY-406)', () => {
		setup({ initial: concept({ notation: ['C-7'] }) });
		expect((screen.getByLabelText('Notation (one per line)') as HTMLTextAreaElement).value).toBe('C-7');
	});

	it('has Examples and Editorial notes fields, one per line (STORY-407)', async () => {
		const { onSave } = setup({ existing: [] });
		await type('Preferred label', 'Warehouse');
		await type('Examples (one per line)', 'Rotterdam hub\n\nParcel depot');
		await type('Editorial notes (internal, one per line)', 'Check with logistics');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const saved = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(saved.example).toEqual(['Rotterdam hub', 'Parcel depot']);
		expect(saved.editorialNote).toEqual(['Check with logistics']);
	});

	it('lists the collections a concept belongs to, read-only (STORY-410)', () => {
		setup({
			initial: concept(),
			collections: [
				{ iri: 'urn:coll:A', prefLabels: [{ text: 'Regions', lang: 'en' }], ordered: false, members: ['urn:c:1'] },
				{ iri: 'urn:coll:B', prefLabels: [{ text: 'Other', lang: 'en' }], ordered: false, members: ['urn:c:9'] }
			]
		});
		expect(screen.getByText('In collections')).toBeTruthy();
		expect(screen.getByText('Regions')).toBeTruthy();
		expect(screen.queryByText('Other')).toBeNull();
	});

	it('saves a complete draft with alternative labels one per line', async () => {
		const { onSave } = setup({ existing: [] });
		await type('Preferred label', '  Invoice ');
		await type('Alternative labels (one per line)', 'Bill\nStatement ');
		await type('Definition', 'A request for payment.');
		await fireEvent.change(screen.getByLabelText('Scheme'), { target: { value: 'urn:s:1' } });
		await fireEvent.click(screen.getByLabelText('Top concept'));
		await type('Source', 'ISO 704');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

		expect(onSave).toHaveBeenCalledTimes(1);
		const saved = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(saved).toMatchObject({
			prefLabels: [{ text: 'Invoice', lang: 'en' }],
			altLabels: [{ text: 'Bill', lang: 'en' }, { text: 'Statement', lang: 'en' }],
			definitions: [{ text: 'A request for payment.', lang: 'en' }],
			schemeIri: 'urn:s:1',
			topConcept: true,
			source: 'ISO 704',
			status: 'proposed'
		});
	});

	it('keeps the status and extra-language labels of the concept being edited', async () => {
		const initial = concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] });
		const { onSave } = setup({ initial, existing: [initial] });
		await type('Definition', 'Changed.');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const saved = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(saved).toMatchObject({
			status: 'active',
			prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }],
			definitions: [{ text: 'Changed.', lang: 'en' }, { text: 'A party that buys goods.', lang: '' }]
		});
	});

	it('shows an error from the connector', async () => {
		const onSave = vi.fn(async () => {
			throw new Error('A concept "Invoice" already exists');
		});
		setup({ onSave, existing: [] });
		await type('Preferred label', 'Invoice');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(await screen.findByText(/already exists/)).toBeTruthy();
	});
});

describe('ConceptForm language tabs (STORY-483)', () => {
	const bilingual = () =>
		concept({
			prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }],
			altLabels: [{ text: 'Client', lang: 'en' }, { text: 'Abnehmer', lang: 'de' }],
			hiddenLabels: [{ text: 'Custommer', lang: 'en' }],
			definitions: [{ text: 'A buyer.', lang: 'en' }, { text: 'Ein Käufer.', lang: 'de' }]
		});
	const tabNamed = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
	const saved = (onSave: ReturnType<typeof vi.fn>) => (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];

	it('opens one tab per language, each with its own texts', async () => {
		setup({ initial: bilingual() });
		expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['en', 'de']);
		expect((screen.getByLabelText('Preferred label') as HTMLInputElement).value).toBe('Customer');
		await fireEvent.click(tabNamed('de'));
		expect((screen.getByLabelText('Preferred label') as HTMLInputElement).value).toBe('Kunde');
		expect((screen.getByLabelText('Definition') as HTMLTextAreaElement).value).toBe('Ein Käufer.');
		expect((screen.getByLabelText('Alternative labels (one per line)') as HTMLTextAreaElement).value).toBe('Abnehmer');
	});

	it('editing de leaves en and every label language unchanged', async () => {
		const { onSave } = setup({ initial: bilingual() });
		await fireEvent.click(tabNamed('de'));
		await type('Definition', 'Ein Abnehmer.');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(saved(onSave)).toMatchObject({
			prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }],
			altLabels: [{ text: 'Client', lang: 'en' }, { text: 'Abnehmer', lang: 'de' }],
			hiddenLabels: [{ text: 'Custommer', lang: 'en' }],
			definitions: [{ text: 'A buyer.', lang: 'en' }, { text: 'Ein Abnehmer.', lang: 'de' }]
		});
	});

	it('adds a language and saves its texts', async () => {
		const { onSave } = setup({ initial: concept() });
		await type('New language tag', 'FR');
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		await type('Preferred label', 'Client');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(saved(onSave).prefLabels).toEqual([{ text: 'Customer', lang: 'en' }, { text: 'Client', lang: 'fr' }]);
	});

	it('refuses an invalid and a duplicate language tag', async () => {
		setup({ initial: concept() });
		const before = screen.getAllByRole('tab').length;
		await type('New language tag', 'not a tag');
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getByText(/Invalid language tag/)).toBeTruthy();
		await type('New language tag', 'EN');
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getByText(/already there/)).toBeTruthy();
		expect(screen.getAllByRole('tab')).toHaveLength(before);
	});

	it('a new concept starts with an en tab', () => {
		setup();
		expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['en']);
	});

	it('opens untagged texts in a "No language" tab', () => {
		setup({ initial: concept({ prefLabels: [{ text: 'Customer', lang: '' }], altLabels: [], definitions: [] }) });
		expect(screen.getAllByRole('tab').map((t) => t.textContent?.trim())).toEqual(['No language']);
	});

	it('removes a language with its texts after confirming, and never the last one', async () => {
		const { onSave } = setup({ initial: bilingual() });
		await fireEvent.click(tabNamed('de'));
		await fireEvent.click(screen.getByRole('button', { name: 'Remove language' }));
		expect(screen.getByRole('alert').textContent).toMatch(/every text/);
		await fireEvent.click(screen.getByRole('button', { name: 'Remove de' }));
		expect(screen.getAllByRole('tab')).toHaveLength(1);
		expect((screen.getByRole('button', { name: 'Remove language' }) as HTMLButtonElement).disabled).toBe(true);
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const draft = saved(onSave);
		expect(draft.prefLabels).toEqual([{ text: 'Customer', lang: 'en' }]);
		expect(draft.altLabels).toEqual([{ text: 'Client', lang: 'en' }]);
		expect(draft.definitions).toEqual([{ text: 'A buyer.', lang: 'en' }]);
	});

	it('tabs are a keyboard-operable tablist', async () => {
		setup({ initial: bilingual() });
		expect(screen.getByRole('tablist')).toBeTruthy();
		await fireEvent.keyDown(tabNamed('en'), { key: 'ArrowRight' });
		expect(tabNamed('de').getAttribute('aria-selected')).toBe('true');
		await fireEvent.keyDown(tabNamed('de'), { key: 'ArrowRight' });
		expect(tabNamed('en').getAttribute('aria-selected')).toBe('true');
	});

	it('marks the tab with an error, names the language and shows that tab', async () => {
		const { onSave } = setup({ initial: bilingual() });
		await fireEvent.click(tabNamed('de'));
		await type('Preferred label', 'Kunde (B2B)');
		await fireEvent.click(tabNamed('en'));
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(onSave).not.toHaveBeenCalled();
		expect(tabNamed('de').textContent).toContain('!');
		expect(tabNamed('de').getAttribute('aria-selected')).toBe('true');
		expect(screen.getByText(/must not contain parentheses.*\(de\)/)).toBeTruthy();
	});

	it('suggests similar concepts from the active tab and adds the alternative in its language', async () => {
		const { onAddAlternative } = setup({ initial: bilingual(), existing: [concept({ iri: 'urn:c:2', prefLabels: [{ text: 'Verkauf', lang: 'de' }], altLabels: [] })] });
		await fireEvent.click(tabNamed('de'));
		await type('Preferred label', 'Verkäufe');
		await fireEvent.click(screen.getByRole('button', { name: 'Add as alternative label' }));
		expect(onAddAlternative).toHaveBeenCalledWith('urn:c:2', 'Verkäufe', 'de');
	});
});

describe('ConceptForm authority (business unit)', () => {
	const units = [{ iri: 'urn:bu:data', label: 'Data Office' }, { iri: 'urn:bu:fin', label: 'Finance' }];
	const savedDraft = (onSave: ReturnType<typeof vi.fn>) => (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];

	it('links a picked business unit', async () => {
		const { onSave } = setup({ initial: concept(), businessUnits: units });
		await type('Authority', 'fin');
		await fireEvent.click(screen.getByRole('option', { name: 'Finance' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(savedDraft(onSave)).toMatchObject({ authority: 'Finance', authorityIri: 'urn:bu:fin' });
		expect(savedDraft(onSave).authorityCreate).toBeUndefined();
	});

	it('asks to create a unit for a new name', async () => {
		const { onSave } = setup({ initial: concept(), businessUnits: units });
		await type('Authority', 'Legal');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(savedDraft(onSave)).toMatchObject({ authority: 'Legal', authorityCreate: true });
	});

	it('keeps an unchanged old text value as text, and a linked unit as a link', async () => {
		const old = setup({ initial: concept({ authority: 'Data Governance' }), businessUnits: units });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(savedDraft(old.onSave)).toMatchObject({ authority: 'Data Governance' });
		expect(savedDraft(old.onSave).authorityIri).toBeUndefined();
		expect(savedDraft(old.onSave).authorityCreate).toBeUndefined();
	});

	it('keeps a linked unit when the concept is saved unchanged', async () => {
		const { onSave } = setup({ initial: concept({ authority: 'Finance', authorityIri: 'urn:bu:fin' }), businessUnits: units });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(savedDraft(onSave)).toMatchObject({ authority: 'Finance', authorityIri: 'urn:bu:fin' });
	});
});

describe('ConceptForm authority without the unit list', () => {
	it('keeps the link of a concept even when the list of units has not loaded', async () => {
		const { onSave } = setup({ initial: concept({ authority: 'Finance', authorityIri: 'urn:bu:fin' }), businessUnits: [] });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		const draft = (onSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(draft).toMatchObject({ authority: 'Finance', authorityIri: 'urn:bu:fin' });
		expect(draft.authorityCreate).toBeUndefined();
	});
});

describe('ConceptForm Translate action (STORY-671)', () => {
	it('shows no Translate button for a brand-new concept (no initial)', () => {
		setup({ translationEnabled: true, onTranslate: vi.fn(async () => {}) });
		expect(screen.queryByRole('button', { name: 'Translate' })).toBeNull();
	});

	it('is disabled, not hidden, when TRANSLATION_ENABLED is false', () => {
		setup({ initial: concept(), translationEnabled: false, onTranslate: vi.fn(async () => {}) });
		const button = screen.getByRole('button', { name: 'Translate' });
		expect(button).toBeDisabled();
		expect(button.title).toMatch(/not configured/i);
	});

	it('is enabled when TRANSLATION_ENABLED is true, and opens the Translate modal', async () => {
		setup({ initial: concept(), translationEnabled: true, onTranslate: vi.fn(async () => {}) });
		const button = screen.getByRole('button', { name: 'Translate' });
		expect(button).toBeEnabled();
		await fireEvent.click(button);
		expect(screen.getByLabelText('Target language')).toBeTruthy();
	});

	it('opens the Translate modal automatically, pre-selected to initialTranslateTo (STORY-674)', () => {
		setup({ initial: concept(), translationEnabled: true, onTranslate: vi.fn(async () => {}), initialTranslateTo: 'de' });
		expect(screen.getByLabelText('Target language')).toHaveValue('de');
	});

	it('does not auto-open the Translate modal without initialTranslateTo', () => {
		setup({ initial: concept(), translationEnabled: true, onTranslate: vi.fn(async () => {}) });
		expect(screen.queryByLabelText('Target language')).toBeNull();
	});
});

describe('ConceptForm passes the scheme primary language to Translate (auto-translate-voc STORY-680)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('sends the scheme\'s primary language text, not array order, for the concept\'s source', async () => {
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({
				prefLabels: [{ text: 'Kunde', lang: 'de' }, { text: 'Customer', lang: 'en' }],
				definitions: [{ text: 'Eine Partei.', lang: 'de' }, { text: 'A party.', lang: 'en' }]
			}),
			schemes: withPrimaryLang,
			translationEnabled: true,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: 'fr' } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => expect(fetchFn).toHaveBeenCalled());
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.sourceLang).toBe('en');
	});
});

describe('ConceptForm marks the scheme\'s primary language tab (auto-translate-voc)', () => {
	it('marks the tab whose language is the scheme\'s primary language', () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }),
			schemes: withPrimaryLang
		});
		expect(screen.getByRole('tab', { name: 'en' }).querySelector('.dot.primary')).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'de' }).querySelector('.dot.primary')).toBeNull();
	});

	it('marks no tab when the scheme has no primary language', () => {
		setup({ initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }) });
		expect(screen.getByRole('tab', { name: 'en' }).querySelector('.dot.primary')).toBeNull();
		expect(screen.getByRole('tab', { name: 'de' }).querySelector('.dot.primary')).toBeNull();
	});

	it('disables removing the primary language tab, even when another language is also present', async () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }),
			schemes: withPrimaryLang,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'en' }));
		const removeButton = screen.getByRole('button', { name: 'Remove language' }) as HTMLButtonElement;
		expect(removeButton.disabled).toBe(true);
		expect(removeButton.title).toMatch(/primary language/i);
	});

	it('still allows removing a non-primary language tab', async () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }),
			schemes: withPrimaryLang,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'de' }));
		const removeButton = screen.getByRole('button', { name: 'Remove language' }) as HTMLButtonElement;
		expect(removeButton.disabled).toBe(false);
		await fireEvent.click(removeButton);
		await fireEvent.click(screen.getByRole('button', { name: 'Remove de' }));
		expect(screen.queryByRole('tab', { name: 'de' })).toBeNull();
	});
});

describe('ConceptForm suggests the scheme\'s primary language to add (ent-debug STORY-002)', () => {
	function addableLangs(): string[] {
		const datalist = document.getElementById('concept-form-langs');
		return Array.from(datalist?.querySelectorAll('option') ?? []).map((o) => o.getAttribute('value') ?? '');
	}

	it('shows the primary language first when the concept has no tab for it yet', () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Kunde', lang: 'de' }], altLabels: [], definitions: [] }),
			schemes: withPrimaryLang
		});
		const options = addableLangs();
		expect(options).toContain('en');
		expect(options[0]).toBe('en');
	});

	it('does not suggest the primary language again once a tab for it already exists', () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }], altLabels: [], definitions: [] }),
			schemes: withPrimaryLang
		});
		expect(addableLangs()).not.toContain('en');
	});

	it('produces the same suggestion list as before when the scheme has no primary language', () => {
		setup({
			initial: concept({ prefLabels: [{ text: 'Kunde', lang: 'de' }], altLabels: [], definitions: [] })
		});
		const options = addableLangs();
		expect(options).not.toContain('de');
		expect(options.length).toBeGreaterThan(0);
	});
});

describe('ConceptForm prefills Translate\'s target language from the active tab (auto-translate-voc)', () => {
	it('pre-selects the active (non-primary) language tab as the target when the scheme has a primary language', async () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({
				prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }],
				definitions: [{ text: 'A party that buys goods.', lang: 'en' }]
			}),
			schemes: withPrimaryLang,
			translationEnabled: true,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'de' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		expect(screen.getByLabelText('Target language')).toHaveValue('de');
	});

	it('leaves the target language unset when the scheme has no primary language', async () => {
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }),
			translationEnabled: true,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'de' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		expect(screen.getByLabelText('Target language')).toHaveValue('');
	});

	it('leaves the target language unset when the active tab is itself the primary language', async () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({ prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }] }),
			schemes: withPrimaryLang,
			translationEnabled: true,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'en' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		expect(screen.getByLabelText('Target language')).toHaveValue('');
	});

	it('re-applies the active tab on a second open, after switching tabs', async () => {
		const withPrimaryLang = [{ ...schemes[0], primaryLanguage: 'en' }];
		setup({
			initial: concept({
				prefLabels: [{ text: 'Customer', lang: 'en' }, { text: 'Kunde', lang: 'de' }, { text: 'Client', lang: 'fr' }]
			}),
			schemes: withPrimaryLang,
			translationEnabled: true,
			onTranslate: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'de' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		expect(screen.getByLabelText('Target language')).toHaveValue('de');
		await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
		await fireEvent.click(screen.getByRole('tab', { name: 'fr' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		expect(screen.getByLabelText('Target language')).toHaveValue('fr');
	});
});

describe('ConceptForm reflects an accepted translation locally (auto-translate-voc STORY-679)', () => {
	afterEach(() => vi.unstubAllGlobals());

	const okResponse = (items: { id: string; text: string }[]) =>
		new Response(JSON.stringify({ items }), { status: 200, headers: { 'content-type': 'application/json' } });

	async function openAndFetch(targetLang: string, suggestedPrefLabel = 'Kunde') {
		await fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
		await fireEvent.change(screen.getByLabelText('Target language'), { target: { value: targetLang } });
		await fireEvent.click(screen.getByRole('button', { name: /get suggestions/i }));
		await waitFor(() => screen.getByDisplayValue(suggestedPrefLabel));
	}

	it('adds a new tab, pre-filled, and selects it, without waiting for a reload', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => okResponse([{ id: 'prefLabel', text: 'Kunde' }, { id: 'definition', text: 'Eine Partei, die Waren kauft.' }])));
		const onTranslate = vi.fn(async () => {});
		setup({ initial: concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }] }), translationEnabled: true, onTranslate });
		await openAndFetch('de');
		const [acceptPrefLabel] = screen.getAllByRole('button', { name: /^accept$/i });
		await fireEvent.click(acceptPrefLabel);
		await waitFor(() => expect(onTranslate).toHaveBeenCalledWith('prefLabel', 'de', 'Kunde'));
		const tab = screen.getByRole('tab', { name: 'de' });
		expect(tab).toBeInTheDocument();
		expect(tab).toHaveAttribute('aria-selected', 'true');
		expect((screen.getByLabelText('Preferred label') as HTMLInputElement).value).toBe('Kunde');
	});

	it('fills an already-open tab in place instead of duplicating it', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => okResponse([{ id: 'prefLabel', text: 'Fournisseur' }, { id: 'definition', text: 'Une partie.' }])));
		const onTranslate = vi.fn(async () => {});
		setup({ initial: concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }] }), translationEnabled: true, onTranslate });
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'fr' } });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getAllByRole('tab')).toHaveLength(2);
		await fireEvent.click(screen.getByRole('tab', { name: 'en' }));
		await openAndFetch('fr', 'Fournisseur');
		const [acceptPrefLabel] = screen.getAllByRole('button', { name: /^accept$/i });
		await fireEvent.click(acceptPrefLabel);
		await waitFor(() => expect(onTranslate).toHaveBeenCalledWith('prefLabel', 'fr', 'Fournisseur'));
		expect(screen.getAllByRole('tab')).toHaveLength(2);
		expect(screen.getByRole('tab', { name: 'fr' })).toHaveAttribute('aria-selected', 'true');
		expect((screen.getByLabelText('Preferred label') as HTMLInputElement).value).toBe('Fournisseur');
	});

	it('leaves tabs untouched when the write fails', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => okResponse([{ id: 'prefLabel', text: 'Kunde' }, { id: 'definition', text: 'Eine Partei.' }])));
		const onTranslate = vi.fn(async () => {
			throw new Error('boom');
		});
		setup({ initial: concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }] }), translationEnabled: true, onTranslate });
		await openAndFetch('de');
		const [acceptPrefLabel] = screen.getAllByRole('button', { name: /^accept$/i });
		await fireEvent.click(acceptPrefLabel);
		await waitFor(() => expect(onTranslate).toHaveBeenCalled());
		expect(screen.queryByRole('tab', { name: 'de' })).toBeNull();
		expect(screen.getAllByRole('tab')).toHaveLength(1);
	});
});

describe('ConceptForm AI-assist trigger (ai-writer STORY-009)', () => {
	const AI_LABEL = 'Get AI help with this definition';

	it('shows no AI-assist icon for a brand-new concept (no initial)', () => {
		setup({ conceptWriterEnabled: true, onAiAssist: vi.fn(async () => {}) });
		expect(screen.queryByRole('button', { name: AI_LABEL })).toBeNull();
	});

	it('shows no AI-assist icon when onAiAssist is not given, even for an existing concept', () => {
		setup({ initial: concept(), conceptWriterEnabled: true });
		expect(screen.queryByRole('button', { name: AI_LABEL })).toBeNull();
	});

	it('is disabled, not hidden, when conceptWriterEnabled is false', () => {
		setup({ initial: concept(), conceptWriterEnabled: false, onAiAssist: vi.fn(async () => {}) });
		const button = screen.getByRole('button', { name: AI_LABEL });
		expect(button).toBeDisabled();
		expect(button.title).toMatch(/not configured/i);
	});

	it('is enabled when conceptWriterEnabled is true, and opens the AI-assist modal with a context built from the form', async () => {
		setup({
			initial: concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }] }),
			conceptWriterEnabled: true,
			onAiAssist: vi.fn(async () => {})
		});
		const button = screen.getByRole('button', { name: AI_LABEL });
		expect(button).toBeEnabled();
		await fireEvent.click(button);
		expect(screen.getByLabelText(/what should the definition say/i)).toBeTruthy();
		expect(screen.getByText(/Current definition: A party that buys goods\./)).toBeTruthy();
	});

	it('includes broader/related concept titles+definitions and the scheme scope in the built context', async () => {
		const parent = concept({ iri: 'urn:c:parent', prefLabels: [{ text: 'Party', lang: 'en' }], definitions: [{ text: 'Any actor.', lang: 'en' }] });
		const sibling = concept({ iri: 'urn:c:sibling', prefLabels: [{ text: 'Supplier', lang: 'en' }], definitions: [{ text: 'One who sells.', lang: 'en' }] });
		const schemeWithScope = [{ ...schemes[0], scope: { purpose: 'Shared business terms', decisionsSupported: '', outOfScope: '', stakeholders: '' } }];
		const target = concept({ broader: ['urn:c:parent'], related: ['urn:c:sibling'] });
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ alternatives: ['x', 'y', 'z'] }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		setup({
			initial: target,
			existing: [target, parent, sibling],
			schemes: schemeWithScope,
			conceptWriterEnabled: true,
			onAiAssist: vi.fn(async () => {})
		});
		await fireEvent.click(screen.getByRole('button', { name: AI_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => expect(fetchFn).toHaveBeenCalled());
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.context).toMatch(/Party/);
		expect(body.context).toMatch(/Any actor\./);
		expect(body.context).toMatch(/Supplier/);
		expect(body.context).toMatch(/One who sells\./);
		expect(body.context).toMatch(/Shared business terms/);
		vi.unstubAllGlobals();
	});

	it('applying a candidate fills the active tab\'s definition and calls onAiAssist with its language and the text', async () => {
		const onAiAssist = vi.fn(async () => {});
		const fetchFn = vi.fn(async () => new Response(JSON.stringify({ alternatives: ['A refined definition.', 'b', 'c'] }), { status: 200, headers: { 'content-type': 'application/json' } }));
		vi.stubGlobal('fetch', fetchFn);
		setup({
			initial: concept({ definitions: [{ text: 'A party that buys goods.', lang: 'en' }] }),
			conceptWriterEnabled: true,
			onAiAssist
		});
		await fireEvent.click(screen.getByRole('button', { name: AI_LABEL }));
		await fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
		await waitFor(() => screen.getByDisplayValue('A refined definition.'));
		const [applyFirst] = screen.getAllByRole('button', { name: /^apply$/i });
		await fireEvent.click(applyFirst);
		await waitFor(() => expect(onAiAssist).toHaveBeenCalledWith('en', 'A refined definition.'));
		expect((screen.getByLabelText('Definition') as HTMLTextAreaElement).value).toBe('A refined definition.');
		vi.unstubAllGlobals();
	});
});
