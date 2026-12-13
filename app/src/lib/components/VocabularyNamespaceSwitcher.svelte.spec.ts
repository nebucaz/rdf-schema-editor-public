import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import VocabularyNamespaceSwitcher from './VocabularyNamespaceSwitcher.svelte';

const ns = (baseIri: string, prefix: string) => ({
	baseIri, prefix, description: null, color: null, publisher: null, license: null,
	locked: false, defaultHidden: false, listedInFilter: true, vocabulary: true, pipeline: false
});

describe('VocabularyNamespaceSwitcher (STORY-634)', () => {
	it('lists every namespace given, with the active one selected', () => {
		render(VocabularyNamespaceSwitcher, {
			props: { namespaces: [ns('http://e/core', 'core'), ns('http://e/gov', 'gov')], active: 'http://e/gov', onSelect: vi.fn() }
		});
		const select = screen.getByLabelText('Vocabulary namespace') as HTMLSelectElement;
		expect([...select.options].map((o) => o.value)).toEqual(['http://e/core', 'http://e/gov']);
		expect(select.value).toBe('http://e/gov');
	});

	it('calls onSelect with the newly chosen namespace', async () => {
		const onSelect = vi.fn();
		render(VocabularyNamespaceSwitcher, {
			props: { namespaces: [ns('http://e/core', 'core'), ns('http://e/gov', 'gov')], active: 'http://e/core', onSelect }
		});
		await fireEvent.change(screen.getByLabelText('Vocabulary namespace'), { target: { value: 'http://e/gov' } });
		expect(onSelect).toHaveBeenCalledWith('http://e/gov');
	});

	it('shows a single option selected by default when only one namespace exists', () => {
		render(VocabularyNamespaceSwitcher, {
			props: { namespaces: [ns('http://e/core', 'core')], active: 'http://e/core', onSelect: vi.fn() }
		});
		const select = screen.getByLabelText('Vocabulary namespace') as HTMLSelectElement;
		expect(select.options).toHaveLength(1);
		expect(select.value).toBe('http://e/core');
	});

	it('falls back to the base IRI when a namespace has no prefix', () => {
		render(VocabularyNamespaceSwitcher, {
			props: { namespaces: [ns('http://e/core', '')], active: 'http://e/core', onSelect: vi.fn() }
		});
		expect(screen.getByText('http://e/core')).toBeTruthy();
	});
});
