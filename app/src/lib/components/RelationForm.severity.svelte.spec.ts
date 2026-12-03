import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import RelationForm from './RelationForm.svelte';

function setup(props: Record<string, unknown> = {}) {
	const onSubmit = vi.fn(async () => {});
	render(RelationForm, {
		props: { targetIri: 'http://x#B', targetOptions: [{ iri: 'http://x#B', name: 'B' }], allowRetarget: false, submitLabel: 'Save', initialName: 'owns', onSubmit, onCancel: vi.fn(), ...props }
	});
	return onSubmit;
}

describe('RelationForm severity (ontologist STORY-497)', () => {
	it('shows no picker unless the flow persists it', () => {
		setup();
		expect(screen.queryByLabelText('Severity')).toBeNull();
	});

	it('passes Violation when untouched and the chosen level otherwise', async () => {
		const onSubmit = setup({ allowSeverity: true });
		expect((screen.getByLabelText('Severity') as HTMLSelectElement).value).toBe('violation');
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
		expect((onSubmit.mock.calls[0] as unknown[])[9]).toBe('violation');
		await fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'warning' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
		expect((onSubmit.mock.calls[1] as unknown[])[9]).toBe('warning');
	});

	it('opens with the severity of an existing relation', () => {
		setup({ allowSeverity: true, initialSeverity: 'info' });
		expect((screen.getByLabelText('Severity') as HTMLSelectElement).value).toBe('info');
	});
});
