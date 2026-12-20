import { describe, it, expect, vi, afterEach } from 'vitest';
import { sparqlConnector } from '#lib/services/sparql-connector.js';
import { namespaceStore } from './namespace-store.svelte';
import type { FetchedNamespace } from '#lib/services/sparql-connector.js';

describe('namespaceStore', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('ensureLoaded retries after an earlier failure instead of staying rejected forever', async () => {
		vi.spyOn(sparqlConnector, 'fetchNamespaces').mockRejectedValueOnce(new Error('Sign in required'));
		await expect(namespaceStore.ensureLoaded()).rejects.toThrow('Sign in required');

		const namespace: FetchedNamespace = {
			baseIri: 'http://example.org/ns',
			prefix: 'ex',
			description: null,
			color: null,
			publisher: null,
			license: null,
			locked: false,
			defaultHidden: false,
			vocabulary: false
		} as FetchedNamespace;
		vi.spyOn(sparqlConnector, 'fetchNamespaces').mockResolvedValueOnce([namespace]);

		await namespaceStore.ensureLoaded();

		expect(namespaceStore.namespaces).toEqual([namespace]);
	});
});
