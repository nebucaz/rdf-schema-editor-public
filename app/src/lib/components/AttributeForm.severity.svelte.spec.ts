import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import AttributeForm from './AttributeForm.svelte';

function setup(props: Record<string, unknown> = {}) {
	const onSubmit = vi.fn(async () => {});
	render(AttributeForm, { props: { submitLabel: 'Add', onSubmit, onCancel: vi.fn(), ...props } });
	return onSubmit;
}

describe('AttributeForm severity (ontologist STORY-497)', () => {
	it('defaults to Violation and passes it as the ninth argument', async () => {
		const onSubmit = setup();
		expect((screen.getByLabelText('Severity') as HTMLSelectElement).value).toBe('violation');
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'serial' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect((onSubmit.mock.calls[0] as unknown[])[8]).toBe('violation');
	});

	it('shows the severity of an existing attribute and submits a changed one', async () => {
		const onSubmit = setup({ initialName: 'serial', initialSeverity: 'warning', submitLabel: 'Save' });
		const select = screen.getByLabelText('Severity') as HTMLSelectElement;
		expect(select.value).toBe('warning');
		await fireEvent.change(select, { target: { value: 'info' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalled());
		expect((onSubmit.mock.calls[0] as unknown[])[8]).toBe('info');
	});
});
