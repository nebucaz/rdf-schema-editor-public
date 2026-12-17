import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SchemeLanguageForm from './SchemeLanguageForm.svelte';
import type { ConceptScheme } from '#lib/services/skos-concept.js';

const scope = { purpose: '', decisionsSupported: '', outOfScope: '', stakeholders: '' };
const scheme = (over: Partial<ConceptScheme> = {}): ConceptScheme => ({
	iri: 'urn:s',
	name: [{ text: 'Glossary', lang: 'en' }],
	description: [{ text: 'Shared terms', lang: 'en' }],
	scope,
	...over
});

describe('SchemeLanguageForm (STORY-621)', () => {
	it('shows the stored name and description for the one language present', () => {
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}) } });
		expect(screen.getAllByRole('tab')).toHaveLength(1);
		expect(screen.getByRole('tab', { name: 'en' })).toBeInTheDocument();
		expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Glossary');
		expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Shared terms');
	});

	it('opens a legacy, language-less scheme as a single "No language" tab', () => {
		render(SchemeLanguageForm, {
			props: { scheme: scheme({ name: [{ text: 'Old scheme', lang: '' }], description: [] }), onSave: vi.fn(async () => {}) }
		});
		const tabs = screen.getAllByRole('tab');
		expect(tabs).toHaveLength(1);
		expect(tabs[0]).toHaveTextContent('No language');
		expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Old scheme');
	});

	it('adds a language, edits its fields independently of the first, and saves every language through onSave', async () => {
		const onSave = vi.fn(async () => {});
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave } });
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getAllByRole('tab')).toHaveLength(2);
		expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'Glossar' } });
		await fireEvent.input(screen.getByLabelText('Description'), { target: { value: 'Geteilte Begriffe' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
		expect(onSave).toHaveBeenCalledWith(
			[{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }],
			[{ text: 'Shared terms', lang: 'en' }, { text: 'Geteilte Begriffe', lang: 'de' }]
		);
	});

	it('rejects an invalid language tag without adding a tab', async () => {
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}) } });
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: '??' } });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getByText('Invalid language tag "??"')).toBeInTheDocument();
		expect(screen.getAllByRole('tab')).toHaveLength(1);
	});

	it('rejects a language already in use', async () => {
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}) } });
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'en' } });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		expect(screen.getByText('Language "en" is already there')).toBeInTheDocument();
		expect(screen.getAllByRole('tab')).toHaveLength(1);
	});

	it('disables removing the last language, and removes a second one only after confirming', async () => {
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}) } });
		expect(screen.getByRole('button', { name: 'Remove language' })).toBeDisabled();
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add language' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Remove language' }));
		expect(screen.getByRole('alert')).toHaveTextContent('Remove de');
		await fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
		expect(screen.getAllByRole('tab')).toHaveLength(2);
		await fireEvent.click(screen.getByRole('button', { name: 'Remove language' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Remove de' }));
		expect(screen.getAllByRole('tab')).toHaveLength(1);
	});

	it('shows a save failure beside the button', async () => {
		const onSave = vi.fn(async () => {
			throw new Error('Concept scheme not found');
		});
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
		expect(await screen.findByText('Concept scheme not found')).toBeInTheDocument();
	});
});

describe('SchemeLanguageForm primary language (auto-translate-voc STORY-680)', () => {
	it('shows no primary language field when onSavePrimaryLanguage is not given', () => {
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}) } });
		expect(screen.queryByLabelText('Primary language')).toBeNull();
	});

	it('shows the scheme\'s stored primary language and saves an edit through onSavePrimaryLanguage', async () => {
		const onSavePrimaryLanguage = vi.fn(async () => {});
		render(SchemeLanguageForm, {
			props: { scheme: scheme({ primaryLanguage: 'en' }), onSave: vi.fn(async () => {}), onSavePrimaryLanguage }
		});
		expect((screen.getByLabelText('Primary language') as HTMLInputElement).value).toBe('en');
		await fireEvent.input(screen.getByLabelText('Primary language'), { target: { value: 'de' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save primary language' }));
		expect(onSavePrimaryLanguage).toHaveBeenCalledWith('de');
		expect(await screen.findByText('Primary language saved.')).toBeInTheDocument();
	});

	it('rejects an invalid primary language tag without calling onSavePrimaryLanguage', async () => {
		const onSavePrimaryLanguage = vi.fn(async () => {});
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}), onSavePrimaryLanguage } });
		await fireEvent.input(screen.getByLabelText('Primary language'), { target: { value: '??' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save primary language' }));
		expect(screen.getByText('Invalid language tag "??"')).toBeInTheDocument();
		expect(onSavePrimaryLanguage).not.toHaveBeenCalled();
	});

	it('shows a save failure beside the primary language button', async () => {
		const onSavePrimaryLanguage = vi.fn(async () => {
			throw new Error('Concept scheme not found');
		});
		render(SchemeLanguageForm, { props: { scheme: scheme(), onSave: vi.fn(async () => {}), onSavePrimaryLanguage } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save primary language' }));
		expect(await screen.findByText('Concept scheme not found')).toBeInTheDocument();
	});

	it('marks the primary language\'s own tab with a dot', () => {
		render(SchemeLanguageForm, {
			props: {
				scheme: scheme({ name: [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }], primaryLanguage: 'en' }),
				onSave: vi.fn(async () => {}),
				onSavePrimaryLanguage: vi.fn(async () => {})
			}
		});
		expect(screen.getByRole('tab', { name: 'en' }).querySelector('.dot.primary')).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'de' }).querySelector('.dot.primary')).toBeNull();
	});

	it('moves the dot to match an unsaved edit to the primary language field', async () => {
		render(SchemeLanguageForm, {
			props: {
				scheme: scheme({ name: [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }], primaryLanguage: 'en' }),
				onSave: vi.fn(async () => {}),
				onSavePrimaryLanguage: vi.fn(async () => {})
			}
		});
		await fireEvent.input(screen.getByLabelText('Primary language'), { target: { value: 'de' } });
		expect(screen.getByRole('tab', { name: 'de' }).querySelector('.dot.primary')).toBeTruthy();
		expect(screen.getByRole('tab', { name: 'en' }).querySelector('.dot.primary')).toBeNull();
	});

	it('shows no dot on any tab when no primary language is set', () => {
		render(SchemeLanguageForm, {
			props: {
				scheme: scheme({ name: [{ text: 'Glossary', lang: 'en' }, { text: 'Glossar', lang: 'de' }] }),
				onSave: vi.fn(async () => {}),
				onSavePrimaryLanguage: vi.fn(async () => {})
			}
		});
		expect(screen.getByRole('tab', { name: 'en' }).querySelector('.dot.primary')).toBeNull();
		expect(screen.getByRole('tab', { name: 'de' }).querySelector('.dot.primary')).toBeNull();
	});
});
