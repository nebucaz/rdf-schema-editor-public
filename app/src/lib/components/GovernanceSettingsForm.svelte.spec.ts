import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import GovernanceSettingsForm from './GovernanceSettingsForm.svelte';

const initial = { steward: 'Ann', authority: '', maturity: '' as const, version: '' };

describe('GovernanceSettingsForm (STORY-331)', () => {
	it('shows the stored values and saves the edited ones', async () => {
		const onSave = vi.fn(async () => {});
		render(GovernanceSettingsForm, { props: { initial, onSave } });
		expect((screen.getByLabelText('Steward') as HTMLInputElement).value).toBe('Ann');
		await fireEvent.input(screen.getByLabelText('Authority'), { target: { value: 'Data Office' } });
		await fireEvent.change(screen.getByLabelText('Maturity'), { target: { value: 'pilot' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith({ steward: 'Ann', authority: 'Data Office', authorityCreate: true, maturity: 'pilot', version: '' }));
	});

	it('notes that names are recorded, not enforced', () => {
		render(GovernanceSettingsForm, { props: { initial, onSave: vi.fn(async () => {}) } });
		expect(screen.getByText(/recorded, not enforced/i)).toBeTruthy();
	});
});

describe('GovernanceSettingsForm version (STORY-656)', () => {
	it('shows the current version read-only, and ignores an attempt to type into it', async () => {
		const onSave = vi.fn(async () => {});
		render(GovernanceSettingsForm, { props: { initial: { ...initial, version: '1.2.0' }, onSave } });
		const versionInput = screen.getByLabelText('Version') as HTMLInputElement;
		expect(versionInput.value).toBe('1.2.0');
		expect(versionInput.readOnly).toBe(true);
		await fireEvent.input(versionInput, { target: { value: '9.9.9' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ version: '1.2.0' })));
	});
});

describe('GovernanceSettingsForm authority (business unit)', () => {
	const units = [{ iri: 'urn:bu:data', label: 'Data Office' }];

	it('links an existing business unit instead of creating one', async () => {
		const onSave = vi.fn(async () => {});
		render(GovernanceSettingsForm, { props: { initial, onSave, businessUnits: units } });
		await fireEvent.input(screen.getByLabelText('Authority'), { target: { value: 'Data' } });
		await fireEvent.click(screen.getByRole('option', { name: 'Data Office' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith({ steward: 'Ann', authority: 'Data Office', authorityIri: 'urn:bu:data', maturity: '', version: '' }));
	});

	it('keeps an unchanged old text value as text', async () => {
		const onSave = vi.fn(async () => {});
		render(GovernanceSettingsForm, { props: { initial: { ...initial, authority: 'Old Office' }, onSave, businessUnits: units } });
		await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(onSave).toHaveBeenCalledWith({ steward: 'Ann', authority: 'Old Office', maturity: '', version: '' }));
	});
});
