import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	fetchWorkspaces: vi.fn(),
	insertWorkspace: vi.fn(),
	renameWorkspace: vi.fn(),
	updateWorkspaceDefaultNamespace: vi.fn(),
	updateWorkspacePreferredLanguage: vi.fn()
}));

vi.mock('#lib/services/sparql-connector.js', () => ({
	sparqlConnector: {
		fetchWorkspaces: mocks.fetchWorkspaces,
		insertWorkspace: mocks.insertWorkspace,
		renameWorkspace: mocks.renameWorkspace,
		updateWorkspaceDefaultNamespace: mocks.updateWorkspaceDefaultNamespace,
		updateWorkspacePreferredLanguage: mocks.updateWorkspacePreferredLanguage
	}
}));
vi.mock('#lib/stores/namespace-store.svelte.js', () => ({
	namespaceStore: { namespaces: [], ensureLoaded: vi.fn(async () => {}) }
}));
vi.mock('#lib/stores/triples-panel-store.svelte.js', () => ({ triplesPanel: { show: vi.fn() } }));
vi.mock('#lib/stores/workbench-actions.svelte.js', () => ({ workbenchActions: { setActiveWorkspace: vi.fn() } }));

import WorkspaceManagementView from './WorkspaceManagementView.svelte';

describe('WorkspaceManagementView preferred language (vocabulary-integration STORY-699)', () => {
	beforeEach(() => {
		mocks.fetchWorkspaces.mockReset().mockResolvedValue([
			{ iri: 'http://example.org/ws1', label: 'Workspace One', defaultNamespaceBaseIri: null, preferredLanguage: 'de' }
		]);
		mocks.insertWorkspace.mockReset().mockResolvedValue('http://example.org/ws2');
		mocks.renameWorkspace.mockReset().mockResolvedValue(undefined);
		mocks.updateWorkspaceDefaultNamespace.mockReset().mockResolvedValue(undefined);
		mocks.updateWorkspacePreferredLanguage.mockReset().mockResolvedValue(undefined);
	});

	it('create form passes the entered preferred language to insertWorkspace', async () => {
		render(WorkspaceManagementView);
		await screen.findByText('Workspace One');

		await fireEvent.click(screen.getByText('+ Add workspace'));
		await fireEvent.input(screen.getByLabelText('Name'), { target: { value: 'New One' } });
		await fireEvent.input(screen.getByLabelText('Preferred language'), { target: { value: 'fr' } });
		await fireEvent.click(screen.getByText('Create'));

		expect(mocks.insertWorkspace).toHaveBeenCalledWith('New One', undefined, 'fr');
	});

	it('create form has a datalist of common language tags on the preferred-language input', async () => {
		render(WorkspaceManagementView);
		await screen.findByText('Workspace One');
		await fireEvent.click(screen.getByText('+ Add workspace'));

		const input = screen.getByLabelText('Preferred language');
		const listId = input.getAttribute('list');
		expect(listId).toBeTruthy();
		const datalist = document.getElementById(listId!);
		expect(datalist?.tagName.toLowerCase()).toBe('datalist');
		expect(datalist?.querySelector('option[value="en"]')).toBeTruthy();
	});

	it('edit form pre-fills the preferred language from editTarget and submits an update', async () => {
		render(WorkspaceManagementView);
		await screen.findByText('Workspace One');

		await fireEvent.click(screen.getByLabelText('Edit Workspace One'));
		const input = screen.getByLabelText('Preferred language') as HTMLInputElement;
		expect(input.value).toBe('de');

		await fireEvent.input(input, { target: { value: 'it' } });
		await fireEvent.click(screen.getByText('Save'));

		expect(mocks.updateWorkspacePreferredLanguage).toHaveBeenCalledWith('http://example.org/ws1', 'it');
	});

	it('clearing the preferred language in the edit form clears the stored value', async () => {
		render(WorkspaceManagementView);
		await screen.findByText('Workspace One');

		await fireEvent.click(screen.getByLabelText('Edit Workspace One'));
		const input = screen.getByLabelText('Preferred language') as HTMLInputElement;
		await fireEvent.input(input, { target: { value: '' } });
		await fireEvent.click(screen.getByText('Save'));

		expect(mocks.updateWorkspacePreferredLanguage).toHaveBeenCalledWith('http://example.org/ws1', null);
	});

	it('an invalid language tag shows as an inline error, not a thrown exception', async () => {
		mocks.updateWorkspacePreferredLanguage.mockReset().mockRejectedValue(new Error('Invalid language tag "xx-???"'));
		render(WorkspaceManagementView);
		await screen.findByText('Workspace One');

		await fireEvent.click(screen.getByLabelText('Edit Workspace One'));
		const input = screen.getByLabelText('Preferred language') as HTMLInputElement;
		await fireEvent.input(input, { target: { value: 'xx-???' } });
		await fireEvent.click(screen.getByText('Save'));

		expect(await screen.findByText('Invalid language tag "xx-???"')).toBeInTheDocument();
		// Form stays open for correction.
		expect(screen.getByLabelText('Preferred language')).toBeInTheDocument();
	});
});
