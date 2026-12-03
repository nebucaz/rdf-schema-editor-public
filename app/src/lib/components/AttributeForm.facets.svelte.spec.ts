import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import AttributeForm from './AttributeForm.svelte';

function setup(props: Record<string, unknown> = {}) {
	const onSubmit = vi.fn(async () => {});
	render(AttributeForm, { props: { submitLabel: 'Save', initialName: 'status', onSubmit, onCancel: vi.fn(), ...props } });
	return onSubmit;
}
const facetsOf = (onSubmit: ReturnType<typeof vi.fn>) => (onSubmit.mock.calls[0] as unknown[])[9];

async function addValue(text: string) {
	await fireEvent.input(screen.getByLabelText('New allowed value'), { target: { value: text } });
	await fireEvent.click(screen.getByRole('button', { name: 'Add value' }));
}

describe('AttributeForm allowed values (ontologist STORY-499)', () => {
	it('submits no allowed values when none are added', async () => {
		const onSubmit = setup();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({});
	});

	it('adds and removes values and submits them in order', async () => {
		const onSubmit = setup();
		await addValue('open');
		await addValue('closed');
		await addValue('stuck');
		await fireEvent.click(screen.getByRole('button', { name: 'Remove stuck' }));
		expect(screen.queryByText('stuck')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ allowedValues: ['open', 'closed'] });
	});

	it('rejects a duplicate and shows why', async () => {
		setup({ initialFacets: { allowedValues: ['open'] } });
		await addValue('open');
		expect(screen.getByText('Already in the list: open')).toBeTruthy();
		expect(screen.getAllByText('open')).toHaveLength(1);
	});

	it('checks each value against the datatype', async () => {
		setup({ initialDatatype: 'integer' });
		await addValue('abc');
		expect(screen.getByText(/is not an integer/)).toBeTruthy();
		await addValue('42');
		expect(screen.getByText('42')).toBeTruthy();
	});

	it('shows the values of an existing attribute', () => {
		setup({ initialFacets: { allowedValues: ['a', 'b'] } });
		expect(screen.getByText('a')).toBeTruthy();
		expect(screen.getByText('b')).toBeTruthy();
	});

	it('drops values that no longer fit when the datatype changes', async () => {
		const onSubmit = setup({ initialFacets: { allowedValues: ['open'] } });
		await fireEvent.change(screen.getByLabelText('Datatype'), { target: { value: 'integer' } });
		expect(screen.getByText(/not valid for integer/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({});
	});
});

describe('AttributeForm node kind (ontologist STORY-500)', () => {
	it('defaults to no restriction and writes nothing', async () => {
		const onSubmit = setup();
		expect((screen.getByLabelText('Node kind') as HTMLSelectElement).value).toBe('');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({});
	});

	it('submits the chosen kind and shows an existing one', async () => {
		const onSubmit = setup({ initialFacets: { nodeKind: 'IRIOrLiteral' } });
		const select = screen.getByLabelText('Node kind') as HTMLSelectElement;
		expect(select.value).toBe('IRIOrLiteral');
		await fireEvent.change(select, { target: { value: 'Literal' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ nodeKind: 'Literal' });
	});

	it('warns when the kind excludes the literals an attribute holds', async () => {
		setup();
		await fireEvent.change(screen.getByLabelText('Node kind'), { target: { value: 'IRI' } });
		expect(screen.getByText(/every value of an attribute is a literal/i)).toBeTruthy();
		await fireEvent.change(screen.getByLabelText('Node kind'), { target: { value: 'Literal' } });
		expect(screen.queryByText(/every value of an attribute is a literal/i)).toBeNull();
	});
});

describe('AttributeForm length and pattern (ontologist STORY-501)', () => {
	const set = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
	const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

	it('submits the three fields', async () => {
		const onSubmit = setup();
		await set('Minimum length', '2');
		await set('Maximum length', '8');
		await set('Pattern', '^[A-Z]+$');
		await fireEvent.click(screen.getByLabelText('Ignore case (i)'));
		await save();
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ minLength: 2, maxLength: 8, pattern: '^[A-Z]+$', flags: 'i' });
	});

	it('shows the values of an existing shape and submits them unchanged', async () => {
		const onSubmit = setup({ initialFacets: { minLength: 1, pattern: '^[0-9]+$', flags: 'is' } });
		expect((screen.getByLabelText('Minimum length') as HTMLInputElement).value).toBe('1');
		expect((screen.getByLabelText('Pattern') as HTMLInputElement).value).toBe('^[0-9]+$');
		expect((screen.getByLabelText('Ignore case (i)') as HTMLInputElement).checked).toBe(true);
		expect((screen.getByLabelText('Dot matches newline (s)') as HTMLInputElement).checked).toBe(true);
		await save();
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ minLength: 1, pattern: '^[0-9]+$', flags: 'is' });
	});

	it('refuses minimum above maximum and does not submit', async () => {
		const onSubmit = setup();
		await set('Minimum length', '5');
		await set('Maximum length', '2');
		await save();
		expect(screen.getAllByText(/at most/i).length).toBeGreaterThan(0);
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('refuses a pattern that does not compile', async () => {
		const onSubmit = setup();
		await set('Pattern', '[');
		expect(screen.getByText(/not a valid regular expression/)).toBeTruthy();
		await save();
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('tests a sample against the pattern live', async () => {
		setup();
		await set('Pattern', '^[0-9]+$');
		await set('Test value', '123');
		expect(screen.getByText('Matches')).toBeTruthy();
		await set('Test value', '12a');
		expect(screen.getByText('Does not match')).toBeTruthy();
	});

	it('warns that a lookahead pattern is not checked by the engine', async () => {
		setup();
		await set('Pattern', '^(?=a)a');
		expect(screen.getByText(/cannot check/)).toBeTruthy();
	});
});

describe('AttributeForm value range (ontologist STORY-502)', () => {
	const set = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

	it('shows the four bounds for numeric and date datatypes and hides them otherwise', async () => {
		setup({ initialDatatype: 'integer' });
		for (const label of ['Minimum (inclusive)', 'Maximum (inclusive)', 'Minimum (exclusive)', 'Maximum (exclusive)']) {
			expect(screen.getByLabelText(label)).toBeTruthy();
		}
		await fireEvent.change(screen.getByLabelText('Datatype'), { target: { value: 'string' } });
		expect(screen.queryByLabelText('Minimum (inclusive)')).toBeNull();
		await fireEvent.change(screen.getByLabelText('Datatype'), { target: { value: 'date' } });
		expect(screen.getByLabelText('Maximum (exclusive)')).toBeTruthy();
	});

	it('submits the bounds and shows existing ones', async () => {
		const onSubmit = setup({ initialDatatype: 'integer', initialFacets: { minInclusive: '1' } });
		expect((screen.getByLabelText('Minimum (inclusive)') as HTMLInputElement).value).toBe('1');
		await set('Maximum (exclusive)', '10');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ minInclusive: '1', maxExclusive: '10' });
	});

	it('refuses a bound of the wrong shape and an empty range', async () => {
		const onSubmit = setup({ initialDatatype: 'integer' });
		await set('Minimum (inclusive)', 'abc');
		expect(screen.getAllByText(/is not an integer/).length).toBeGreaterThan(0);
		await set('Minimum (inclusive)', '9');
		await set('Maximum (inclusive)', '5');
		expect(screen.getAllByText(/lower bound/).length).toBeGreaterThan(0);
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('drops bounds when the datatype stops supporting them', async () => {
		const onSubmit = setup({ initialDatatype: 'integer', initialFacets: { minInclusive: '1' } });
		await fireEvent.change(screen.getByLabelText('Datatype'), { target: { value: 'string' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({});
	});
});

describe('AttributeForm allowed languages (ontologist STORY-503)', () => {
	async function addLanguageTag(tag: string) {
		await fireEvent.input(screen.getByLabelText('New language tag'), { target: { value: tag } });
		await fireEvent.click(screen.getByRole('button', { name: 'Add language' }));
	}

	it('adds and removes tags and submits them', async () => {
		const onSubmit = setup();
		await addLanguageTag('en');
		await addLanguageTag('de-CH');
		await addLanguageTag('fr');
		await fireEvent.click(screen.getByRole('button', { name: 'Remove language fr' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({ languageIn: ['en', 'de-CH'] });
	});

	it('rejects a malformed tag and a duplicate', async () => {
		setup({ initialFacets: { languageIn: ['en'] } });
		await addLanguageTag('en_US');
		expect(screen.getByText(/not a language tag/)).toBeTruthy();
		await addLanguageTag('EN');
		expect(screen.getByText('Already in the list: EN')).toBeTruthy();
	});

	it('is offered for string attributes only and dropped with the datatype', async () => {
		const onSubmit = setup({ initialFacets: { languageIn: ['en'] } });
		await fireEvent.change(screen.getByLabelText('Datatype'), { target: { value: 'integer' } });
		expect(screen.queryByLabelText('New language tag')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect(facetsOf(onSubmit)).toEqual({});
	});
});

describe('AttributeForm constraint summary (ontologist STORY-507/508)', () => {
	it('summarises the form live, with hints and unsupported constructs from the shape', async () => {
		render(AttributeForm, {
			props: {
				submitLabel: 'Save',
				onSubmit: vi.fn(async () => {}),
				onCancel: vi.fn(),
				initialName: 'serial',
				initialRequired: true,
				initialRepeatable: false,
				shapeExtras: { description: 'Serial number', unsupported: [{ predicate: 'sh:equals', value: '<http://x/o>' }] }
			}
		});
		expect(screen.getByText('Required, one value, text')).toBeTruthy();
		expect(screen.getByText('Serial number')).toBeTruthy();
		expect(screen.getByText('sh:equals <http://x/o>')).toBeTruthy();
		await fireEvent.click(screen.getByLabelText(/Repeatable/));
		expect(screen.getByText('Required, any number of values, text')).toBeTruthy();
	});
});
