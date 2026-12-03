import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import AttributeForm from './AttributeForm.svelte';
import RelationForm from './RelationForm.svelte';

const LABEL = 'At most one value (functional)';

describe('functional checkbox (ontologist STORY-505)', () => {
	it('AttributeForm passes the flag last, off by default, and keeps an initial true', async () => {
		const onSubmit = vi.fn(async () => {});
		const { unmount } = render(AttributeForm, { props: { submitLabel: 'Save', initialName: 'x', onSubmit, onCancel: vi.fn() } });
		const box = screen.getByLabelText(LABEL) as HTMLInputElement;
		expect(box.checked).toBe(false);
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
		expect((onSubmit.mock.calls[0] as unknown[])[10]).toBe(false);
		await fireEvent.click(box);
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
		expect((onSubmit.mock.calls[1] as unknown[])[10]).toBe(true);
		unmount();
		render(AttributeForm, { props: { submitLabel: 'Save', initialName: 'x', initialFunctional: true, onSubmit, onCancel: vi.fn() } });
		expect((screen.getByLabelText(LABEL) as HTMLInputElement).checked).toBe(true);
	});

	it('AttributeForm explains the SHACL counterpart and that nothing is inferred', () => {
		render(AttributeForm, { props: { submitLabel: 'Save', onSubmit: vi.fn(), onCancel: vi.fn() } });
		expect(screen.getByText(/sh:maxCount 1/)).toBeTruthy();
		expect(screen.getByText(/no reasoning/i)).toBeTruthy();
	});

	const relationProps = { targetIri: 'http://x#B', targetOptions: [{ iri: 'http://x#B', name: 'B' }], allowRetarget: false, submitLabel: 'Save', initialName: 'owns', onCancel: vi.fn() };

	it('RelationForm shows it only where the flow persists it, and passes it after the severity', async () => {
		const hidden = render(RelationForm, { props: { ...relationProps, onSubmit: vi.fn() } });
		expect(screen.queryByLabelText(LABEL)).toBeNull();
		hidden.unmount();
		const onSubmit = vi.fn(async () => {});
		render(RelationForm, { props: { ...relationProps, allowFunctional: true, initialFunctional: true, onSubmit } });
		expect((screen.getByLabelText(LABEL) as HTMLInputElement).checked).toBe(true);
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
		expect((onSubmit.mock.calls[0] as unknown[])[10]).toBe(true);
	});
});
