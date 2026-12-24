import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import IdentitySearchBar from './IdentitySearchBar.svelte';
import {
	UNCLASSIFIED_FACET,
	CONCEPT_FACET,
	CLASS_FACET,
	PROPERTY_FACET,
	NODE_SHAPE_FACET,
	CONCEPT_SCHEME_FACET,
	COLLECTION_FACET
} from '#lib/utils/identity-search-url.js';

const base = {
	query: '',
	classIri: null as string | null,
	namespaceBaseIri: null,
	syncSource: null,
	syncStatus: null
};

function setup(values = base, isLoading = false) {
	const onSearch = vi.fn();
	render(IdentitySearchBar, { props: { values, classes: [], namespaces: [], isLoading, onSearch, onClear: vi.fn() } });
	return onSearch;
}
const input = () => screen.getByLabelText('Search identities') as HTMLInputElement;

describe('IdentitySearchBar live search for Unclassified', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('searches as the user types (debounced) when Unclassified is selected', async () => {
		const onSearch = setup({ ...base, classIri: UNCLASSIFIED_FACET });
		await fireEvent.input(input(), { target: { value: 'Bulk 3' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(onSearch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(150);
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch.mock.calls[0][0]).toMatchObject({ query: 'Bulk 3', classIri: UNCLASSIFIED_FACET });
	});

	it('runs one search for a burst of keystrokes', async () => {
		const onSearch = setup({ ...base, classIri: UNCLASSIFIED_FACET });
		for (const v of ['B', 'Bu', 'Bul']) await fireEvent.input(input(), { target: { value: v } });
		await vi.advanceTimersByTimeAsync(700);
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch.mock.calls[0][0].query).toBe('Bul');
	});

	it('does not search as you type for other class filters', async () => {
		const onSearch = setup();
		await fireEvent.input(input(), { target: { value: 'abc' } });
		await vi.advanceTimersByTimeAsync(700);
		expect(onSearch).not.toHaveBeenCalled();
	});

	it('keeps the input enabled while a search is running', () => {
		setup({ ...base, classIri: UNCLASSIFIED_FACET }, true);
		expect(input().disabled).toBe(false);
	});

	it('keeps a trailing space the user typed', async () => {
		const { rerender } = render(IdentitySearchBar, {
			props: { values: { ...base, classIri: UNCLASSIFIED_FACET }, classes: [], namespaces: [], onSearch: vi.fn(), onClear: vi.fn() }
		});
		await fireEvent.input(input(), { target: { value: 'Bulk ' } });
		await rerender({ values: { ...base, classIri: UNCLASSIFIED_FACET, query: 'Bulk' } });
		expect(input().value).toBe('Bulk ');
	});
});

describe('IdentitySearchBar — Concept class facet (move-concept STORY-650)', () => {
	it('offers a Concept option in the class dropdown, alongside Unclassified', () => {
		setup();
		const option = screen.getByRole('option', { name: 'Concept (skos:Concept)' }) as HTMLOptionElement;
		expect(option.value).toBe(CONCEPT_FACET);
	});

	it('selecting Concept and searching round-trips CONCEPT_FACET through onSearch', async () => {
		const onSearch = setup();
		const select = screen.getByLabelText('Filter by class') as HTMLSelectElement;
		await fireEvent.change(select, { target: { value: CONCEPT_FACET } });
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch.mock.calls[0][0]).toMatchObject({ classIri: CONCEPT_FACET });
	});
});

describe('IdentitySearchBar — schema/vocabulary construct facets (class-instances STORY-691)', () => {
	const NEW_OPTION_NAMES = [
		'Class (owl:Class)',
		'Property (owl:ObjectProperty / owl:DatatypeProperty)',
		'Shape (sh:NodeShape)',
		'Concept Scheme (skos:ConceptScheme)',
		'Collection (skos:Collection)'
	];

	function setupWithToggle(showSchemaConstructs: boolean) {
		const onSearch = vi.fn();
		render(IdentitySearchBar, {
			props: { values: base, classes: [], namespaces: [], onSearch, onClear: vi.fn(), showSchemaConstructs }
		});
		return onSearch;
	}

	it('shows none of the five new options when the toggle is off (default)', () => {
		setupWithToggle(false);
		for (const name of NEW_OPTION_NAMES) {
			expect(screen.queryByRole('option', { name })).toBeNull();
		}
	});

	it('shows all five new options when the toggle is on', () => {
		setupWithToggle(true);
		for (const name of NEW_OPTION_NAMES) {
			expect(screen.getByRole('option', { name })).toBeInstanceOf(HTMLOptionElement);
		}
	});

	it('is also off when the prop is simply omitted, keeping today\'s toolbar unchanged by default', () => {
		setup();
		for (const name of NEW_OPTION_NAMES) {
			expect(screen.queryByRole('option', { name })).toBeNull();
		}
	});

	it.each([
		['Class', CLASS_FACET],
		['Property', PROPERTY_FACET],
		['Shape', NODE_SHAPE_FACET],
		['Concept Scheme', CONCEPT_SCHEME_FACET],
		['Collection', COLLECTION_FACET]
	])('selecting %s and searching round-trips its sentinel through onSearch', async (name, facet) => {
		const onSearch = setupWithToggle(true);
		const select = screen.getByLabelText('Filter by class') as HTMLSelectElement;
		await fireEvent.change(select, { target: { value: facet } });
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch.mock.calls[0][0]).toMatchObject({ classIri: facet });
	});
});

describe('IdentitySearchBar — schema/vocabulary constructs toggle checkbox (class-instances STORY-688)', () => {
	const checkbox = () =>
		screen.getByLabelText(/classes, properties, shapes, concept schemes.*collections/i) as HTMLInputElement;

	it('renders unchecked by default', () => {
		setup();
		expect(checkbox().checked).toBe(false);
	});

	it('renders checked when showSchemaConstructs is true', () => {
		render(IdentitySearchBar, {
			props: { values: base, classes: [], namespaces: [], onSearch: vi.fn(), onClear: vi.fn(), showSchemaConstructs: true }
		});
		expect(checkbox().checked).toBe(true);
	});

	it('checking it calls onToggleSchemaConstructs(true)', async () => {
		const onToggleSchemaConstructs = vi.fn();
		render(IdentitySearchBar, {
			props: { values: base, classes: [], namespaces: [], onSearch: vi.fn(), onClear: vi.fn(), onToggleSchemaConstructs }
		});
		await fireEvent.click(checkbox());
		expect(onToggleSchemaConstructs).toHaveBeenCalledWith(true);
	});

	it('unchecking it while a schema-construct facet is selected clears the facet back to Any class and re-searches', async () => {
		const onSearch = vi.fn();
		const onToggleSchemaConstructs = vi.fn();
		render(IdentitySearchBar, {
			props: {
				values: { ...base, classIri: NODE_SHAPE_FACET },
				classes: [],
				namespaces: [],
				onSearch,
				onClear: vi.fn(),
				onToggleSchemaConstructs,
				showSchemaConstructs: true
			}
		});
		await fireEvent.click(checkbox());
		expect(onToggleSchemaConstructs).toHaveBeenCalledWith(false);
		expect(onSearch).toHaveBeenCalledTimes(1);
		expect(onSearch.mock.calls[0][0]).toMatchObject({ classIri: null });
	});

	it('unchecking it while an ordinary class facet is selected leaves that facet untouched', async () => {
		const onSearch = vi.fn();
		render(IdentitySearchBar, {
			props: {
				values: { ...base, classIri: 'http://ex.org#Person' },
				classes: [],
				namespaces: [],
				onSearch,
				onClear: vi.fn(),
				showSchemaConstructs: true
			}
		});
		await fireEvent.click(checkbox());
		expect(onSearch.mock.calls[0][0]).toMatchObject({ classIri: 'http://ex.org#Person' });
	});

	it('toggling does not clear the current search text', async () => {
		const onSearch = vi.fn();
		render(IdentitySearchBar, {
			props: { values: { ...base, query: 'alice' }, classes: [], namespaces: [], onSearch, onClear: vi.fn() }
		});
		await fireEvent.click(checkbox());
		expect(onSearch.mock.calls[0][0]).toMatchObject({ query: 'alice' });
	});
});
