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
			defaultNamespaceBaseIri: null,
			preferredLanguage: null
		};
		vi.spyOn(sparqlConnector, 'fetchWorkspaces').mockResolvedValueOnce([workspace]);

		await workspaceStore.ensureLoaded();

		expect(workspaceStore.workspaces).toEqual([workspace]);
	});

	it('sorts workspaces alphabetically by label, regardless of fetch order', async () => {
		const makeWs = (iri: string, label: string): FetchedWorkspace => ({
			iri,
			label,
			defaultNamespaceBaseIri: null,
			preferredLanguage: null
		});
		vi.spyOn(sparqlConnector, 'fetchWorkspaces').mockResolvedValueOnce([
			makeWs('http://example.org/ws/1', 'Zeta Diagram'),
			makeWs('http://example.org/ws/2', 'Alpha Diagram'),
			makeWs('http://example.org/ws/3', 'Mu Diagram')
		]);

		await workspaceStore.refresh();

		expect(workspaceStore.workspaces.map((ws) => ws.label)).toEqual([
			'Alpha Diagram',
			'Mu Diagram',
			'Zeta Diagram'
		]);
	});

	it('falls back to the IRI local name to sort a Workspace with no label', async () => {
		const makeWs = (iri: string, label: string): FetchedWorkspace => ({
			iri,
			label,
			defaultNamespaceBaseIri: null,
			preferredLanguage: null
		});
		vi.spyOn(sparqlConnector, 'fetchWorkspaces').mockResolvedValueOnce([
			makeWs('http://example.org/ws/Zebra', 'Named'),
			makeWs('http://example.org/ws/Apple', '')
		]);

		await workspaceStore.refresh();

		expect(workspaceStore.workspaces.map((ws) => ws.iri)).toEqual([
			'http://example.org/ws/Apple',
			'http://example.org/ws/Zebra'
		]);
	});
});
