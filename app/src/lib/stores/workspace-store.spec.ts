import { describe, it, expect, vi, afterEach } from 'vitest';
import { sparqlConnector } from '#lib/services/sparql-connector.js';
import { workspaceStore } from './workspace-store.svelte';
import type { FetchedWorkspace } from '#lib/services/sparql-connector.js';

describe('workspaceStore', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('ensureLoaded retries after an earlier failure instead of staying rejected forever', async () => {
		vi.spyOn(sparqlConnector, 'fetchWorkspaces').mockRejectedValueOnce(new Error('Sign in required'));
		await expect(workspaceStore.ensureLoaded()).rejects.toThrow('Sign in required');

		const workspace: FetchedWorkspace = {
			iri: 'http://example.org/ws/1',
			label: 'Default',
			defaultNamespaceBaseIri: null
		};
		vi.spyOn(sparqlConnector, 'fetchWorkspaces').mockResolvedValueOnce([workspace]);

		await workspaceStore.ensureLoaded();

		expect(workspaceStore.workspaces).toEqual([workspace]);
	});
});
