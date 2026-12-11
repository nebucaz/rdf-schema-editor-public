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
